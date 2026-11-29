/**
 * ranking.ts
 * Offline reply suggestions. Always returns exactly four replies, so the
 * board is never empty, with or without a network (brief: works offline).
 *
 * It reads what the partner said: a yes/no question always gets at least one
 * yes and one no; "how are you" pulls feelings; topics (water, pain, window,
 * TV...) pull matching phrases. Phrases the speaker uses often rise a little.
 */

import type { Language } from '@/settings/store.ts'
import { PHRASES, phraseText, type Phrase, type PhraseKind } from './phrases.ts'

export type QuestionKind = 'yesNo' | 'howFeel' | 'greeting' | 'farewell' | 'thanks' | 'open' | 'none'

export interface Suggestion {
  id: string
  text: string
  source: 'bank' | 'personal' | 'ai'
}

export interface RankContext {
  heard: string
  language: Language
  /** How many times each suggestion id has been spoken. */
  usage: Record<string, number>
  /** The speaker's own usual phrases, in whatever language they were typed. */
  personal: string[]
}

export const SUGGESTION_COUNT = 4

const YES_NO_STARTERS = new Set([
  'do', 'does', 'did', 'are', 'is', 'was', 'were', 'can', 'could', 'would', 'will', 'shall',
  'should', 'have', 'has', 'had', 'may', 'want', 'need', 'shall', 'any', 'anything', 'ready',
])

const DEFAULT_IDS = ['yes', 'no', 'water', 'thank-you']

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}']+/u)
    .filter((t) => t.length > 0)
}

export function classify(text: string): QuestionKind {
  const t = text.toLowerCase().trim()
  if (!t) return 'none'
  const tokens = tokenize(t)
  const first = tokens[0] ?? ''

  if (/\bhow (are|r) (you|u)\b|how do you feel|how('| i)?s it going|how are things|कैसे हो|कैसा लग|तबीयत|क्या हाल/.test(t)) return 'howFeel'
  if (/\b(bye|goodbye|good night|see you|i'?m leaving|i'?m going|have to go)\b|अलविदा|जा रहा|जा रही|चलता हूँ|चलती हूँ/.test(t)) return 'farewell'
  if (/\b(thank|thanks)\b|धन्यवाद|शुक्रिया/.test(t)) return 'thanks'
  if (/^(hi|hello|hey|good morning|good afternoon|good evening)\b|^नमस्ते|^नमस्कार/.test(t)) return 'greeting'
  if (YES_NO_STARTERS.has(first) || first === 'क्या' || /\b(right|okay|ok)\?$/.test(t)) return 'yesNo'
  return 'open'
}

function tagHits(phraseTags: string[], tokens: string[]): number {
  let hits = 0
  for (const tag of phraseTags) {
    if (tokens.some((tok) => tok === tag || (tag.length >= 3 && tok.length >= 3 && (tok.startsWith(tag) || tag.startsWith(tok))))) {
      hits += 1
    }
  }
  return hits
}

const KIND_BONUS: Record<QuestionKind, Partial<Record<PhraseKind, number>>> = {
  yesNo: { yes: 2, no: 2, maybe: 1.5 },
  howFeel: { feeling: 4 },
  greeting: { social: 2, feeling: 1 },
  farewell: { social: 2 },
  thanks: { social: 1 },
  open: { maybe: 0.5, request: 0.5 },
  none: {},
}

const SPECIAL_IDS: Partial<Record<QuestionKind, string[]>> = {
  greeting: ['hello', 'good-morning'],
  farewell: ['bye', 'stay', 'thank-you'],
  thanks: ['thank-you'],
}

interface Scored {
  id: string
  text: string
  kind: PhraseKind | 'personal'
  score: number
  source: Suggestion['source']
}

function scorePhrase(p: Phrase, kind: QuestionKind, tokens: string[], ctx: RankContext): Scored {
  let score = tagHits(p.tags, tokens) * 4
  score += KIND_BONUS[kind][p.kind] ?? 0
  if (SPECIAL_IDS[kind]?.includes(p.id)) score += 3
  score += Math.min(2, Math.log1p(ctx.usage[p.id] ?? 0))
  return { id: p.id, text: phraseText(p, ctx.language), kind: p.kind, score, source: 'bank' }
}

function scorePersonal(text: string, index: number, tokens: string[], ctx: RankContext): Scored {
  const words = tokenize(text).filter((w) => w.length >= 3)
  const id = `personal-${index}`
  const score = tagHits(words, tokens) * 3 + 0.5 + Math.min(2, Math.log1p(ctx.usage[id] ?? 0))
  return { id, text, kind: 'personal', score, source: 'personal' }
}

/** Four distinct replies for what the partner just said. */
export function rankOffline(ctx: RankContext): Suggestion[] {
  const kind = classify(ctx.heard)
  const tokens = tokenize(ctx.heard)

  if (kind === 'none') {
    return DEFAULT_IDS.map((id) => PHRASES.find((p) => p.id === id))
      .filter((p): p is Phrase => p !== undefined)
      .map((p) => ({ id: p.id, text: phraseText(p, ctx.language), source: 'bank' as const }))
  }

  const scored = [
    ...PHRASES.map((p) => scorePhrase(p, kind, tokens, ctx)),
    ...ctx.personal.map((text, i) => scorePersonal(text, i, tokens, ctx)),
  ].sort((a, b) => b.score - a.score)

  const picked: Scored[] = []
  const take = (s: Scored | undefined): void => {
    if (!s || picked.length >= SUGGESTION_COUNT) return
    if (picked.some((p) => p.id === s.id || p.text === s.text)) return
    picked.push(s)
  }

  // A yes/no question always offers both answers, the best matching of each.
  if (kind === 'yesNo') {
    take(scored.find((s) => s.kind === 'yes'))
    take(scored.find((s) => s.kind === 'no'))
  }
  for (const s of scored) take(s)

  return picked.map(({ id, text, source }) => ({ id, text, source }))
}
