/**
 * Grading, kept separate from the UI and from the model.
 *
 * v1 is deliberately mechanical: overlap between the answer and the reference
 * statement. It is explainable ("you covered 3 of 5 key terms"), deterministic
 * and free. The LLM grader will replace this function behind the same shape.
 */
export interface Grade {
  /** 0–5. */
  score: number
  /** Share of the reference's key terms the answer covered. */
  coverage: number
  missing: string[]
  feedback: string
}

const STOP = new Set([
  'a', 'an', 'the', 'of', 'to', 'in', 'is', 'are', 'and', 'or', 'for', 'on', 'with', 'by',
  'that', 'this', 'it', 'as', 'be', 'from', 'at', 'which', 'can', 'its', 'their', 'we', 'you',
  '的', '了', '是', '在', '和', '与', '或', '通过', '进行', '可以', '这个', '一个',
])

/** Lower-cased terms, keeping CJK runs whole (no tokenizer dependency). */
export function terms(text: string): string[] {
  const latin = text.toLowerCase().match(/[a-z][a-z0-9+#.-]*/g) ?? []
  const cjk = text.match(/[\u4e00-\u9fff]{2,}/g) ?? []
  return [...latin, ...cjk].filter((term) => term.length > 1 && !STOP.has(term))
}

/** Scores one answer against the reference statement. */
export function gradeAnswer(answer: string, reference: string): Grade {
  const wanted = Array.from(new Set(terms(reference)))
  if (wanted.length === 0) {
    return { score: 0, coverage: 0, missing: [], feedback: 'Nothing to grade against.' }
  }

  const got = new Set(terms(answer))
  const hits = wanted.filter((term) => got.has(term))
  const coverage = hits.length / wanted.length
  const missing = wanted.filter((term) => !got.has(term)).slice(0, 3)

  const score =
    coverage >= 0.9 ? 5 : coverage >= 0.75 ? 4 : coverage >= 0.6 ? 3 : coverage >= 0.4 ? 2 : coverage >= 0.2 ? 1 : 0

  const feedback =
    missing.length === 0
      ? 'All key terms covered.'
      : `Covered ${hits.length}/${wanted.length} key terms. Missing: ${missing.join(', ')}`

  return { score, coverage, missing, feedback }
}
