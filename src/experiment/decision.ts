/**
 * decision.ts
 * The decision rule from PREREGISTRATION.md, as a pure function so it is unit
 * tested. It reads Flagsmith's own numbers and never computes its own statistics.
 *
 * Flagsmith's inference for a variant looks like
 *   { lift, ci_low, ci_high, chance_to_win }
 * where chance_to_win is the chance the variant beats control in the metric's
 * good direction, and the interval is for the relative change.
 */

export const RULE = {
  minPerArm: 50,
  chanceToShip: 0.95,
  /** Below this, Flagsmith's sample ratio test says the 50/50 split is broken. */
  srmAlarm: 0.01,
} as const

export type Verdict = 'SHIP AI REPLIES' | 'KEEP PHRASE BANK' | 'INCONCLUSIVE' | 'NOT ENOUGH PEOPLE' | 'SPLIT BROKEN' | 'NO DATA'

export interface Inference {
  lift: number | null
  ciLow: number | null
  ciHigh: number | null
  chance: number | null
}

export interface Evidence {
  people: { phraseBank: number; aiReplies: number }
  srmPValue: number | null
  /** answer_seconds: lower is better, so chance is the chance AI replies are faster. */
  speed: Inference | null
  /** meant_it: higher is better. */
  meant: Inference | null
  /** spelled_instead: lower is better. */
  spelled: Inference | null
}

/** "Said what he meant" is credibly worse when the whole interval of the change is below zero. */
export function meantCrediblyWorse(meant: Inference | null): boolean {
  return meant?.ciHigh != null && meant.ciHigh < 0
}

/** "Gave up and spelled" is credibly higher when the whole interval of the change is above zero. */
export function spelledCrediblyHigher(spelled: Inference | null): boolean {
  return spelled?.ciLow != null && spelled.ciLow > 0
}

export function decide(e: Evidence): Verdict {
  if (e.people.phraseBank + e.people.aiReplies === 0) return 'NO DATA'
  if (Math.min(e.people.phraseBank, e.people.aiReplies) < RULE.minPerArm) return 'NOT ENOUGH PEOPLE'
  if (e.srmPValue !== null && e.srmPValue < RULE.srmAlarm) return 'SPLIT BROKEN'
  const chance = e.speed?.chance ?? null
  if (chance === null) return 'INCONCLUSIVE'
  // A guardrail Flagsmith has not measured yet is not a pass: never ship on a missing guardrail.
  const guardrailsKnown = e.meant?.ciHigh != null && e.spelled?.ciLow != null
  if (chance >= RULE.chanceToShip && guardrailsKnown && !meantCrediblyWorse(e.meant) && !spelledCrediblyHigher(e.spelled)) return 'SHIP AI REPLIES'
  if (chance <= 1 - RULE.chanceToShip) return 'KEEP PHRASE BANK'
  return 'INCONCLUSIVE'
}

/** Reads Flagsmith's inference object for the AI arm into the shape above. */
export function readInference(raw: unknown, variantKey = 'ai_replies'): Inference | null {
  if (raw === null || typeof raw !== 'object') return null
  const arm = (raw as Record<string, unknown>)[variantKey]
  if (arm === null || typeof arm !== 'object') return null
  const a = arm as Record<string, unknown>
  const n = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  return { lift: n(a.lift), ciLow: n(a.ci_low), ciHigh: n(a.ci_high), chance: n(a.chance_to_win) }
}
