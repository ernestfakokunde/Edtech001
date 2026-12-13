import { randomUUID } from 'node:crypto'
import type { Request, Response } from 'express'
import type { AuthenticatedRequest } from '../middleware/auth.js'
import { prisma } from '../lib/prisma.js'
import { supabase } from '../lib/supabase.js'
import { env } from '../config/env.js'
import { assertDocumentSignature, fileExtension } from '../utils/file.js'
import { extractText } from '../utils/extractText.js'
import { generateStudyItems, AiNotConfiguredError, GenerationFailedError, isAiConfigured, type GeneratedItem } from '../services/ai.service.js'
import { recordGenerationFailure } from '../services/generationDiagnostics.js'
import { AiCreditsExhaustedError, completeAiCredit, getAiCreditQuota, refundAiCredit, reserveAiCredit } from '../services/aiCredits.service.js'
import { recordMissionAction } from '../services/missions.service.js'

/** A hard ceiling on AI output: protects provider cost and keeps one request
 * from monopolising the model for a minute. */
const MAX_GENERATED_ITEMS = 60

/**
 * Best-effort cleanup after any post-upload failure: removes the stored file
 * (if any) together with the personal Paper row, so we never leave an orphaned
 * record pointing at a file that feeds an incomplete generation.
 */
async function rollbackPersonalPaper(paperId: string, storedPath?: string) {
  if (storedPath && env.supabaseUrl && env.supabaseServiceRoleKey) {
    try { await supabase.storage.from(env.supabaseBucket).remove([storedPath]) } catch { /* the DB row is the important part */ }
  }
  try { await prisma.paper.delete({ where: { id: paperId } }) } catch { /* row already gone */ }
}

function setTitle(course: { code: string }, kind: 'FLASHCARD' | 'QUIZ' | 'THEORY', grouped: boolean) {
  const label = kind === 'QUIZ' ? 'Quiz' : kind === 'THEORY' ? 'Theory practice' : 'Flashcards'
  const date = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
  return `${grouped ? course.code : 'Quick practice'} ${label} · ${date}`
}

/** Internal course used to preserve Paper's required course relation for uploads
 * that the student chooses not to group. It is hidden from the course browser. */
async function getQuickPracticeCourse() {
  // Do these as independent idempotent upserts. Four serial writes can exceed
  // Prisma's 5s interactive-transaction default on a cold/remote database.
  const university = await prisma.university.upsert({
    where: { slug: 'quick-practice' },
    update: {},
    create: { name: 'Quick practice', slug: 'quick-practice' },
  })
  const faculty = await prisma.faculty.upsert({
    where: { universityId_slug: { universityId: university.id, slug: 'independent-study' } },
    update: {},
    create: { universityId: university.id, name: 'Independent study', slug: 'independent-study' },
  })
  const department = await prisma.department.upsert({
    where: { facultyId_slug: { facultyId: faculty.id, slug: 'personal' } },
    update: {},
    create: { facultyId: faculty.id, name: 'Personal', slug: 'personal' },
  })
  return prisma.course.upsert({
    where: { departmentId_code: { departmentId: department.id, code: 'QUICK' } },
    update: {},
    create: { departmentId: department.id, code: 'QUICK', title: 'Quick practice' },
  })
}

export async function generationQuotaController(request: Request, response: Response) {
  const { profile } = request as AuthenticatedRequest
  const quota = await getGenerationQuota(profile.id)
  response.json(quota)
}

export async function getGenerationQuota(userId: string) {
  return getAiCreditQuota(userId)
}

/**
 * POST /api/generation/:setId/attempts — record one finished quiz run so the
 * student can open a past-results history later (any device). The set must
 * belong to the caller and be a QUIZ; score/total are validated integers and
 * percent is derived server-side.
 */
export async function recordQuizAttempt(request: Request, response: Response) {
  const { profile } = request as AuthenticatedRequest
  const setId = Array.isArray(request.params.setId) ? request.params.setId[0] : request.params.setId
  const { score, total } = request.body as Partial<{ score: number; total: number }>
  if (!setId) { response.status(400).json({ message: 'A study set id is required.' }); return }
  if (!Number.isInteger(score) || !Number.isInteger(total) || (score ?? 0) < 0 || (total ?? 0) <= 0 || (score as number) > (total as number)) {
    response.status(400).json({ message: 'score and total must be whole numbers with 0 <= score <= total.' })
    return
  }
  const set = await prisma.generatedSet.findFirst({ where: { id: setId, userId: profile.id } })
  if (!set) { response.status(404).json({ message: 'Study set not found.' }); return }
  if (set.type !== 'QUIZ') { response.status(400).json({ message: 'Only quiz sets can have attempts recorded.' }); return }
  const percent = Math.round(((score as number) / (total as number)) * 100)
  const attempt = await prisma.quizAttempt.create({ data: { userId: profile.id, setId, score: score as number, total: total as number, percent } })
  response.status(201).json({ attempt })
}

/**
 * GET /api/generation/attempts — the caller's past quiz results, newest first,
 * with the set title + course code for display. Supports ?page=&pageSize=.
 */
export async function listQuizAttempts(request: Request, response: Response) {
  const { profile } = request as AuthenticatedRequest
  const rawPage = typeof request.query.page === 'string' ? Number(request.query.page) : NaN
  const rawSize = typeof request.query.pageSize === 'string' ? Number(request.query.pageSize) : NaN
  const page = Number.isInteger(rawPage) && rawPage > 0 ? Math.min(rawPage, 100000) : 1
  const pageSize = Number.isInteger(rawSize) && rawSize > 0 ? Math.min(rawSize, 100) : 20
  const where = { userId: profile.id }
  const [attempts, total] = await Promise.all([
    prisma.quizAttempt.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { set: { select: { id: true, title: true, timePerQuestion: true, course: { select: { code: true, title: true } } } } },
    }),
    prisma.quizAttempt.count({ where }),
  ])
  const stats = await prisma.quizAttempt.aggregate({ where, _avg: { percent: true }, _max: { percent: true }, _count: { id: true } })
  response.json({
    attempts,
    pagination: { page, pageSize, total, pages: Math.max(1, Math.ceil(total / pageSize)) },
    stats: {
      attempts: stats._count.id,
      average: stats._avg.percent == null ? 0 : Math.round(stats._avg.percent),
      best: stats._max.percent ?? 0,
    },
  })
}

/** List the signed-in student's saved quizzes, including their answer keys. */
export async function listSavedQuizzes(request: Request, response: Response) {
  const { profile } = request as AuthenticatedRequest
  const sets = await prisma.generatedSet.findMany({
    where: { userId: profile.id, type: { in: ['QUIZ', 'THEORY'] } },
    orderBy: { createdAt: 'desc' },
    include: {
      course: { select: { code: true, title: true } },
      items: { orderBy: { position: 'asc' }, include: { question: true } },
      attempts: { orderBy: { createdAt: 'desc' }, take: 1, select: { score: true, total: true, percent: true, createdAt: true } },
    },
  })
  response.json({ sets })
}

/** Fetch one saved quiz and its answer key, scoped to its owner. */
export async function getSavedQuiz(request: Request, response: Response) {
  const { profile } = request as AuthenticatedRequest
  const setId = Array.isArray(request.params.setId) ? request.params.setId[0] : request.params.setId
  const set = await prisma.generatedSet.findFirst({
    where: { id: setId, userId: profile.id, type: { in: ['QUIZ', 'THEORY'] } },
    include: {
      course: { select: { code: true, title: true } },
      items: { orderBy: { position: 'asc' }, include: { question: true } },
      attempts: { orderBy: { createdAt: 'desc' }, take: 1, select: { score: true, total: true, percent: true, createdAt: true } },
    },
  })
  if (!set) { response.status(404).json({ message: 'Saved quiz not found.' }); return }
  response.json({ set })
}

/**
 * DELETE /api/generation/attempts/:attemptId — remove one past result.
 * DELETE /api/generation/attempts — clear the whole history.
 */
export async function deleteQuizAttempt(request: Request, response: Response) {
  const { profile } = request as AuthenticatedRequest
  const attemptId = Array.isArray(request.params.attemptId) ? request.params.attemptId[0] : request.params.attemptId
  const existing = await prisma.quizAttempt.findFirst({ where: { id: attemptId, userId: profile.id }, select: { id: true } })
  if (!existing) { response.status(404).json({ message: 'That result was not found.' }); return }
  await prisma.quizAttempt.delete({ where: { id: existing.id } })
  response.status(204).send()
}

export async function clearQuizAttempts(request: Request, response: Response) {
  const { profile } = request as AuthenticatedRequest
  await prisma.quizAttempt.deleteMany({ where: { userId: profile.id } })
  response.status(204).send()
}

export async function generateStudySet(request: Request, response: Response) {
  const { profile } = request as AuthenticatedRequest
  const file = (request as AuthenticatedRequest & { file?: Express.Multer.File }).file
  const body = request.body as Partial<{ courseId: string; type: 'FLASHCARD' | 'QUIZ' | 'THEORY'; length: string; timePerQuestion: string; documentText: string; documentName: string; chatId: string }>
  const suppliedText = typeof body.documentText === 'string' ? body.documentText.trim() : ''
  const chatId = typeof body.chatId === 'string' ? body.chatId.trim() : ''
  if (!file && !suppliedText && !chatId) {
    response.status(400).json({ message: 'No file uploaded. A file is required.' })
    return
  }
  const chat = chatId ? await prisma.learnChat.findFirst({
    where: { id: chatId, profileId: profile.id },
    select: {
      id: true,
      title: true,
      topic: true,
      documentName: true,
      documentText: true,
      messages: true,
      lesson: { select: { sections: { orderBy: { idx: 'asc' }, select: { title: true, content: true } } } },
    },
  }) : null
  if (chatId && !chat) {
    response.status(404).json({ message: 'That study chat could not be found.' })
    return
  }
  const storedMessages = Array.isArray(chat?.messages) ? chat.messages.flatMap((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return []
    const message = entry as { role?: unknown; content?: unknown }
    return (message.role === 'user' || message.role === 'assistant') && typeof message.content === 'string'
      ? [`${message.role === 'user' ? 'STUDENT' : 'TUTOR'}: ${message.content}`]
      : []
  }) : []
  const storedText = chat ? [
    chat.documentText,
    ...(chat.lesson?.sections.map((section) => `${section.title}\n${section.content}`) ?? []),
    chat.topic ? `Study topic: ${chat.topic}` : '',
    ...storedMessages,
  ].filter(Boolean).join('\n\n') : ''
  let text = suppliedText || storedText
  const requestedTitle = typeof body.documentName === 'string' && body.documentName.trim()
    ? body.documentName.trim()
    : chat?.documentName || chat?.topic || chat?.title || ''
  if (text.length > 60_000) {
    response.status(413).json({ message: 'This study material is too large to create a quiz from in chat. Try a shorter document.' })
    return
  }
  if (!file && !text) {
    response.status(400).json({ message: 'No study material was found in this chat.' })
    return
  }
  // Reject renamed/mislabelled files before a Paper row or storage object is
  // created. Throwing here reaches the shared upload error mapper.
  if (file) assertDocumentSignature(file)

  const { courseId, type, length, timePerQuestion } = body

  if ((type !== 'FLASHCARD' && type !== 'QUIZ' && type !== 'THEORY') || !length) {
    response.status(400).json({ message: 'type and length are required.' })
    return
  }

  const parsedLength = Number(length)
  const parsedTimePerQuestion = timePerQuestion ? Number(timePerQuestion) : undefined

  if (!Number.isInteger(parsedLength) || parsedLength <= 0) {
    response.status(400).json({ message: 'length must be a positive whole number.' })
    return
  }

  if (parsedLength > MAX_GENERATED_ITEMS) {
    response.status(400).json({ message: `Choose ${MAX_GENERATED_ITEMS} questions or fewer per set.` })
    return
  }

  if (type === 'QUIZ' && (!parsedTimePerQuestion || ![30, 60].includes(parsedTimePerQuestion))) {
    response.status(400).json({ message: 'timePerQuestion is required for QUIZ type and must be 30 or 60.' })
    return
  }

  const course = courseId
    ? await prisma.course.findUnique({ where: { id: courseId } })
    : await getQuickPracticeCourse()
  if (!course) {
    response.status(404).json({ message: 'Course not found.' })
    return
  }

  const paper = await prisma.paper.create({
    data: {
      ownerId: profile.id,
      courseId: course.id,
      fileUrl: '',
      isPersonal: true,
    },
  })

  const extension = file ? fileExtension(file) : null
  let path: string | undefined
  if (file) {
    if (!extension) {
      await rollbackPersonalPaper(paper.id)
      response.status(400).json({ message: 'Only PDF, DOC, or DOCX files are supported.' })
      return
    }
    path = `personal/${profile.id}/${paper.id}.${extension}`
    const { error } = await supabase.storage.from(env.supabaseBucket).upload(path, file.buffer, { contentType: file.mimetype, upsert: false })
    if (error) console.warn(`[generate] archive upload failed, continuing without archive: ${error.message}`)
    else await prisma.paper.update({ where: { id: paper.id }, data: { fileUrl: path } })
    try { text = await extractText(file, extension) }
    catch (reason) {
      console.error('[generate] text extraction failed:', reason)
      await rollbackPersonalPaper(paper.id, path)
      response.status(422).json({ message: reason instanceof Error ? reason.message : 'Could not read text from this file. Please try another format.' })
      return
    }
  }
  const hasGeminiPdf = env.ai.provider === 'gemini' || env.ai.fallbacks.includes('gemini')
  if (text.trim().length < 80 && !(hasGeminiPdf && extension === 'pdf')) {
    await rollbackPersonalPaper(paper.id, path)
    response.status(422).json({ message: file
      ? 'No readable text was found in this file. Scanned documents and image-only PDFs cannot be processed yet.'
      : 'Add more study material or discuss this topic with your tutor before creating a quiz.' })
    return
  }

  if (!isAiConfigured()) {
    console.warn('[generate] Practice generation is not configured.')
    await rollbackPersonalPaper(paper.id, path)
    response.status(503).json({ message: 'Practice generation is temporarily unavailable. Please try again later.' })
    return
  }

  const creditRequestId = randomUUID()
  let creditReservation: { id: string } | undefined
  try {
    creditReservation = await reserveAiCredit(profile.id, type === 'FLASHCARD' ? 'FLASHCARD' : 'QUIZ', creditRequestId)
  } catch (reason) {
    if (reason instanceof AiCreditsExhaustedError) {
      await rollbackPersonalPaper(paper.id, path)
      const quota = await getGenerationQuota(profile.id)
      response.status(429).json({ message: `You have used all ${quota.limit} AI credits for this month. Your credits reset next month.`, quota })
      return
    }
    await rollbackPersonalPaper(paper.id, path)
    throw reason
  }

  // 12–13. Send the extracted text to the AI, then parse and strictly validate
  // its JSON response before writing anything to the database. The server
  // chooses the configured generation service automatically.
  let generated: GeneratedItem[]
  try {
    generated = await generateStudyItems({
      text,
      kind: type,
      length: parsedLength,
      ...(file && extension === 'pdf' && hasGeminiPdf ? { pdfBase64: file.buffer.toString('base64') } : {}),
    }, type === 'THEORY' ? { provider: 'nvidia', fallbackProviders: ['openrouter'] } : {})
  } catch (reason) {
    // Server-side detail stays here, keyed by the same code the client receives
    // so a Render log line can be matched to what the UI showed.
    const code = reason instanceof AiNotConfiguredError
      ? 'AI_NOT_CONFIGURED'
      : reason instanceof GenerationFailedError ? reason.code : 'AI_FAILED'
    console.error(`[generate] Practice generation failed (code=${code}).`)
    recordGenerationFailure({
      code,
      requested: null,
      requestedItems: `${parsedLength} × ${type === 'QUIZ' ? 'quiz' : type === 'THEORY' ? 'theory questions' : 'flashcards'}`,
      detail: reason instanceof Error ? reason.message : String(reason),
    })
    await rollbackPersonalPaper(paper.id, path)
    if (creditReservation) await refundAiCredit(creditReservation.id)
    if (reason instanceof AiNotConfiguredError) {
      response.status(503).json({ code: 'AI_NOT_CONFIGURED', message: 'Practice generation is temporarily unavailable. Please try again later.' })
    } else if (reason instanceof GenerationFailedError && reason.code === 'AI_BAD_KEY') {
      response.status(502).json({ code: 'AI_BAD_KEY', message: 'Practice generation is temporarily unavailable. Please try again later.' })
    } else if (reason instanceof GenerationFailedError && reason.code === 'AI_BUSY') {
      response.status(502).json({ code: 'AI_BUSY', message: 'Practice creation is taking longer than expected. Please try again shortly.' })
    } else {
      response.status(502).json({ code: 'AI_FAILED', message: 'We could not create your study set. Please try again.' })
    }
    return
  }

  // 14–16. Persist the set in a single transaction: one Question row per item
  // (linked to the personal Paper), plus the GeneratedSet and its items with
  // sequential positions (0, 1, 2, …) matching the @@unique([setId, position])
  // constraint.
  try {
    const set = await prisma.generatedSet.create({
      data: {
        userId: profile.id,
        courseId: course.id,
        type,
        title: requestedTitle
          ? `${requestedTitle.replace(/\.(?:pdf|docx?)$/i, '').slice(0, 90)} ${type === 'THEORY' ? 'theory practice' : type === 'QUIZ' ? 'quiz' : 'flashcards'}`
          : setTitle(course, type, Boolean(courseId)),
        requestedLength: parsedLength,
        ...(parsedTimePerQuestion ? { timePerQuestion: parsedTimePerQuestion } : {}),
        items: {
          create: generated.map((item, position) => ({
            position,
            question: {
              create: {
                paperId: paper.id,
                prompt: item.prompt,
                answer: item.answer,
                explanation: item.explanation,
                metadata: item.metadata,
              },
            },
          })),
        },
      },
      include: {
        items: { orderBy: { position: 'asc' }, include: { question: true } },
      },
    })
    if (creditReservation) await completeAiCredit(creditReservation.id)
    try { await recordMissionAction(profile.id, type === 'FLASHCARD' ? 'FLASHCARD_SET_CREATED' : 'QUIZ_CREATED') }
    catch (reason) { console.error('[missions] Could not record completed study set:', reason) }
    response.status(201).json({ set })
  } catch (reason) {
    console.error('[generate] saving the generated set failed:', reason)
    await rollbackPersonalPaper(paper.id, path)
    if (creditReservation) await refundAiCredit(creditReservation.id)
    response.status(500).json({ message: 'The study set could not be saved. Please try again.' })
  }
}
