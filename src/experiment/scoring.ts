/**
 * scoring.ts
 * Turns a participant's answers into the numbers shown on their result card,
 * and the Flagsmith results payload into the numbers on the live results board.
 */

export interface Answer {
  scenarioId: string
  seconds: number
  via: 'reply' | 'spelled'
  meant: boolean | null
  text: string
}

export interface Summary {
  answers: number
  averageSeconds: number
  meantRate: number
  spelledRate: number
  /** Speaking rate in words per minute, from the words actually spoken. */
  wordsPerMinute: number
}

export function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter((w) => w.length > 0).length
}

export function summarise(answers: Answer[]): Summary {
  if (answers.length === 0) return { answers: 0, averageSeconds: 0, meantRate: 0, spelledRate: 0, wordsPerMinute: 0 }
  const totalSeconds = answers.reduce((s, a) => s + a.seconds, 0)
  const judged = answers.filter((a) => a.meant !== null)
  const words = answers.reduce((s, a) => s + wordCount(a.text), 0)
  return {
    answers: answers.length,
    averageSeconds: totalSeconds / answers.length,
    meantRate: judged.length ? judged.filter((a) => a.meant).length / judged.length : 0,
    spelledRate: answers.filter((a) => a.via === 'spelled').length / answers.length,
    wordsPerMinute: totalSeconds > 0 ? (words / totalSeconds) * 60 : 0,
  }
}

// ---------------------------------------------------------------------------
// Live results: Flagsmith's experiment results payload
// ---------------------------------------------------------------------------

export interface ArmStats {
  n: number
  sum: number
}

export interface MetricResult {
  key: string
  label: string
  /** Per arm mean (sum / n), or null when the arm has no data yet. */
  means: Record<string, number | null>
  n: Record<string, number>
  /** Flagsmith's probability that the variant beats control, when it has one. */
  probability: number | null
}

/** Finds the first number under a key containing "prob" (the inference shape is not documented). */
export function findProbability(inference: unknown): number | null {
  if (inference === null || typeof inference !== 'object') return null
  for (const [k, v] of Object.entries(inference as Record<string, unknown>)) {
    // Flagsmith calls it chance_to_win; other engines say probability.
    if (typeof v === 'number' && /prob|chance/i.test(k) && v >= 0 && v <= 1) return v
    const nested = findProbability(v)
    if (nested !== null) return nested
  }
  return null
}

/** A chance as people should read it: 99.9% is "over 99%", never "100%". */
export function formatChance(p: number): string {
  if (p >= 0.995) return 'over 99%'
  if (p <= 0.005) return 'under 1%'
  return `${Math.round(p * 100)}%`
}

export function armMean(arm: ArmStats | undefined): number | null {
  return arm && arm.n > 0 ? arm.sum / arm.n : null
}
