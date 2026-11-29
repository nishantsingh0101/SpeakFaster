import { beforeEach, describe, expect, it, vi } from 'vitest'
import { handleResults, resetResultsCache, shapeResults } from './results.ts'

const env = {
  FLAGSMITH_ENVIRONMENT_KEY: 'env_abc',
  FLAGSMITH_EXPERIMENT_ID: '7',
  FLAGSMITH_ADMIN_API_KEY: 'secret',
}

const experiment = { id: 7, name: 'Speak Faster', status: 'running' }
const results = {
  results: {
    payload: {
      srm_p_value: 0.4,
      metrics: [
        {
          metric_id: 11,
          variants: { phrase_bank: { n: 60, sum: 540, sum_squares: 1 }, ai_replies: { n: 58, sum: 406, sum_squares: 1 } },
          inference: { ai_replies: { probability_to_beat_control: 0.96 } },
        },
      ],
    },
  },
}
const metrics = { results: [{ id: 11, name: 'Seconds per answer', aggregation: 'mean', direction: 'lower_is_better', definition: { event: 'answer_seconds' } }] }

function fakeFetch(): ReturnType<typeof vi.fn> {
  return vi.fn((url: string) => {
    const body = url.endsWith('/refresh/') ? null : url.endsWith('/results/') ? results : url.includes('experiment-metrics') ? metrics : experiment
    return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(body === null ? '' : JSON.stringify(body)) })
  })
}

describe('handleResults', () => {
  beforeEach(() => resetResultsCache())

  it('reports not configured without leaking anything', async () => {
    const r = await handleResults({})
    expect(r.body).toEqual({ configured: false, reason: expect.any(String) })
  })

  it('returns per arm counts with metric names', async () => {
    const r = await handleResults(env, fakeFetch() as unknown as typeof fetch, 1_000_000)
    if (!('configured' in r.body) || !r.body.configured) throw new Error('expected configured')
    const m = r.body.metrics[0]
    expect(m?.name).toBe('Seconds per answer')
    expect(m?.event).toBe('answer_seconds')
    expect(m?.variants.ai_replies).toEqual({ n: 58, sum: 406 })
    expect(r.body.srmPValue).toBe(0.4)
  })

  it('sends the admin key as a header, never in the URL', async () => {
    const f = fakeFetch()
    await handleResults(env, f as unknown as typeof fetch, 1_000_000)
    for (const [url, init] of f.mock.calls as [string, RequestInit][]) {
      expect(url).not.toContain('secret')
      expect((init.headers as Record<string, string>).Authorization).toBe('Api-Key secret')
    }
  })

  it('caches for a minute', async () => {
    const f = fakeFetch()
    await handleResults(env, f as unknown as typeof fetch, 1_000_000)
    const calls = f.mock.calls.length
    await handleResults(env, f as unknown as typeof fetch, 1_030_000)
    expect(f.mock.calls.length).toBe(calls)
  })

  it('serves the last good numbers when Flagsmith fails', async () => {
    await handleResults(env, fakeFetch() as unknown as typeof fetch, 1_000_000)
    const failing = vi.fn().mockRejectedValue(new Error('down')) as unknown as typeof fetch
    const r = await handleResults(env, failing, 2_000_000)
    expect(r.status).toBe(200)
  })

  it('returns 502 when Flagsmith fails and nothing is cached', async () => {
    const failing = vi.fn().mockRejectedValue(new Error('down')) as unknown as typeof fetch
    expect((await handleResults(env, failing, 1_000_000)).status).toBe(502)
  })
})

describe('shapeResults', () => {
  it('tolerates missing pieces', () => {
    const body = shapeResults(null, null, null, new Date(0))
    if (!body.configured) throw new Error('expected configured')
    expect(body.metrics).toEqual([])
  })
})
