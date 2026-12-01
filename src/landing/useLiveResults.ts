/**
 * useLiveResults.ts
 * Polls /api/results and turns Flagsmith's payload into per arm numbers.
 * Never invents a number: with no data it says so.
 */

import { useEffect, useState } from 'react'
import { armMean, findProbability } from '@/experiment/scoring.ts'
import { EVENTS, type Arm } from '@/experiment/flagsmith.ts'

const POLL_MS = 60_000

interface ApiMetric {
  id: number
  name: string
  event: string | null
  variants: Record<string, { n: number; sum: number }>
  inference: unknown
}

type ApiBody =
  | { configured: false; reason: string }
  | { configured: true; updatedAt: string; experiment: { name: string; status: string | null }; srmPValue: number | null; metrics: ApiMetric[] }

export interface ArmNumbers {
  people: number
  secondsPerAnswer: number | null
  meantRate: number | null
  spelledRate: number | null
}

export type LiveResults =
  | { state: 'loading' }
  | { state: 'off'; reason: string }
  | { state: 'error' }
  | {
      state: 'live'
      updatedAt: string
      status: string | null
      arms: Record<Arm, ArmNumbers>
      /** Flagsmith's chance that AI replies beat the bank on speed, when it has one. */
      speedProbability: number | null
      /** People still needed on the smaller board before Flagsmith calls it. */
      neededForVerdict: number
      /** Flagsmith's sample ratio test: a small p means the 50/50 split is broken. */
      srmPValue: number | null
    }

/** Flagsmith names the default value's arm "control"; our variation key is "ai_replies". */
function armOf(key: string): Arm | null {
  if (key === 'ai_replies') return 'ai_replies'
  if (key === 'control' || key === 'phrase_bank') return 'phrase_bank'
  return null
}

export const MIN_PER_ARM = 50

export function toLiveResults(body: ApiBody): LiveResults {
  if (!body.configured) return { state: 'off', reason: body.reason }
  const empty = (): ArmNumbers => ({ people: 0, secondsPerAnswer: null, meantRate: null, spelledRate: null })
  const arms: Record<Arm, ArmNumbers> = { phrase_bank: empty(), ai_replies: empty() }
  let speedProbability: number | null = null

  for (const metric of body.metrics) {
    for (const [key, stats] of Object.entries(metric.variants)) {
      const arm = armOf(key)
      if (!arm) continue
      const target = arms[arm]
      target.people = Math.max(target.people, stats.n)
      const mean = armMean(stats)
      if (metric.event === EVENTS.answerSeconds) target.secondsPerAnswer = mean
      if (metric.event === EVENTS.meantIt) target.meantRate = mean
      if (metric.event === EVENTS.spelled) target.spelledRate = mean
    }
    if (metric.event === EVENTS.answerSeconds) speedProbability = findProbability(metric.inference)
  }

  return {
    state: 'live',
    updatedAt: body.updatedAt,
    status: body.experiment.status,
    arms,
    speedProbability,
    neededForVerdict: Math.max(0, MIN_PER_ARM - Math.min(arms.phrase_bank.people, arms.ai_replies.people)),
    srmPValue: body.srmPValue,
  }
}

export function useLiveResults(): LiveResults {
  const [results, setResults] = useState<LiveResults>({ state: 'loading' })

  useEffect(() => {
    let cancelled = false
    const load = async (): Promise<void> => {
      try {
        const res = await fetch('/api/results')
        if (!res.ok) throw new Error(String(res.status))
        const body = (await res.json()) as ApiBody
        if (!cancelled) setResults(toLiveResults(body))
      } catch {
        if (!cancelled) setResults((prev) => (prev.state === 'live' ? prev : { state: 'error' }))
      }
    }
    void load()
    const timer = window.setInterval(() => void load(), POLL_MS)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [])

  return results
}
