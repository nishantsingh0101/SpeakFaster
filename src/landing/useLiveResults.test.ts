import { describe, expect, it } from 'vitest'
import { toLiveResults, MIN_PER_ARM } from './useLiveResults.ts'

const metric = (event: string, control: { n: number; sum: number }, ai: { n: number; sum: number }, inference: unknown = null) => ({
  id: 1, name: event, event, variants: { control, ai_replies: ai }, inference,
})

describe('toLiveResults', () => {
  it('says the feed is off when the server has no Flagsmith keys', () => {
    expect(toLiveResults({ configured: false, reason: 'not configured' })).toEqual({ state: 'off', reason: 'not configured' })
  })

  it('maps Flagsmith arms to boards, with means, people still needed and the split check', () => {
    const r = toLiveResults({
      configured: true, updatedAt: '2026-12-01T00:00:00Z', experiment: { name: 'x', status: 'running' }, srmPValue: 0.42,
      metrics: [
        metric('answer_seconds', { n: 20, sum: 280 }, { n: 30, sum: 330 }),
        metric('meant_it', { n: 20, sum: 18 }, { n: 30, sum: 27 }),
      ],
    })
    if (r.state !== 'live') throw new Error('expected live results')
    expect(r.arms.phrase_bank).toMatchObject({ people: 20, secondsPerAnswer: 14, meantRate: 0.9 })
    expect(r.arms.ai_replies).toMatchObject({ people: 30, secondsPerAnswer: 11, meantRate: 0.9 })
    expect(r.neededForVerdict).toBe(MIN_PER_ARM - 20)
    expect(r.srmPValue).toBe(0.42)
  })

  it('never invents a split check Flagsmith has not computed', () => {
    const r = toLiveResults({ configured: true, updatedAt: '2026-12-01T00:00:00Z', experiment: { name: 'x', status: 'running' }, srmPValue: null, metrics: [] })
    if (r.state !== 'live') throw new Error('expected live results')
    expect(r.srmPValue).toBeNull()
    expect(r.neededForVerdict).toBe(MIN_PER_ARM)
  })
})
