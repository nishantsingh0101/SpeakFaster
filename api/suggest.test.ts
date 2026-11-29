import { beforeEach, describe, it, expect, vi } from 'vitest'
import { allowRequest, handleSuggest, keysFrom, resetKeyCooldowns } from './suggest.ts'
import { parseSuggestRequest } from '../shared/suggestSchema.ts'

const body = {
  heard: 'Would you like some tea?',
  history: [{ who: 'partner', text: 'Good morning' }],
  speaker: { name: 'Ravi', people: ['Asha (daughter)'], likes: ['chai'], phrases: [] },
  language: 'en',
}

function gemini(replies: unknown, ok = true): typeof fetch {
  return vi.fn().mockResolvedValue({
    ok,
    status: ok ? 200 : 500,
    json: () => Promise.resolve({ candidates: [{ content: { parts: [{ text: JSON.stringify(replies) }] } }] }),
  }) as unknown as typeof fetch
}

describe('handleSuggest', () => {
  it('returns four replies from the model', async () => {
    const result = await handleSuggest(body, { GEMINI_API_KEY: 'test' }, gemini(['Yes please', 'No thanks', 'Maybe later', 'With ginger']))
    expect(result.status).toBe(200)
    expect(result.body).toEqual({ replies: ['Yes please', 'No thanks', 'Maybe later', 'With ginger'] })
  })

  it('sends the key in a header, never in the URL', async () => {
    const fetchFn = gemini(['a', 'b', 'c', 'd'])
    await handleSuggest(body, { GEMINI_API_KEY: 'secret-key' }, fetchFn)
    const [url, init] = (fetchFn as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit]
    expect(url).not.toContain('secret-key')
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('secret-key')
  })

  it('returns 503 when no key is configured', async () => {
    expect((await handleSuggest(body, {})).status).toBe(503)
  })

  it('returns 400 for an empty request', async () => {
    expect((await handleSuggest({ heard: '' }, { GEMINI_API_KEY: 'k' })).status).toBe(400)
  })

  it('returns 502 when the model answers with junk', async () => {
    const junk = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ candidates: [{ content: { parts: [{ text: 'not json' }] } }] }),
    }) as unknown as typeof fetch
    expect((await handleSuggest(body, { GEMINI_API_KEY: 'k' }, junk)).status).toBe(502)
  })

  it('returns 502 when the upstream fails', async () => {
    expect((await handleSuggest(body, { GEMINI_API_KEY: 'k' }, gemini([], false))).status).toBe(502)
  })
})

describe('parseSuggestRequest', () => {
  it('caps long input and drops bad history entries', () => {
    const parsed = parseSuggestRequest({
      heard: 'x'.repeat(5000),
      history: [null, { who: 'speaker', text: 'ok' }, { text: '' }],
      language: 'fr',
    })
    if ('error' in parsed) throw new Error(parsed.error)
    expect(parsed.heard.length).toBe(400)
    expect(parsed.history).toEqual([{ who: 'speaker', text: 'ok' }])
    expect(parsed.language).toBe('en')
  })
})

describe('allowRequest', () => {
  it('limits each client to 30 requests a minute', () => {
    const ip = `test-${Math.random()}`
    for (let i = 0; i < 30; i++) expect(allowRequest(ip, 1000 + i)).toBe(true)
    expect(allowRequest(ip, 2000)).toBe(false)
    expect(allowRequest(ip, 70_000)).toBe(true)
  })
})

describe('multiple keys', () => {
  function byKey(statusFor: Record<string, number>): ReturnType<typeof vi.fn> {
    return vi.fn((_url: string, init: RequestInit) => {
      const key = (init.headers as Record<string, string>)['x-goog-api-key'] ?? ''
      const status = statusFor[key] ?? 200
      return Promise.resolve({
        ok: status === 200,
        status,
        json: () => Promise.resolve({ candidates: [{ content: { parts: [{ text: JSON.stringify(['a', 'b', 'c', 'd']) }] } }] }),
      })
    })
  }
  const usedKeys = (f: ReturnType<typeof vi.fn>): string[] =>
    (f.mock.calls as [string, RequestInit][]).map(([, init]) => (init.headers as Record<string, string>)['x-goog-api-key'] ?? '')

  beforeEach(() => resetKeyCooldowns())

  it('reads a comma separated list and the single key, without duplicates', () => {
    expect(keysFrom({ GEMINI_API_KEYS: ' k1, k2 ,,k1', GEMINI_API_KEY: 'k3' })).toEqual(['k1', 'k2', 'k3'])
  })

  it('uses the first key when it works', async () => {
    const f = byKey({})
    await handleSuggest(body, { GEMINI_API_KEYS: 'k1,k2' }, f as unknown as typeof fetch)
    expect(usedKeys(f)).toEqual(['k1'])
  })

  it('falls over to the next key on a rate limit and rests the limited one', async () => {
    const f = byKey({ k1: 429 })
    const r = await handleSuggest(body, { GEMINI_API_KEYS: 'k1,k2' }, f as unknown as typeof fetch)
    expect(r.status).toBe(200)
    expect(usedKeys(f)).toEqual(['k1', 'k2'])
    const g = byKey({})
    await handleSuggest(body, { GEMINI_API_KEYS: 'k1,k2' }, g as unknown as typeof fetch)
    expect(usedKeys(g)).toEqual(['k2'])
  })

  it('skips a rejected key', async () => {
    const f = byKey({ k1: 403 })
    const r = await handleSuggest(body, { GEMINI_API_KEYS: 'k1,k2,k3' }, f as unknown as typeof fetch)
    expect(r.status).toBe(200)
    expect(usedKeys(f)).toEqual(['k1', 'k2'])
  })

  it('reports failure only when every key fails', async () => {
    const f = byKey({ k1: 500, k2: 429 })
    const r = await handleSuggest(body, { GEMINI_API_KEYS: 'k1,k2' }, f as unknown as typeof fetch)
    expect(r.status).toBe(502)
    expect(usedKeys(f)).toEqual(['k1', 'k2'])
  })
})

describe('Groq first, Gemini as backup', () => {
  beforeEach(() => resetKeyCooldowns())

  function groq(replies: unknown, status = 200): ReturnType<typeof vi.fn> {
    return vi.fn().mockResolvedValue({
      ok: status === 200,
      status,
      json: () => Promise.resolve({ choices: [{ message: { content: JSON.stringify({ replies }) } }] }),
    })
  }

  it('uses Groq when a Groq key is set, with the key as a bearer token', async () => {
    const fetchFn = groq(['Yes please', 'No thanks', 'Maybe later', 'With ginger'])
    const result = await handleSuggest(body, { GROQ_API_KEY: 'gsk-test', GEMINI_API_KEY: 'g' }, fetchFn as unknown as typeof fetch)
    expect(result.body).toEqual({ replies: ['Yes please', 'No thanks', 'Maybe later', 'With ginger'] })
    const [url, init] = fetchFn.mock.calls[0] as [string, RequestInit]
    expect(url).toContain('api.groq.com')
    expect(url).not.toContain('gsk-test')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer gsk-test')
  })

  it('falls back to Gemini when Groq is rate limited', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 429, json: () => Promise.resolve({}) })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ candidates: [{ content: { parts: [{ text: JSON.stringify(['a', 'b', 'c', 'd']) }] } }] }),
      })
    const result = await handleSuggest(body, { GROQ_API_KEY: 'gsk', GEMINI_API_KEY: 'g' }, fetchFn as unknown as typeof fetch)
    expect(result.body).toEqual({ replies: ['a', 'b', 'c', 'd'] })
    expect(String(fetchFn.mock.calls[1]?.[0])).toContain('generativelanguage')
  })

  it('accepts a bare JSON array from Groq too', async () => {
    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ choices: [{ message: { content: '["a","b","c","d"]' } }] }),
    })
    const result = await handleSuggest(body, { GROQ_API_KEY: 'gsk' }, fetchFn as unknown as typeof fetch)
    expect(result.body).toEqual({ replies: ['a', 'b', 'c', 'd'] })
  })
})
