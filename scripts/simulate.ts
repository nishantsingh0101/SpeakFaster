/**
 * simulate.ts
 * A simulation of the Speak Faster experiment, grounded in the real system.
 *
 *   npx vite-node scripts/simulate.ts -- --gather     # real replies, real AI waits, judged matches
 *   npx vite-node scripts/simulate.ts -- --run 240    # simulated people through the real Flagsmith SDK
 *
 * Phase 1 (--gather) records the inputs in scripts/sim-inputs.json:
 *   - the real phrase bank replies for every scenario,
 *   - three real AI reply sets per scenario, with the real wait for each,
 *   - for every reply set, which reply (if any) says what Ravi meant, decided
 *     by a language model judge that never sees which board it is judging.
 *
 * Phase 2 (--run N) simulates N people. Each person gets their own reading,
 * pointing and spelling speed (ranges in SPEEDS), and their board comes from
 * the real reply_mode flag through the real Flagsmith SDK. So the outcome
 * comes from how good the real replies are, not from numbers picked to
 * produce a winner.
 *
 * Simulated identities start with "sim_" and are only ever sent to a separate
 * environment (by default the self-hosted Flagsmith), never to Flagsmith Cloud.
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { createFlagsmithInstance } from '@flagsmith/flagsmith/isomorphic'
import { SCENARIOS, PERSONA, type Scenario } from '@/experiment/scenarios.ts'
import { bankReplies } from '@/experiment/replies.ts'
import { handleSuggest, keysFrom } from '../api/suggest.ts'
import { answer, mulberry32, shuffled, SPEEDS, type Person, type ReplySet } from './simModel.ts'

const INPUTS = 'scripts/sim-inputs.json'
const RESULTS = 'scripts/sim-results.json'
const AI_SAMPLES = 3
const ROUNDS = 4

// Must match the Flagsmith metrics (src/experiment/flagsmith.ts EVENTS).
const EV = { seconds: 'answer_seconds', meant: 'meant_it', spelled: 'spelled_instead', done: 'challenge_completed' }

interface Inputs {
  model: string
  scenarios: ScenarioInputs[]
}
interface ScenarioInputs {
  id: string
  bank: ReplySet
  ai: ReplySet[]
}
function readDotenv(path: string): Record<string, string> {
  if (!existsSync(path)) return {}
  const pairs = [...readFileSync(path, 'utf8').matchAll(/^([A-Z0-9_]+)=(.*)$/gm)]
  return Object.fromEntries(pairs.map((m) => [m[1] ?? '', (m[2] ?? '').trim()]))
}

const ENV = readDotenv('.env')
/**
 * The same provider and model the live site uses: Groq when a Groq key is
 * set, otherwise Gemini. The judge uses the same provider.
 */
const USE_GROQ = Boolean(ENV.GROQ_API_KEY)
const MODEL = process.env.SIM_MODEL || (USE_GROQ ? ENV.GROQ_MODEL || 'qwen/qwen3.8-27b' : 'gemini-2.5-flash-lite')
const GEMINI = USE_GROQ
  ? { GROQ_API_KEY: ENV.GROQ_API_KEY, GROQ_MODEL: MODEL }
  : { GEMINI_API_KEYS: ENV.GEMINI_API_KEYS, GEMINI_API_KEY: ENV.GEMINI_API_KEY, GEMINI_MODEL: MODEL }
/** Keys that are rejected or out of daily quota; not worth retrying today. */
const deadKeys = new Set<string>()

// ---------------------------------------------------------------------------
// Phase 1: gather real inputs
// ---------------------------------------------------------------------------

/** Free tiers allow 10 (Gemini) to 30 (Groq) calls a minute; space the calls out. */
const pause = (ms = USE_GROQ ? 2500 : 6500): Promise<void> => new Promise((r) => setTimeout(r, ms))

async function judge(s: Scenario, replies: string[]): Promise<number> {
  const prompt = [
    `Someone who cannot speak is asked: "${s.question}"`,
    `What they want to say: "${s.intention}"`,
    'They can only choose one of these replies:',
    ...replies.map((r, i) => `${i + 1}. ${r}`),
    'Which reply says what they want closely enough that they would accept it as their answer?',
    'Be strict: a reply that drops an important part (like "less sugar" or "after dinner") does not count.',
    'Answer with JSON: {"match": <number 1-4, or 0 if none fits>}',
  ].join('\n')
  for (let attempt = 0; attempt < 8; attempt++) {
    const keys = (USE_GROQ ? [ENV.GROQ_API_KEY ?? ''] : keysFrom(GEMINI)).filter((k) => k && !deadKeys.has(k))
    const key = keys[attempt % Math.max(keys.length, 1)]
    if (!key) break
    await pause()
    const res = await fetch(...judgeRequest(key, prompt))
    if (!res.ok) {
      const body = await res.text()
      if (res.status === 401 || res.status === 403 || res.status === 404 || /PerDay/.test(body)) deadKeys.add(key)
      else await pause(20_000)
      continue
    }
    const m = Number((JSON.parse(await judgeText(res)) as { match?: unknown }).match)
    return Number.isInteger(m) && m >= 0 && m <= replies.length ? m : 0
  }
  throw new Error('no key could judge')
}

function judgeRequest(key: string, prompt: string): [string, RequestInit] {
  if (USE_GROQ) {
    return [
      'https://api.groq.com/openai/v1/chat/completions',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({ model: MODEL, temperature: 0, response_format: { type: 'json_object' }, messages: [{ role: 'user', content: prompt }] }),
      },
    ]
  }
  return [
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json', thinkingConfig: { thinkingBudget: 0 } },
      }),
    },
  ]
}

async function judgeText(res: Response): Promise<string> {
  if (USE_GROQ) {
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] }
    return data.choices?.[0]?.message?.content ?? '{}'
  }
  const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] }
  return data.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}'
}

async function sampleAi(s: Scenario): Promise<ReplySet | null> {
  for (let attempt = 0; attempt < 4; attempt++) {
    await pause()
    const t0 = performance.now()
    const r = await handleSuggest(
      { heard: s.question, history: [], language: 'en', speaker: { name: PERSONA.name, people: PERSONA.people, likes: PERSONA.likes, phrases: PERSONA.phrases } },
      GEMINI,
    )
    // The wait a participant would see: one successful call (failover included).
    const waitSeconds = Number(((performance.now() - t0) / 1000).toFixed(2))
    if ('replies' in r.body) return { replies: r.body.replies, match: await judge(s, r.body.replies), waitSeconds }
    await pause(20_000)
  }
  return null
}

async function gather(): Promise<void> {
  // Resumes: questions already gathered with this model are kept.
  const saved = existsSync(INPUTS) ? (JSON.parse(readFileSync(INPUTS, 'utf8')) as Inputs) : null
  const out: ScenarioInputs[] = saved?.model === MODEL ? saved.scenarios : []
  for (const s of SCENARIOS) {
    if (out.some((x) => x.id === s.id)) continue
    const bank = bankReplies(s).map((r) => r.text)
    const bankSet: ReplySet = { replies: bank, match: await judge(s, bank), waitSeconds: 0 }
    const ai: ReplySet[] = []
    for (let i = 0; i < AI_SAMPLES; i++) {
      const set = await sampleAi(s)
      if (set) ai.push(set)
    }
    out.push({ id: s.id, bank: bankSet, ai })
    writeFileSync(INPUTS, JSON.stringify({ model: MODEL, scenarios: out } satisfies Inputs, null, 1))
    console.log(`${s.id}: bank match ${bankSet.match} | AI matches ${ai.map((a) => a.match).join(',')} | AI wait ${ai.map((a) => a.waitSeconds).join(', ')} s`)
  }
  console.log(`saved ${INPUTS}`)
}

// ---------------------------------------------------------------------------
// Phase 2: simulated people
// ---------------------------------------------------------------------------

/** aa: both arms get the identical phrase bank, so a fair measurement must find no winner. */
async function run(people: number, aa = false): Promise<void> {
  const inputs = (JSON.parse(readFileSync(INPUTS, 'utf8')) as Inputs).scenarios
  const local = readDotenv('../tools/env.local-backup')
  const envKey = process.env.SIM_ENVIRONMENT_KEY || local.VITE_FLAGSMITH_ENVIRONMENT_KEY
  const base = (process.env.SIM_FLAGSMITH_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '')
  if (!envKey) throw new Error('no environment key for the simulation environment')
  if (/flagsmith\.com/i.test(base)) throw new Error('refusing to send simulated people to Flagsmith Cloud')

  const totals: Record<string, { people: number; n: number; seconds: number; meant: number; spelled: number }> = {}
  for (let i = 0; i < people; i++) {
    const rand = mulberry32(i * 7919 + 17)
    const range = (r: readonly [number, number]): number => r[0] + rand() * (r[1] - r[0])
    const person: Person = { wps: range(SPEEDS.wps), point: range(SPEEDS.point), letter: range(SPEEDS.letter), settle: range(SPEEDS.settle) }

    const fs = createFlagsmithInstance()
    await fs.init({
      environmentID: envKey,
      api: `${base}/api/v1/`,
      // SIM_PREFIX gives a rerun its own identities (it must still start with sim_ or aa_).
      identity: `${process.env.SIM_PREFIX || (aa ? 'aa' : 'sim')}_${String(i).padStart(4, '0')}`,
      cacheFlags: false,
      enableEvents: true,
      eventProcessorConfig: { eventsApiUrl: `${base}/api/` },
    })
    const arm = String(fs.getExperimentFlag('reply_mode')?.value ?? 'phrase_bank')
    const t = (totals[arm] ??= { people: 0, n: 0, seconds: 0, meant: 0, spelled: 0 })
    t.people += 1
    for (const s of shuffled(inputs, rand).slice(0, ROUNDS)) {
      const scenario = SCENARIOS.find((x) => x.id === s.id)
      if (!scenario) continue
      const set = arm === 'ai_replies' && !aa ? (s.ai[Math.floor(rand() * s.ai.length)] ?? s.bank) : s.bank
      const r = answer(set, scenario.intention, rand, person)
      fs.trackEvent(EV.seconds, { value: Number(r.seconds.toFixed(2)) })
      fs.trackEvent(EV.meant, { value: r.meant })
      fs.trackEvent(EV.spelled, { value: r.spelled })
      t.n += 1
      t.seconds += r.seconds
      t.meant += r.meant
      t.spelled += r.spelled
    }
    fs.trackEvent(EV.done)
    await fs.flushEvents()
    if ((i + 1) % 40 === 0) console.log(`${i + 1} / ${people} simulated`)
  }
  const summary = Object.fromEntries(
    Object.entries(totals).map(([arm, t]) => [
      arm,
      { people: t.people, answers: t.n, secondsPerAnswer: +(t.seconds / t.n).toFixed(2), meantRate: +(t.meant / t.n).toFixed(3), spelledRate: +(t.spelled / t.n).toFixed(3) },
    ]),
  )
  writeFileSync(aa ? RESULTS.replace('.json', '-aa.json') : RESULTS, JSON.stringify({ people, aa, summary }, null, 1))
  console.log(JSON.stringify(summary, null, 1))
}

const args = process.argv.slice(2)
if (args.includes('--gather')) await gather()
const runAt = args.indexOf('--run')
if (runAt >= 0) await run(Number(args[runAt + 1] ?? 240), args.includes('--aa'))
process.exit(0)
