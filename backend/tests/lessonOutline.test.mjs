import test from 'node:test'
import assert from 'node:assert/strict'
import { buildLessonOutline } from '../dist/services/lessonOutline.js'

const samplePaper = `A NOTE ON MACHINE LEARNING\n\nAbstract\nThis paper introduces machine learning and explains why data matters.\n\n1. INTRODUCTION\nMachine learning systems use examples to improve their predictions. This introduction describes the central problem.\n\n2. SUPERVISED LEARNING\nA labelled dataset pairs each example with a target answer. Classification predicts a category, while regression predicts a number.\n\nREFERENCES\nSmith, A. (2020). A paper title. Journal of Examples.\n\nAPPENDIX\nAdditional derivation details.`

test('builds ordered sections and retains the opening and introduction', () => {
  const sections = buildLessonOutline(samplePaper)
  assert.deepEqual(sections.map((section) => section.title), ['A NOTE ON MACHINE LEARNING', 'Abstract', '1. INTRODUCTION', '2. SUPERVISED LEARNING', 'APPENDIX'])
  assert.match(sections[0].content, /A NOTE ON MACHINE LEARNING/)
  assert.match(sections[1].content, /This paper introduces/)
  assert.match(sections[2].content, /This introduction describes/)
  assert.ok(sections.findIndex((section) => section.title.startsWith('1.')) < sections.findIndex((section) => section.title.startsWith('2.')))
  assert.ok(!sections.some((section) => section.content.includes('Journal of Examples')))
  assert.ok(sections.some((section) => section.title === 'APPENDIX' && section.content.includes('Additional derivation details')))
})

test('splits long text into consecutive bounded sections without losing words', () => {
  const paragraph = Array.from({ length: 2600 }, (_, index) => `term${index}`).join(' ')
  const sections = buildLessonOutline(`INTRODUCTION\n${paragraph}`)
  assert.ok(sections.length > 2)
  assert.equal(sections.map((section) => section.content).join(' ').split(/\s+/).length, 2600)
  assert.ok(sections.every((section) => section.content.length > 0))
})

test('keeps a very short document in one section', () => {
  const sections = buildLessonOutline('A short note with one useful idea.')
  assert.equal(sections.length, 1)
  assert.match(sections[0].content, /one useful idea/)
})

test('does not lose text before a single oversized paragraph', () => {
  const opening = 'A short opening sentence comes first.'
  const long = Array.from({ length: 1800 }, (_, index) => `detail${index}`).join(' ')
  const sections = buildLessonOutline(`INTRODUCTION\n${opening} ${long}`)
  const joined = sections.map((section) => section.content).join(' ')
  assert.match(joined, /A short opening sentence comes first/)
  assert.match(joined, /detail1799/)
})
