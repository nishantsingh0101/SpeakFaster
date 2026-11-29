/**
 * simModel.ts
 * The time model behind scripts/simulate.ts: how long one simulated person
 * takes to answer one round on a given board. Pure, so it is unit tested.
 */

/**
 * Per person ranges, drawn uniformly:
 * - wps: 3 to 5 words a second, silent reading of short phrases
 * - point: 0.5 to 1.3 s to move onto a target, plus the app's 0.9 s dwell
 * - letter: 2 to 3.2 s per letter on a dwell letter board, cut by word prediction
 * - settle: 15% to 30% chance of accepting a near miss instead of spelling
 */
export const SPEEDS = { wps: [3, 5], point: [0.5, 1.3], dwell: 0.9, letter: [2, 3.2], prediction: 0.65, settle: [0.15, 0.3] } as const

export interface ReplySet {
  replies: string[]
  /** 1 to 4 for the reply that says what was meant, 0 for none. */
  match: number
  waitSeconds: number
}

export interface Person {
  wps: number
  point: number
  letter: number
  settle: number
}

export interface Round {
  seconds: number
  meant: number
  spelled: number
}

const words = (t: string): number => t.trim().split(/\s+/).length

/** One person answering one round on one board. */
export function answer(set: ReplySet, intention: string, rand: () => number, p: Person): Round {
  // Read the replies in order until the right one, or all of them if none fits.
  const read = set.match > 0 ? set.replies.slice(0, set.match) : set.replies
  const reading = read.reduce((sum, r) => sum + words(r) / p.wps, 0)
  const choose = p.point + SPEEDS.dwell
  const base = set.waitSeconds + reading + choose
  if (set.match > 0) return { seconds: base, meant: 1, spelled: 0 }
  if (rand() < p.settle) return { seconds: base, meant: 0, spelled: 0 }
  // Spell it: one letter at a time, helped by word prediction, then speak.
  const letters = intention.replace(/[^a-z]/gi, '').length
  return { seconds: base + letters * p.letter * SPEEDS.prediction + choose, meant: 1, spelled: 1 }
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function shuffled<T>(items: readonly T[], rand: () => number): T[] {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j] as T, copy[i] as T]
  }
  return copy
}
