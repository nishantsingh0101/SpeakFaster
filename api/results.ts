/**
 * api/results.ts
 * Vercel function: the live state of the Speak Faster experiment, read from
 * Flagsmith's Admin API. The admin key stays on the server; the browser only
 * ever sees the per arm counts and Flagsmith's own inference.
 *
 * Results are cached for a minute, and a recompute is requested from
 * Flagsmith at most every five minutes (its own refresh limit).
 */

const DEFAULT_API = 'https://api.flagsmith.com'
const CACHE_MS = 60_000
const REFRESH_EVERY_MS = 5 * 60_000
const TIMEOUT_MS = 8000

export interface ResultsEnv {
  FLAGSMITH_API_URL?: string
  FLAGSMITH_ENVIRONMENT_KEY?: string
  FLAGSMITH_EXPERIMENT_ID?: string
  /** Organisation API key (sent as "Api-Key"). */
  FLAGSMITH_ADMIN_API_KEY?: string
  /** Or a user token (sent as "Token"), e.g. for self-hosted. */
  FLAGSMITH_ADMIN_TOKEN?: string
}

export interface ArmCounts {
  n: number
  sum: number
}

export interface MetricOut {
  id: number
  name: string
  event: string | null
  aggregation: string | null
  direction: string | null
  variants: Record<string, ArmCounts>
  inference: unknown
}

export type ResultsBody =
  | { configured: false; reason: string }
  | {
      configured: true
      updatedAt: string
      experiment: { id: number; name: string; status: string | null }
      srmPValue: number | null
      metrics: MetricOut[]
    }

export interface ResultsResult {
  status: number
  body: ResultsBody | { error: string }
}

let cache: { at: number; result: ResultsResult } | null = null
let lastRefresh = 0

/** For tests. */
export function resetResultsCache(): void {
  cache = null
  lastRefresh = 0
}

function authHeader(env: ResultsEnv): string | null {
  if (env.FLAGSMITH_ADMIN_API_KEY) return `Api-Key ${env.FLAGSMITH_ADMIN_API_KEY}`
  if (env.FLAGSMITH_ADMIN_TOKEN) return `Token ${env.FLAGSMITH_ADMIN_TOKEN}`
  return null
}

async function call(fetchFn: typeof fetch, url: string, auth: string, method: 'GET' | 'POST' = 'GET'): Promise<unknown> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const res = await fetchFn(url, { method, headers: { Authorization: auth, Accept: 'application/json' }, signal: controller.signal })
    if (!res.ok) throw new Error(`${method} ${new URL(url).pathname} returned ${res.status}`)
    const text = await res.text()
    return text ? (JSON.parse(text) as unknown) : null
  } finally {
    clearTimeout(timer)
  }
}

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
}

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0
}

function str(v: unknown): string | null {
  return typeof v === 'string' ? v : null
}

function listOf(v: unknown): unknown[] {
  if (Array.isArray(v)) return v
  const r = asRecord(v)
  return Array.isArray(r.results) ? r.results : []
}

/** Shapes Flagsmith's results and metric definitions into what the page needs. */
export function shapeResults(experimentRaw: unknown, resultsRaw: unknown, metricsRaw: unknown, now: Date): ResultsBody {
  const experiment = asRecord(experimentRaw)
  const payload = asRecord(asRecord(asRecord(resultsRaw).results).payload)
  const defs = new Map<number, Record<string, unknown>>()
  for (const m of listOf(metricsRaw)) {
    const r = asRecord(m)
    if (typeof r.id === 'number') defs.set(r.id, r)
  }

  const metrics: MetricOut[] = listOf(payload.metrics).map((m) => {
    const r = asRecord(m)
    const id = num(r.metric_id)
    const def = defs.get(id) ?? {}
    const variants: Record<string, ArmCounts> = {}
    for (const [key, arm] of Object.entries(asRecord(r.variants))) {
      const a = asRecord(arm)
      variants[key] = { n: num(a.n), sum: num(a.sum) }
    }
    return {
      id,
      name: str(def.name) ?? `metric ${id}`,
      event: str(asRecord(def.definition).event),
      aggregation: str(def.aggregation),
      direction: str(def.direction),
      variants,
      inference: r.inference ?? null,
    }
  })

  return {
    configured: true,
    updatedAt: now.toISOString(),
    experiment: { id: num(experiment.id), name: str(experiment.name) ?? 'Speak Faster', status: str(experiment.status) },
    srmPValue: typeof payload.srm_p_value === 'number' ? payload.srm_p_value : null,
    metrics,
  }
}

export async function handleResults(env: ResultsEnv, fetchFn: typeof fetch = fetch, now: number = Date.now()): Promise<ResultsResult> {
  const auth = authHeader(env)
  const envKey = env.FLAGSMITH_ENVIRONMENT_KEY
  const experimentId = env.FLAGSMITH_EXPERIMENT_ID
  if (!auth || !envKey || !experimentId) {
    return { status: 200, body: { configured: false, reason: 'The live results feed is not configured on this server.' } }
  }
  if (cache && now - cache.at < CACHE_MS) return cache.result

  const base = `${(env.FLAGSMITH_API_URL || DEFAULT_API).replace(/\/+$/, '')}/api/v1/environments/${encodeURIComponent(envKey)}`
  const exp = `${base}/experiments/${encodeURIComponent(experimentId)}`
  try {
    if (now - lastRefresh > REFRESH_EVERY_MS) {
      lastRefresh = now
      // Flagsmith rate limits recomputes; the last computed results are still useful if this fails.
      await call(fetchFn, `${exp}/results/refresh/`, auth, 'POST').catch(() => null)
    }
    const [experiment, results, metrics] = await Promise.all([
      call(fetchFn, `${exp}/`, auth),
      call(fetchFn, `${exp}/results/`, auth),
      call(fetchFn, `${base}/experiment-metrics/`, auth),
    ])
    const result: ResultsResult = { status: 200, body: shapeResults(experiment, results, metrics, new Date(now)) }
    cache = { at: now, result }
    return result
  } catch (err) {
    console.error('[results]', err instanceof Error ? err.message : 'unknown error')
    // Serve the last good numbers rather than nothing, if we have them.
    if (cache) return cache.result
    return { status: 502, body: { error: 'Flagsmith did not answer. Try again in a minute.' } }
  }
}

export async function GET(): Promise<Response> {
  const result = await handleResults({
    FLAGSMITH_API_URL: process.env.FLAGSMITH_API_URL,
    FLAGSMITH_ENVIRONMENT_KEY: process.env.FLAGSMITH_ENVIRONMENT_KEY ?? process.env.VITE_FLAGSMITH_ENVIRONMENT_KEY,
    FLAGSMITH_EXPERIMENT_ID: process.env.FLAGSMITH_EXPERIMENT_ID,
    FLAGSMITH_ADMIN_API_KEY: process.env.FLAGSMITH_ADMIN_API_KEY,
    FLAGSMITH_ADMIN_TOKEN: process.env.FLAGSMITH_ADMIN_TOKEN,
  })
  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=30' },
  })
}
