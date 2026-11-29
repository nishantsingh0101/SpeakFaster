import { describe, it, expect, vi } from 'vitest'
import { fetchAiReplies } from './modelClient.ts'
import type { SuggestRequest } from '../../shared/suggestSchema.ts'

const request: SuggestRequest = {
  heard: 'Do you want tea?',
  history: [],
  speaker: { name: 'Ravi', people: [], likes: [], phrases: [] },
  language: 'en',
}

function respond(body: unknown, ok = true): typeof fetch {
  return vi.fn().mockResolvedValue({ ok, json: () => Promise.resolve(body) }) as unknown as typeof fetch
}

describe('fetchAiReplies', () => {
  it('returns cleaned replies', async () => {
    const replies = await fetchAiReplies(request, respond({ replies: ['Yes please', 'yes please', 'No thanks', '  '] }))
    expect(replies).toEqual(['Yes please', 'No thanks'])
  })

  it('returns null on an error status, so offline suggestions stay', async () => {
    expect(await fetchAiReplies(request, respond({ error: 'x' }, false))).toBeNull()
  })

  it('returns null when the network fails', async () => {
    const failing = vi.fn().mockRejectedValue(new TypeError('offline')) as unknown as typeof fetch
    expect(await fetchAiReplies(request, failing)).toBeNull()
  })

  it('returns null on timeout', async () => {
    const hanging = vi.fn((_url: string, init?: RequestInit) =>
      new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))),
    ) as unknown as typeof fetch
    expect(await fetchAiReplies(request, hanging, 20)).toBeNull()
  })

  it('returns null for a malformed body', async () => {
    expect(await fetchAiReplies(request, respond({ replies: 'not a list' }))).toBeNull()
  })
})
