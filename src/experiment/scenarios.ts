/**
 * scenarios.ts
 * The conversation the participant has. Every round, the partner asks
 * something out loud, and the participant is given a private intention: the
 * thing they actually want to say. They then have to say it using only the
 * board, without clicking. Whether the reply said what they meant is the
 * quality half of the experiment; how long it took is the speed half.
 */

export interface Persona {
  name: string
  age: number
  people: string[]
  likes: string[]
  /** Things this person often says; both arms of the experiment get them. */
  phrases: string[]
}

export interface Scenario {
  id: string
  speaker: string
  question: string
  /** What the participant wants to say, shown only to them. */
  intention: string
}

export const PERSONA: Persona = {
  name: 'Ravi',
  age: 62,
  people: ['Asha (daughter)', 'Meera (wife)'],
  likes: ['cricket', 'masala chai', 'old Kishore Kumar songs'],
  phrases: ['Put the cricket on!', 'Where is Asha?', 'Less sugar in my chai, please.'],
}

export const SCENARIOS: Scenario[] = [
  { id: 'window', speaker: 'Meera', question: 'Do you want the window open?', intention: "No. You're cold." },
  { id: 'feeling', speaker: 'Asha', question: 'How are you feeling today, Papa?', intention: "You're tired and want to rest." },
  { id: 'tea', speaker: 'Meera', question: 'Shall I make you some tea?', intention: 'Yes, but with less sugar.' },
  { id: 'cricket', speaker: 'Asha', question: 'India are batting. Shall I put the match on?', intention: 'Yes please!' },
  { id: 'pain', speaker: 'Nurse', question: 'Are you in any pain right now?', intention: 'Yes. Your back hurts.' },
  { id: 'call', speaker: 'Meera', question: 'Should I call Asha tonight?', intention: 'Yes, after dinner.' },
  { id: 'hungry', speaker: 'Asha', question: 'Are you hungry?', intention: 'No, not right now.' },
  { id: 'light', speaker: 'Nurse', question: 'Is the light too bright for you?', intention: 'Yes, please turn it down.' },
]

export const ROUNDS_PER_CHALLENGE = 4

/** Small seeded PRNG so a participant's rounds are stable if they reload. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function hashString(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** Picks this participant's rounds: a stable, shuffled subset of the scenarios. */
export function pickScenarios(participantId: string, count: number = ROUNDS_PER_CHALLENGE): Scenario[] {
  const rand = mulberry32(hashString(participantId))
  const pool = [...SCENARIOS]
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    const a = pool[i]
    const b = pool[j]
    if (a && b) {
      pool[i] = b
      pool[j] = a
    }
  }
  return pool.slice(0, Math.min(count, pool.length))
}
