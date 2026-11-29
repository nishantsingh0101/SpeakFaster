import { describe, it, expect, vi } from 'vitest'
import { allowRequest, handleSuggest } from './suggest.ts'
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
