import { randomUUID } from 'node:crypto'
import type { Request, Response } from 'express'
import type { AuthenticatedRequest } from '../middleware/auth.js'
import { AiNotConfiguredError, AiResearchUnavailableError, chatWithStudyMaterialStream, GenerationFailedError, type StudyChatMessage, type StudyChatMode, type StudyChatSource } from '../services/ai.service.js'
import { extractLessonText } from '../utils/extractText.js'
import { assertDocumentSignature, fileExtension } from '../utils/file.js'
import { AiCreditsExhaustedError, getAiCreditQuota, refundAiCredit, reserveAiCredit } from '../services/aiCredits.service.js'
import { recordMissionAction } from '../services/missions.service.js'
import { prisma } from '../lib/prisma.js'
import { Prisma } from '@prisma/client'
import { buildLessonOutline } from '../services/lessonOutline.js'

const MAX_DOCUMENT_TEXT = 200_000
const FREE_CHAT_HISTORY_MESSAGES = 5
const PAID_CHAT_HISTORY_MESSAGES = 20
const FREE_CHAT_RETENTION = 5
const PAID_CHAT_RETENTION = 50
type StoredLearnMessage = StudyChatMessage & { mode?: StudyChatMode; turnId?: string; attachmentName?: string; quizSet?: Prisma.InputJsonValue; sources?: StudyChatSource[]; partDone?: boolean; lessonPartIdx?: number }
const STUDY_CHAT_MODES = new Set<StudyChatMode>(['tutor', 'math', 'research', 'writing', 'theory'])

function isContinueRequest(question: string) { return /^(?:next(?:\s+section)?|continue(?:\s+to\s+the\s+next\s+section)?|go\s+on|move\s+on)[.!?]*$/i.test(question.trim()) }
function shortPartSummary(answer: string) {
  const plain = answer.replace(/\[PART_DONE\]/g, '').replace(/[#*_`]/g, '').trim()
  const sentences = plain.match(/[^.!?]+[.!?]+|[^.!?]+$/g)?.map((item) => item.trim()).filter(Boolean) ?? []
  return sentences.slice(0, 3).join(' ').slice(0, 700)
}
function updateRunningSummary(previous: string, current: string) {
  const combined = [previous, current].filter(Boolean).join(' ')
  if (combined.length <= 1_800) return combined
  const sentences = combined.match(/[^.!?]+[.!?]+|[^.!?]+$/g)?.map((item) => item.trim()).filter(Boolean) ?? []
  return [...sentences.slice(0, 2), ...sentences.slice(-4)].join(' ').slice(0, 1_800)
}

function chatHistoryLimit(profile: { subscriptionPlan: string; tier: 'FREE' | 'PREMIUM'; premiumUntil: Date | null }) {
  const hasActivePlan = profile.premiumUntil !== null
    && profile.premiumUntil > new Date()
    && (profile.subscriptionPlan !== 'FREE' || profile.tier === 'PREMIUM')
  return hasActivePlan ? PAID_CHAT_HISTORY_MESSAGES : FREE_CHAT_HISTORY_MESSAGES
}

function activePaidPlan(profile: { subscriptionPlan: string; tier: 'FREE' | 'PREMIUM'; premiumUntil: Date | null }) {
  return chatHistoryLimit(profile) === PAID_CHAT_HISTORY_MESSAGES
}

function readStoredSources(value: unknown): StudyChatSource[] {
  if (!Array.isArray(value)) return []
  return [...new Map(value.flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return []
    const source = entry as { title?: unknown; url?: unknown }
    if (typeof source.url !== 'string' || typeof source.title !== 'string') return []
    try {
      const parsed = new URL(source.url)
      if (!['http:', 'https:'].includes(parsed.protocol)) return []
      const url = parsed.href
      return [[url, { title: source.title.trim().slice(0, 240) || url, url }] as const]
    } catch {
      return []
    }
  })).values()].slice(0, 8)
}

async function trimLearnChats(profile: { id: string; subscriptionPlan: string; tier: 'FREE' | 'PREMIUM'; premiumUntil: Date | null }) {
  const retentionLimit = activePaidPlan(profile) ? PAID_CHAT_RETENTION : FREE_CHAT_RETENTION
  const oldChats = await prisma.learnChat.findMany({ where: { profileId: profile.id }, orderBy: { updatedAt: 'desc' }, skip: retentionLimit, select: { id: true } })
  if (oldChats.length) await prisma.learnChat.deleteMany({ where: { id: { in: oldChats.map((item) => item.id) }, profileId: profile.id } })
}

function readStoredMessages(value: unknown): StoredLearnMessage[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return []
    const item = entry as { role?: unknown; content?: unknown; mode?: unknown; turnId?: unknown; attachmentName?: unknown; quizSet?: unknown; sources?: unknown; partDone?: unknown; lessonPartIdx?: unknown }
    return (item.role === 'user' || item.role === 'assistant') && typeof item.content === 'string'
      ? [{ role: item.role as StudyChatMessage['role'], content: item.content.slice(0, item.role === 'user' ? MAX_DOCUMENT_TEXT : 8000), ...(typeof item.mode === 'string' && STUDY_CHAT_MODES.has(item.mode as StudyChatMode) ? { mode: item.mode as StudyChatMode } : {}), ...(typeof item.turnId === 'string' ? { turnId: item.turnId.slice(0, 100) } : {}), ...(typeof item.attachmentName === 'string' ? { attachmentName: item.attachmentName.slice(0, 255) } : {}), ...(item.quizSet && typeof item.quizSet === 'object' ? { quizSet: item.quizSet as Prisma.InputJsonValue } : {}), ...(readStoredSources(item.sources).length ? { sources: readStoredSources(item.sources) } : {}), ...(item.partDone === true ? { partDone: true } : {}), ...(Number.isInteger(item.lessonPartIdx) && Number(item.lessonPartIdx) >= 0 ? { lessonPartIdx: Number(item.lessonPartIdx) } : {}) }]
      : []
  }).slice(-100)
}

export async function listLearnChats(request: Request, response: Response) {
  const { profile } = request as AuthenticatedRequest
  await trimLearnChats(profile)
  const chats = await prisma.learnChat.findMany({
    where: { profileId: profile.id },
    orderBy: { updatedAt: 'desc' },
    take: activePaidPlan(profile) ? PAID_CHAT_RETENTION : FREE_CHAT_RETENTION,
    select: { id: true, title: true, updatedAt: true, messages: true },
  })
  response.json({ chats: chats.map((chat) => ({
    id: chat.id,
    title: chat.title,
    updatedAt: chat.updatedAt,
    preview: readStoredMessages(chat.messages).at(-1)?.content.slice(0, 100) ?? '',
  })) })
}

export async function getLearnChat(request: Request, response: Response) {
  const { profile } = request as AuthenticatedRequest
  await trimLearnChats(profile)
  const id = typeof request.params.id === 'string' ? request.params.id : ''
  const chat = await prisma.learnChat.findFirst({ where: { id, profileId: profile.id } })
  if (!chat) { response.status(404).json({ message: 'That chat could not be found.' }); return }
  response.json({ chat: {
    id: chat.id, title: chat.title, topic: chat.topic, documentName: chat.documentName,
    documentText: null, messages: readStoredMessages(chat.messages), updatedAt: chat.updatedAt,
  } })
}

export async function clearLearnChats(request: Request, response: Response) {
  const { profile } = request as AuthenticatedRequest
  const deleted = await prisma.learnChat.deleteMany({ where: { profileId: profile.id } })
  response.json({ deletedCount: deleted.count })
}

function uploadFile(request: Request) {
  return (request as AuthenticatedRequest & { file?: Express.Multer.File }).file
}

export async function readLearnDocument(request: Request, response: Response) {
  const file = uploadFile(request)
  if (!file) { response.status(400).json({ message: 'Choose a PDF or DOCX file to start a study session.' }); return }
  const extension = fileExtension(file)
  if (extension !== 'pdf' && extension !== 'docx') { response.status(415).json({ message: 'Learn with AI supports PDF and DOCX files.' }); return }
  assertDocumentSignature(file)
  let extracted: { text: string; headingHints: string[] }
  try { extracted = await extractLessonText(file, extension) }
  catch { response.status(422).json({ message: 'We could not read this document. Try another file.' }); return }
  const text = extracted.text
  if (!text.trim()) {
    response.status(422).json({ message: 'This document does not contain enough selectable text. Scanned or image-only documents are not supported in Learn with AI.' })
    return
  }
  if (text.length > MAX_DOCUMENT_TEXT) {
    response.status(413).json({ message: 'This document is too long to keep complete in one study chat. Split it into smaller documents so no material is cut off.' })
    return
  }
  const { profile } = request as AuthenticatedRequest
  const outline = buildLessonOutline(text, extracted.headingHints)
  const requestedChatId = typeof request.body?.chatId === 'string' ? request.body.chatId : ''
  const existingChat = requestedChatId ? await prisma.learnChat.findFirst({ where: { id: requestedChatId, profileId: profile.id } }) : null
  if (requestedChatId && !existingChat) { response.status(404).json({ message: 'That chat could not be found. Start a new chat.' }); return }
  const outlineToAppend = existingChat?.documentText ? [...buildLessonOutline(existingChat.documentText), ...outline] : outline
  const chatId = existingChat?.id ?? `c${randomUUID().replace(/-/g, '')}`
  await prisma.$transaction(async (tx) => {
    const chat = existingChat
      ? await tx.learnChat.update({ where: { id: existingChat.id }, data: { documentName: [existingChat.documentName, file.originalname].filter(Boolean).join(', ').slice(0, 255), documentText: null } })
      : await tx.learnChat.create({ data: { id: chatId, profileId: profile.id, title: file.originalname.slice(0, 120), documentName: file.originalname.slice(0, 255), messages: [] } })
    const oldLesson = await tx.lesson.findUnique({ where: { documentId: chat.id } })
    const startIndex = oldLesson?.totalSections ?? 0
    const lesson = oldLesson
      ? await tx.lesson.update({ where: { id: oldLesson.id }, data: { totalSections: startIndex + outlineToAppend.length, status: 'in_progress' } })
      : await tx.lesson.create({ data: { id: `l${randomUUID().replace(/-/g, '')}`, userId: profile.id, documentId: chat.id, totalSections: outlineToAppend.length } })
    await tx.lessonSection.createMany({ data: outlineToAppend.map((section, idx) => ({ id: `s${randomUUID().replace(/-/g, '')}`, lessonId: lesson.id, idx: startIndex + idx, title: section.title, content: section.content })) })
  })
  await trimLearnChats(profile)
  response.json({ title: file.originalname, chatId })
}

export async function askLearnTutor(request: Request, response: Response) {
  const { profile } = request as AuthenticatedRequest
  const body = request.body && typeof request.body === 'object'
    ? request.body as { documentText?: unknown; documentName?: unknown; appendDocument?: unknown; attachmentName?: unknown; topic?: unknown; question?: unknown; initialMessage?: unknown; chatTitle?: unknown; history?: unknown; chatId?: unknown; quizSetId?: unknown; mode?: unknown; turnId?: unknown }
    : {}
  const requestedChatId = typeof body.chatId === 'string' ? body.chatId : undefined
  let savedChat = requestedChatId
    ? await prisma.learnChat.findFirst({ where: { id: requestedChatId, profileId: profile.id } })
    : null
  if (requestedChatId && !savedChat) { response.status(404).json({ message: 'That chat could not be found. Start a new chat.' }); return }
  const topic = (savedChat?.topic ?? (typeof body.topic === 'string' ? body.topic.trim() : '')).slice(0, 200)
  const incomingText = typeof body.documentText === 'string' ? body.documentText.trim() : ''
  const incomingName = typeof body.documentName === 'string' ? body.documentName.trim().slice(0, 255) : ''
  const appendDocument = Boolean(savedChat?.documentText && body.appendDocument === true && incomingText)
  const text = appendDocument
    ? `${savedChat!.documentText}\n\n[Additional document: ${incomingName || 'uploaded document'}]\n${incomingText}`
    : incomingText || savedChat?.documentText || ''
  const documentName = appendDocument
    ? `${savedChat!.documentName || 'Previous document'}, ${incomingName || 'uploaded document'}`.slice(0, 255)
    : incomingName || savedChat?.documentName || ''
  const attachmentName = typeof body.attachmentName === 'string' ? body.attachmentName.trim().slice(0, 255) : ''
  const question = typeof body.question === 'string' ? body.question.trim() : ''
  const initialMessage = typeof body.initialMessage === 'string' ? body.initialMessage.trim() : ''
  const chatTitle = typeof body.chatTitle === 'string' ? body.chatTitle.trim() : ''
  const mode = body.mode === undefined ? 'tutor' : body.mode
  const turnId = typeof body.turnId === 'string' && body.turnId.length > 0 && body.turnId.length <= 100 ? body.turnId : undefined
  if (typeof mode !== 'string' || !STUDY_CHAT_MODES.has(mode as StudyChatMode)) {
    response.status(400).json({ message: 'Choose a supported study mode.' }); return
  }
  if (!question || question.length > MAX_DOCUMENT_TEXT) { response.status(400).json({ message: 'Your message is too long for one study session. Split it into smaller sections and try again.' }); return }
  if (initialMessage.length > MAX_DOCUMENT_TEXT || chatTitle.length > MAX_DOCUMENT_TEXT) { response.status(413).json({ message: 'Your first message is too long for one study session. Split it into smaller sections and try again.' }); return }
  if (text.length > MAX_DOCUMENT_TEXT) {
    response.status(413).json({ message: 'This study material is too long for one chat. Split it into smaller sections and try again.' }); return
  }
  const quizSetId = typeof body.quizSetId === 'string' ? body.quizSetId : ''
  const quizSet = quizSetId ? await prisma.generatedSet.findFirst({
    where: { id: quizSetId, userId: profile.id, type: 'QUIZ' },
    include: { items: { orderBy: { position: 'asc' }, include: { question: true } } },
  }) : null
  if (quizSetId && !quizSet) { response.status(404).json({ message: 'The generated quiz could not be attached to this chat.' }); return }
  if (turnId) {
    let completedTurn: { chatId: string; content: string } | undefined
    const candidateChats = savedChat
      ? [{ id: savedChat.id, messages: savedChat.messages }]
      : await prisma.learnChat.findMany({ where: { profileId: profile.id }, orderBy: { updatedAt: 'desc' }, take: activePaidPlan(profile) ? PAID_CHAT_RETENTION : FREE_CHAT_RETENTION, select: { id: true, messages: true } })
    for (const candidate of candidateChats) {
      const priorReply = readStoredMessages(candidate.messages).find((message) => message.role === 'assistant' && message.turnId === turnId)
      if (priorReply) {
        completedTurn = { chatId: candidate.id, content: priorReply.content }
        break
      }
    }
    if (completedTurn) {
      response.setHeader('Content-Type', 'text/event-stream')
      response.setHeader('Cache-Control', 'no-cache')
      response.setHeader('Connection', 'keep-alive')
      response.write(`data: ${JSON.stringify({ starting: true, chatId: completedTurn.chatId })}\n\n`)
      response.write(`data: ${JSON.stringify({ content: completedTurn.content })}\n\n`)
      response.write(`data: ${JSON.stringify({ chatId: completedTurn.chatId, quota: await getAiCreditQuota(profile.id), complete: true, done: true })}\n\n`)
      response.write('data: [DONE]\n\n')
      response.end()
      return
    }
  }
  if (!savedChat && text && !quizSet) {
    const sections = buildLessonOutline(text)
    const id = `c${randomUUID().replace(/-/g, '')}`
    savedChat = await prisma.$transaction(async (tx) => {
      const chat = await tx.learnChat.create({ data: {
        id,
        profileId: profile.id,
        title: (chatTitle || topic || documentName || 'Pasted study material').slice(0, 120),
        documentName: documentName || 'Pasted study material',
        messages: [],
      } })
      const created = await tx.lesson.create({ data: { userId: profile.id, documentId: chat.id, totalSections: sections.length } })
      await tx.lessonSection.createMany({ data: sections.map((section, idx) => ({ lessonId: created.id, idx, title: section.title, content: section.content })) })
      return chat
    })
  }
  const historyLimit = chatHistoryLimit(profile)
  // Saved transcript messages can be longer than user prompts. Keep the full
  // bounded transcript for storage/display, but send only the recent context
  // window to the model and don't validate it against the shorter prompt cap.
  const storedHistory: StoredLearnMessage[] = savedChat ? readStoredMessages(savedChat.messages) : []
  const rawHistory = savedChat
    ? storedHistory.slice(-historyLimit)
    : Array.isArray(body.history) ? body.history : []
  if (!savedChat && rawHistory.length > PAID_CHAT_HISTORY_MESSAGES) { response.status(400).json({ message: 'Start a fresh chat to continue studying.' }); return }
  const history: StudyChatMessage[] = []
  for (const item of rawHistory) {
    if (!item || typeof item !== 'object') { response.status(400).json({ message: 'The conversation could not be read.' }); return }
    const message = item as { role?: unknown; content?: unknown; attachmentName?: unknown }
    const maximumMessageLength = savedChat ? 8000 : 2000
    if ((message.role !== 'user' && message.role !== 'assistant') || typeof message.content !== 'string' || message.content.length > maximumMessageLength) {
      response.status(400).json({ message: 'The conversation could not be read.' }); return
    }
    history.push({ role: message.role, content: message.content.slice(0, 8000) })
    if (!savedChat) storedHistory.push({ role: message.role, content: message.content.slice(0, 8000), ...(typeof message.attachmentName === 'string' ? { attachmentName: message.attachmentName.slice(0, 255) } : {}) })
  }
  let lesson = savedChat ? await prisma.lesson.findUnique({ where: { documentId: savedChat.id } }) : null
  if (!lesson && text && savedChat) {
    const sections = buildLessonOutline(text)
    const documentId = savedChat.id
    lesson = await prisma.$transaction(async (tx) => {
      const created = await tx.lesson.create({ data: { userId: profile.id, documentId, totalSections: sections.length } })
      await tx.lessonSection.createMany({ data: sections.map((section, idx) => ({ lessonId: created.id, idx, title: section.title, content: section.content })) })
      await tx.learnChat.update({ where: { id: documentId }, data: { documentText: null } })
      return created
    })
  }
  const lessonSection = lesson && lesson.currentIndex < lesson.totalSections
    ? await prisma.lessonSection.findUnique({ where: { lessonId_idx: { lessonId: lesson.id, idx: lesson.currentIndex } } })
    : null
  const lastTutorMessage = storedHistory.at(-1)
  const previousPartDone = lastTutorMessage?.role === 'assistant' && Boolean(lastTutorMessage.partDone)
  const continueRequested = isContinueRequest(question)
  const previousLessonPartIdx = lastTutorMessage?.lessonPartIdx
    ?? (previousPartDone && lesson ? lesson.currentIndex - 1 : undefined)
  const followUp = Boolean(lesson && !continueRequested && previousLessonPartIdx !== undefined && previousLessonPartIdx < lesson.currentIndex)
  const followUpSection = followUp && lesson
    ? await prisma.lessonSection.findUnique({ where: { lessonId_idx: { lessonId: lesson.id, idx: previousLessonPartIdx! } } })
    : null
  const activeLessonSection = followUpSection ?? lessonSection
  const allDone = Boolean(lesson && lesson.status === 'completed' && !followUp)
  const introOnly = Boolean(lesson && !quizSet && lesson.currentIndex === 0 && storedHistory.length === 0 && !followUp && !continueRequested)
  const outlineTitles = lesson ? [...new Set((await prisma.lessonSection.findMany({
    where: { lessonId: lesson.id }, orderBy: { idx: 'asc' }, select: { title: true },
  })).map(({ title }) => title.replace(/\s+\(continued\s+\d+\)$/i, '').trim())
    .filter((title) => title && !/^(?:beginning|abstract|document overview)$/i.test(title)))].slice(0, 30) : []
  const creditRequestId = randomUUID()
  let creditReservation: { id: string } | undefined
  let streamStarted = false
  try {
    creditReservation = await reserveAiCredit(profile.id, 'LEARN', creditRequestId)
    if (!savedChat) {
      savedChat = await prisma.learnChat.create({ data: {
        profileId: profile.id,
        title: (chatTitle || topic || documentName || question).slice(0, 120),
        topic: topic || null,
        documentName: documentName || null,
        messages: [],
      } })
    }
    response.setHeader('Content-Type', 'text/event-stream')
    response.setHeader('Cache-Control', 'no-cache')
    response.setHeader('Connection', 'keep-alive')
    streamStarted = true
    let clientDisconnected = false
    response.on('close', () => { if (!response.writableEnded) clientDisconnected = true })
    response.write(`data: ${JSON.stringify({ starting: true, ...(savedChat ? { chatId: savedChat.id } : {}) })}\n\n`)
    let fullAnswer = ''
    let pending = ''
    let partDone = false
    let modelComplete = false
    let sources: StudyChatSource[] = []
    const marker = '[PART_DONE]'
    const emit = (content: string) => { if (content) { response.write(`data: ${JSON.stringify({ content })}\n\n`); fullAnswer += content; streamStarted = true } }
    const tutorQuestion = quizSet
      ? 'A quiz has been generated and attached to this chat message. Briefly introduce it and invite the student to take it or download the question paper. Do not write out the quiz questions again.'
      : allDone
        ? `We have already covered the complete document. Give a brief, friendly recap using this recap: ${lesson?.runningSummary || ''}`
        : activeLessonSection
          ? continueRequested ? 'Begin teaching this next document section now. Do not repeat the previous section.' : question
          : question
    for await (const event of chatWithStudyMaterialStream({
      text: activeLessonSection?.content || undefined,
      topic: lesson ? undefined : topic || undefined,
      question: tutorQuestion,
      history: history.slice(-historyLimit),
      mode: mode as StudyChatMode,
      ...(lesson && activeLessonSection ? { lesson: { idx: activeLessonSection.idx, total: lesson.totalSections, title: activeLessonSection.title, runningSummary: lesson.runningSummary, outlineTitles, ...(introOnly ? { introOnly: true } : {}), ...(followUp ? { followUp: true } : {}) } } : {}),
    })) {
      if (event.type === 'sources') {
        sources = readStoredSources(event.sources)
        response.write(`data: ${JSON.stringify({ sources })}\n\n`)
        continue
      }
      if (event.type === 'completion') {
        modelComplete = event.complete
        continue
      }
      if (partDone) continue
      const chunk = event.text
      pending += chunk
      const markerIndex = pending.indexOf(marker)
      if (markerIndex >= 0) {
        emit(pending.slice(0, markerIndex))
        pending = ''
        partDone = true
      } else {
        let held = 0
        for (let size = Math.min(marker.length - 1, pending.length); size > 0; size -= 1) {
          if (marker.startsWith(pending.slice(-size))) { held = size; break }
        }
        emit(pending.slice(0, pending.length - held))
        pending = pending.slice(pending.length - held)
      }
    }
    if (pending && !partDone) {
      let partialMarkerLength = 0
      for (let size = Math.min(marker.length - 1, pending.length); size > 0; size -= 1) {
        if (marker.startsWith(pending.slice(-size))) { partialMarkerLength = size; break }
      }
      emit(pending.slice(0, pending.length - partialMarkerLength).replace(marker, ''))
    }
    if (!modelComplete) {
      await refundAiCredit(creditReservation.id)
      creditReservation = undefined
      response.write(`data: ${JSON.stringify({ error: 'The reply did not finish. Retry to get a complete answer.', incomplete: true, ...(savedChat ? { chatId: savedChat.id } : {}) })}\n\n`)
      response.end()
      return
    }
    if (clientDisconnected || request.aborted || response.destroyed) {
      await refundAiCredit(creditReservation.id)
      creditReservation = undefined
      return
    }
    const messages = [...storedHistory, { role: 'user' as const, content: initialMessage || question, mode: mode as StudyChatMode, ...(attachmentName ? { attachmentName } : {}) }, { role: 'assistant' as const, content: fullAnswer, mode: mode as StudyChatMode, ...(sources.length ? { sources } : {}), ...(turnId ? { turnId } : {}), ...(partDone && !followUp ? { partDone: true } : {}), ...(activeLessonSection && lesson ? { lessonPartIdx: activeLessonSection.idx } : {}), ...(quizSet ? { quizSet: JSON.parse(JSON.stringify(quizSet)) as Prisma.InputJsonValue } : {}) }].slice(-100)
    const quota = await getAiCreditQuota(profile.id)
    const chat = await prisma.$transaction(async (tx) => {
      if (lesson && activeLessonSection && partDone && !followUp) {
        const partSummary = shortPartSummary(fullAnswer)
        const runningSummary = updateRunningSummary(lesson.runningSummary, partSummary)
        const currentIndex = activeLessonSection.idx + 1
        await tx.lesson.update({ where: { id: lesson.id }, data: { runningSummary, currentIndex, ...(currentIndex >= lesson.totalSections ? { status: 'completed' } : {}) } })
      }
      const saved = await tx.learnChat.update({ where: { id: savedChat!.id }, data: {
        messages,
        title: savedChat!.title,
        topic: topic || null,
        documentName: documentName || null,
        documentText: null,
      } })
      await tx.aiCreditUsage.updateMany({ where: { id: creditReservation!.id, status: 'RESERVED' }, data: { status: 'COMPLETED' } })
      return saved
    })
    creditReservation = undefined
    response.write(`data: ${JSON.stringify({ chatId: chat.id, quota, complete: true, done: true })}\n\n`)
    response.write('data: [DONE]\n\n')
    response.end()
    try { await trimLearnChats(profile) }
    catch (reason) { console.error('[learn] Could not trim saved chats:', reason) }
    try { await recordMissionAction(profile.id, 'LEARN_MESSAGE_SENT') }
    catch (reason) { console.error('[missions] Could not record completed tutor message:', reason) }
  } catch (reason) {
    if (creditReservation) await refundAiCredit(creditReservation.id)
    if (response.headersSent && streamStarted) {
      const researchUnavailable = reason instanceof AiResearchUnavailableError
      if (reason instanceof GenerationFailedError) {
        console.error('[learn/chat] AI provider failed during stream:', reason.code, reason.message)
      } else {
        console.error('[learn/chat] Tutor stream failed after response started:', reason)
      }
      const message = researchUnavailable
        ? reason.message
        : reason instanceof GenerationFailedError && reason.code === 'AI_BUSY'
          ? 'Your tutor is busy right now. Please try again shortly.'
          : 'The answer was interrupted. Please try again.'
      response.write(`data: ${JSON.stringify({ error: message, ...(!researchUnavailable ? { incomplete: true } : {}), ...(savedChat ? { chatId: savedChat.id } : {}) })}\n\n`)
      response.end()
      return
    }
    if (reason instanceof AiCreditsExhaustedError) {
      const quota = await getAiCreditQuota(profile.id)
      response.status(429).json({ message: `You have used all ${quota.limit} AI credits for this month. Your credits reset next month.`, quota })
      return
    }
    if (reason instanceof AiNotConfiguredError) { response.status(503).json({ message: 'AI tutoring is temporarily unavailable. Please try again later.', code: 'AI_NOT_CONFIGURED' }); return }
    if (reason instanceof GenerationFailedError) {
      console.error('[learn/chat] AI provider failed:', reason.message)
      response.status(reason.code === 'AI_BUSY' ? 503 : 502).json({ message: reason.code === 'AI_BUSY' ? 'Your tutor is busy right now. Please try again shortly.' : 'We could not get an answer just now. Please try again.', code: reason.code })
      return
    }
    console.error('[learn/chat] Unexpected tutor error:', reason)
    response.status(500).json({ message: 'We could not answer that just now. Please try again.' })
  }
}
