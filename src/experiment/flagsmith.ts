/**
 * flagsmith.ts
 * Everything this project asks of Flagsmith, in one place.
 *
 * - The multivariate flag `reply_mode` decides which board a participant gets:
 *   `phrase_bank` (control: offline, private, instant) or `ai_replies`
 *   (variant: four replies written for the exact question).
 * - getExperimentFlag() records the exposure; trackEvent() records the
 *   metrics. Identity is a stable per browser id, so exposures and events
 *   always belong to the same person.
 *
 * If Flagsmith is not configured or unreachable, the participant still gets
 * a board (assigned locally, clearly marked as practice) and nothing is
 * counted, so a missing key can never fake data.
 */

import flagsmith from '@flagsmith/flagsmith'
import { hashString } from './scenarios.ts'

export const FLAG = 'reply_mode'
export type Arm = 'phrase_bank' | 'ai_replies'
export const ARMS: Arm[] = ['phrase_bank', 'ai_replies']

/** Event names: must match the Flagsmith metrics exactly (they are case sensitive). */
export const EVENTS = {
  answerSeconds: 'answer_seconds',
  meantIt: 'meant_it',
  spelled: 'spelled_instead',
  completed: 'challenge_completed',
  /** 1 if the participant pointed with their head (webcam), 0 with a mouse. Lets head users be analysed apart. */
  headPointer: 'head_pointer',
} as const

export interface Assignment {
  arm: Arm
  /** 'flagsmith' when the arm came from the experiment and events are recorded. */
  source: 'flagsmith' | 'practice'
  inExperiment: boolean
}

const PARTICIPANT_KEY = 'speakfaster:participant:v1'
const INIT_TIMEOUT_MS = 5000

const ENV_KEY = import.meta.env.VITE_FLAGSMITH_ENVIRONMENT_KEY as string | undefined
/**
 * A relative URL (like /flagsmith/api/v1/) means "Flagsmith is served by the
 * same site", which is how one public link can carry both the app and a
 * self-hosted Flagsmith. The SDK needs an absolute URL, so resolve it here.
 */
function absolute(url: string | undefined): string | undefined {
  if (!url) return undefined
  return url.startsWith('/') ? `${window.location.origin}${url}` : url
}

const API_URL = absolute(import.meta.env.VITE_FLAGSMITH_API_URL as string | undefined)
const EVENTS_URL = absolute(import.meta.env.VITE_FLAGSMITH_EVENTS_URL as string | undefined)

let ready = false
let initPromise: Promise<boolean> | null = null

function newId(): string {
  const bytes = new Uint8Array(8)
  crypto.getRandomValues(bytes)
  return `p_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`
}

/** One stable id per browser, so a person is counted once and keeps their board. */
export function participantId(): string {
  try {
    const existing = window.localStorage.getItem(PARTICIPANT_KEY)
    if (existing) return existing
    const id = newId()
    window.localStorage.setItem(PARTICIPANT_KEY, id)
    return id
  } catch {
    return newId()
  }
}

export function isArm(value: unknown): value is Arm {
  return value === 'phrase_bank' || value === 'ai_replies'
}

/** Practice assignment when Flagsmith is unavailable: stable, 50/50, never recorded. */
export function practiceArm(id: string): Arm {
  return hashString(id) % 2 === 0 ? 'phrase_bank' : 'ai_replies'
}

export function flagsmithConfigured(): boolean {
  return Boolean(ENV_KEY)
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('timeout')), ms)
    promise.then(
      (v) => {
        window.clearTimeout(timer)
        resolve(v)
      },
      (e: unknown) => {
        window.clearTimeout(timer)
        reject(e instanceof Error ? e : new Error(String(e)))
      },
    )
  })
}

/**
 * Connects to Flagsmith and loads this identity's flags, without recording an
 * exposure. Called early (on the briefing screen) so starting feels instant.
 */
export function prepareFlagsmith(id: string): Promise<boolean> {
  if (!ENV_KEY) return Promise.resolve(false)
  initPromise ??= withTimeout(
    flagsmith.init({
      environmentID: ENV_KEY,
      ...(API_URL ? { api: API_URL } : {}),
      identity: id,
      cacheFlags: false,
      enableEvents: true,
      ...(EVENTS_URL ? { eventProcessorConfig: { eventsApiUrl: EVENTS_URL } } : {}),
    }),
    INIT_TIMEOUT_MS,
  ).then(
    () => {
      ready = true
      return true
    },
    (err: unknown) => {
      console.warn('[speak-faster] Flagsmith unavailable, practice mode:', err)
      initPromise = null
      return false
    },
  )
  return initPromise
}

/**
 * Reads the experiment flag, which records the exposure. Called only when the
 * participant actually begins, so people who leave on the briefing screen are
 * never counted as exposed.
 */
export async function assignArm(id: string): Promise<Assignment> {
  if (!ENV_KEY) return { arm: practiceArm(id), source: 'practice', inExperiment: false }
  try {
    const ok = await prepareFlagsmith(id)
    if (!ok) return { arm: practiceArm(id), source: 'practice', inExperiment: false }
    const flag = flagsmith.getExperimentFlag(FLAG)
    const value = flag?.value
    const arm = isArm(value) ? value : 'phrase_bank'
    return { arm, source: 'flagsmith', inExperiment: Boolean(flag?.experiment?.inExperiment) }
  } catch (err) {
    console.warn('[speak-faster] Flagsmith unavailable, practice mode:', err)
    return { arm: practiceArm(id), source: 'practice', inExperiment: false }
  }
}

/** Records an event for the current participant. A no-op in practice mode. */
export function track(event: string, value?: number): void {
  if (!ready) return
  try {
    flagsmith.trackEvent(event, value === undefined ? undefined : { value })
  } catch (err) {
    console.warn('[speak-faster] could not record event', event, err)
  }
}

/** Sends buffered events now (events are otherwise batched every few seconds). */
export async function flush(): Promise<void> {
  if (!ready) return
  try {
    await flagsmith.flushEvents()
  } catch {
    // Events stay buffered and the SDK retries on its own timer.
  }
}
