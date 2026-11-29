/**
 * suggestSchema.ts
 * The contract between the browser and api/suggest. Shared by both sides so
 * the request is validated the same way everywhere. No DOM, no Node APIs.
 *
 * Privacy: only text crosses this boundary. No images, no landmarks.
 */

export type SuggestLanguage = 'en' | 'hi'

export interface Turn {
  who: 'partner' | 'speaker'
  text: string
}

export interface SuggestRequest {
  heard: string
  history: Turn[]
  speaker: {
    name: string
    people: string[]
    likes: string[]
    phrases: string[]
  }
  language: SuggestLanguage
}

export interface SuggestResponse {
  replies: string[]
}

export const REPLY_COUNT = 4
export const MAX_REPLY_CHARS = 90
const MAX_HEARD_CHARS = 400
const MAX_TURNS = 8
const MAX_TURN_CHARS = 300
const MAX_LIST_ITEMS = 12
const MAX_ITEM_CHARS = 120

function str(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : ''
}

function strList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value
    .map((v) => str(v, MAX_ITEM_CHARS))
    .filter((v) => v.length > 0)
    .slice(0, MAX_LIST_ITEMS)
}

/** Returns a clean request, or an error message for a 400 response. */
export function parseSuggestRequest(raw: unknown): SuggestRequest | { error: string } {
  if (!raw || typeof raw !== 'object') return { error: 'Body must be a JSON object.' }
  const r = raw as Record<string, unknown>
  const heard = str(r.heard, MAX_HEARD_CHARS)
  const language: SuggestLanguage = r.language === 'hi' ? 'hi' : 'en'

  const history: Turn[] = Array.isArray(r.history)
    ? r.history
        .slice(-MAX_TURNS)
        .map((t): Turn | null => {
          if (!t || typeof t !== 'object') return null
          const turn = t as Record<string, unknown>
          const text = str(turn.text, MAX_TURN_CHARS)
          const who = turn.who === 'speaker' ? 'speaker' : 'partner'
          return text ? { who, text } : null
        })
        .filter((t): t is Turn => t !== null)
    : []

  if (!heard && history.length === 0) return { error: 'Nothing to reply to.' }

  const s = (r.speaker && typeof r.speaker === 'object' ? r.speaker : {}) as Record<string, unknown>
  return {
    heard,
    history,
    language,
    speaker: {
      name: str(s.name, 60),
      people: strList(s.people),
      likes: strList(s.likes),
      phrases: strList(s.phrases),
    },
  }
}

/** Keeps only short, distinct, non empty strings, at most REPLY_COUNT. */
export function cleanReplies(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of raw) {
    const text = str(item, MAX_REPLY_CHARS)
    const key = text.toLowerCase()
    if (!text || seen.has(key)) continue
    seen.add(key)
    out.push(text)
    if (out.length === REPLY_COUNT) break
  }
  return out
}
