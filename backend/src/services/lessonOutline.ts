export type LessonOutlineSection = { title: string; content: string }

const TARGET_TOKENS = 1_000
const MAX_TOKENS = 1_200

function estimateTokens(text: string) {
  return Math.ceil(text.trim().split(/\s+/).filter(Boolean).length * 1.3)
}

function isHeading(line: string, supplied: Set<string>) {
  const clean = line.trim().replace(/^#{1,6}\s*/, '')
  if (!clean || clean.length > 140 || clean.split(/\s+/).length > 18) return false
  if (supplied.has(clean.toLowerCase())) return true
  if (/^(?:\d+(?:\.\d+)*[.)]?|[IVXLCDM]+[.)])\s+[A-Z]/i.test(clean)) return true
  const letters = clean.replace(/[^A-Za-z]/g, '')
  if (letters.length >= 4 && clean === clean.toLocaleUpperCase() && /[A-Z]/.test(clean)) return true
  return clean.length <= 100 && clean.split(/\s+/).length <= 10 && !/[.!?;:]$/.test(clean)
    && /^(?:[A-Z][a-z]+|[A-Z]{2,})(?:\s+(?:[A-Z][a-z]+|[A-Z]{2,}|[a-z]{1,3}))*$/.test(clean)
}

function isPageNoise(line: string) {
  const value = line.trim()
  return /^(?:page\s+\d+(?:\s+of\s+\d+)?|\u00a9\s*\d{4}|all rights reserved\.?|downloaded from .+)$/i.test(value)
}

function splitLongParagraph(paragraph: string): string[] {
  const sentences = paragraph.match(/[^.!?]+(?:[.!?]+["')\]]*|$)/g) ?? [paragraph]
  const out: string[] = []
  let current = ''
  for (const sentence of sentences) {
    if (estimateTokens(`${current} ${sentence}`) > MAX_TOKENS && current) {
      out.push(current.trim())
      current = ''
    }
    if (estimateTokens(sentence) > MAX_TOKENS) {
      if (current.trim()) { out.push(current.trim()); current = '' }
      const words = sentence.split(/\s+/)
      let piece = ''
      for (const word of words) {
        if (estimateTokens(`${piece} ${word}`) > MAX_TOKENS && piece) { out.push(piece.trim()); piece = '' }
        piece += `${piece ? ' ' : ''}${word}`
      }
      current = piece
    } else current += `${current ? ' ' : ''}${sentence.trim()}`
  }
  if (current.trim()) out.push(current.trim())
  return out
}

/** Build stable, ordered lesson sections without asking an AI to outline the source. */
export function buildLessonOutline(text: string, headingHints: string[] = []): LessonOutlineSection[] {
  const supplied = new Set(headingHints.map((hint) => hint.trim().toLowerCase()).filter(Boolean))
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const groups: Array<{ title: string; lines: string[] }> = []
  let current = { title: 'Beginning', lines: [] as string[] }
  let skippingReferences = false
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed || isPageNoise(trimmed)) {
      if (!skippingReferences && current.lines.length && current.lines.at(-1) !== '') current.lines.push('')
      continue
    }
    if (/^(?:references|bibliography|works cited|literature cited)\s*$/i.test(trimmed)) {
      skippingReferences = true
      continue
    }
    if (skippingReferences) {
      if (!isHeading(trimmed, supplied)) continue
      skippingReferences = false
    }
    if (isHeading(trimmed, supplied)) {
      const body = current.lines.join('\n').trim()
      if (body || groups.length === 0 || current.title !== 'Beginning') groups.push({ title: current.title, lines: current.lines })
      current = { title: trimmed.replace(/^#{1,6}\s*/, ''), lines: [] }
      continue
    }
    current.lines.push(line)
  }
  if (current.lines.join('\n').trim() || groups.length === 0) groups.push(current)

  const sections: LessonOutlineSection[] = []
  for (const group of groups) {
    const paragraphs = group.lines.join('\n').split(/\n\s*\n/).map((value) => value.trim()).filter(Boolean)
    if (!paragraphs.length && group.title !== 'Beginning') {
      sections.push({ title: group.title, content: group.title })
      continue
    }
    let part = ''
    let partNumber = 1
    const flush = () => {
      if (!part.trim()) return
      sections.push({ title: partNumber === 1 ? group.title : `${group.title} (continued ${partNumber})`, content: part.trim() })
      part = ''
      partNumber += 1
    }
    for (const paragraph of paragraphs) {
      for (const piece of splitLongParagraph(paragraph)) {
        if (part && estimateTokens(`${part}\n\n${piece}`) > TARGET_TOKENS) flush()
        part += `${part ? '\n\n' : ''}${piece}`
      }
    }
    flush()
  }
  if (!sections.length) sections.push({ title: 'Beginning', content: text.trim() || text })
  return sections
}
