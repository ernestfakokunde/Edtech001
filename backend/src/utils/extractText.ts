import mammoth from 'mammoth'
import { PDFParse } from 'pdf-parse'
import type { SupportedPaperExtension } from './file.js'

/**
 * Extracts raw text from an uploaded file.
 *
 * - .pdf  → pdf-parse (pdfjs-dist based, handles most text-based PDFs).
 * - .docx → mammoth (Open XML .docx only).
 * - .doc  → not supported: mammoth cannot reliably parse the legacy binary
 *           Word format. Converting .doc → .docx/.pdf first is the planned
 *           next step (see the generate-flow handoff spec).
 *
 * @param file        The Multer in-memory uploaded file.
 * @param extension   Validated extension from fileExtension().
 * @returns           The document's plain text.
 */
export async function extractText(file: Express.Multer.File, extension: SupportedPaperExtension): Promise<string> {
  if (extension === 'pdf') return extractPdf(file.buffer)
  if (extension === 'docx') return extractDocx(file.buffer)
  throw new Error('Legacy .doc (binary Word) files are not supported yet. Save the document as .docx or .pdf and upload it again.')
}

export async function extractLessonText(file: Express.Multer.File, extension: SupportedPaperExtension): Promise<{ text: string; headingHints: string[] }> {
  if (extension === 'pdf') {
    const parser = new PDFParse({ data: file.buffer })
    try {
      const result = await parser.getText()
      const info = await parser.getInfo()
      const flatten = (nodes: typeof info.outline): string[] => (nodes ?? []).flatMap((node) => [node.title, ...flatten(node.items)])
      return { text: result.text, headingHints: flatten(info.outline) }
    } finally { await parser.destroy() }
  }
  if (extension === 'docx') {
    const result = await mammoth.convertToHtml({ buffer: file.buffer })
    const headingHints: string[] = []
    const text = result.value.replace(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/gi, (_tag, _level: string, body: string) => {
      const heading = body.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').trim()
      if (heading) headingHints.push(heading)
      return `\n\n${heading}\n\n`
    }).replace(/<\/(?:p|li|tr|table|div)>/gi, '\n\n').replace(/<br\s*\/?\s*>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    return { text: text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n'), headingHints }
  }
  throw new Error('Legacy .doc files are not supported.')
}

async function extractPdf(buffer: Express.Multer.File['buffer']): Promise<string> {
  const parser = new PDFParse({ data: buffer })
  try {
    const result = await parser.getText()
    return result.text
  } finally {
    await parser.destroy()
  }
}

async function extractDocx(buffer: Express.Multer.File['buffer']): Promise<string> {
  const result = await mammoth.extractRawText({ buffer })
  return result.value
}
