/**
 * verdict.ts
 * The decision step, through the Flagsmith CLI. Reads the live experiment's
 * results from Flagsmith, applies the rule in PREREGISTRATION.md, prints the
 * readout, and STOPS. Only when a person types "ship" does it complete the
 * experiment in Flagsmith, which rolls the winning board out through reply_mode.
 *
 *   npm run verdict              readout, then the human gate
 *   npm run verdict -- --report  readout only
 *
 * Reads from .env: FLAGSMITH_API_URL (default Flagsmith Cloud), FLAGSMITH_ADMIN_API_KEY,
 * FLAGSMITH_ENVIRONMENT_KEY (or VITE_FLAGSMITH_ENVIRONMENT_KEY) and FLAGSMITH_EXPERIMENT_ID.
 */

import { readFileSync, existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { shapeResults, type MetricOut } from '../api/results.ts'
import { decide, readInference, RULE, type Verdict } from '../src/experiment/decision.ts'
import { formatChance } from '../src/experiment/scoring.ts'

const fileEnv: Record<string, string> = existsSync('.env')
  ? Object.fromEntries([...readFileSync('.env', 'utf8').matchAll(/^([A-Z0-9_]+)=(.*)$/gm)].map((m) => [m[1], (m[2] ?? '').trim()]))
  : {}
const env = (k: string): string | undefined => process.env[k] || fileEnv[k] || undefined

const BASE = (env('FLAGSMITH_API_URL') ?? 'https://api.flagsmith.com').replace(/\/+$/, '').replace(/\/api\/v1$/, '')
const KEY = env('FLAGSMITH_ADMIN_API_KEY')
const ENV_KEY = env('FLAGSMITH_ENVIRONMENT_KEY') ?? env('VITE_FLAGSMITH_ENVIRONMENT_KEY')
const EXPERIMENT = env('FLAGSMITH_EXPERIMENT_ID')
const reportOnly = process.argv.includes('--report') || process.env.CI === 'true'

if (!KEY || !ENV_KEY || !EXPERIMENT) {
  console.error('Set FLAGSMITH_ADMIN_API_KEY, FLAGSMITH_ENVIRONMENT_KEY and FLAGSMITH_EXPERIMENT_ID in .env.')
  process.exit(1)
}

// The CLI ships as a native binary in a platform package; run it directly so its exit code is kept.
const BINARIES: Record<string, [string, string]> = {
  win32_x64: ['@flagsmith/cli_windows_amd64', 'flagsmith.exe'], win32_arm64: ['@flagsmith/cli_windows_arm64', 'flagsmith.exe'],
  linux_x64: ['@flagsmith/cli_linux_amd64', 'flagsmith'], linux_arm64: ['@flagsmith/cli_linux_arm64', 'flagsmith'],
  darwin_x64: ['@flagsmith/cli_darwin_amd64', 'flagsmith'], darwin_arm64: ['@flagsmith/cli_darwin_arm64', 'flagsmith'],
}
const require = createRequire(import.meta.url)
function cliPath(): string {
  const entry = BINARIES[`${process.platform}_${process.arch}`]
  if (!entry) throw new Error(`The Flagsmith CLI has no build for ${process.platform} ${process.arch}`)
  return join(dirname(require.resolve(`${entry[0]}/package.json`)), entry[1])
}
const keyEnvName = `FLAGSMITH_API_KEY_${new URL(BASE).host.replace(/-/g, '--').replace(/[.:]/g, '_')}`

/** One Admin API call through `flagsmith api`. */
function api(method: 'GET' | 'POST', path: string, body?: unknown): unknown {
  const args = ['--api-url', BASE, '--no-input', 'api', path, '-X', method, ...(body === undefined ? [] : ['--input', '-'])]
  const r = spawnSync(cliPath(), args, {
    input: body === undefined ? undefined : JSON.stringify(body), encoding: 'utf8', timeout: 30_000,
    env: { ...process.env, FLAGSMITH_API_KEY: KEY, [keyEnvName]: KEY },
  })
  if (r.error) throw r.error
  if (r.status !== 0) throw new Error(`flagsmith api ${path}: ${(r.stderr || r.stdout).trim().slice(0, 300)}`)
  return r.stdout.trim() ? (JSON.parse(r.stdout) as unknown) : null
}

const expPath = `api/v1/environments/${ENV_KEY}/experiments/${EXPERIMENT}`
const experiment = api('GET', `${expPath}/`) as { id: number; name: string; status: string; feature: number }
const shaped = shapeResults(experiment, api('GET', `${expPath}/results/`), api('GET', `api/v1/environments/${ENV_KEY}/experiment-metrics/`), new Date())
if (!shaped.configured) throw new Error('unexpected results shape')

const byEvent = (event: string): MetricOut | undefined => shaped.metrics.find((m) => m.event === event)
const people = (arm: string): number => Math.max(0, ...shaped.metrics.map((m) => m.variants[arm]?.n ?? 0))
const evidence = {
  people: { phraseBank: people('control'), aiReplies: people('ai_replies') },
  srmPValue: shaped.srmPValue,
  speed: readInference(byEvent('answer_seconds')?.inference),
  meant: readInference(byEvent('meant_it')?.inference),
  spelled: readInference(byEvent('spelled_instead')?.inference),
}
const verdict: Verdict = decide(evidence)

const mean = (m: MetricOut | undefined, arm: string): string => {
  const v = m?.variants[arm]
  return v && v.n > 0 ? (v.sum / v.n).toFixed(2) : '-'
}
const pct = (x: number | null | undefined): string => (x == null ? '-' : `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}%`)
console.log(`\n${experiment.name} (Flagsmith experiment #${experiment.id}, ${experiment.status})`)
console.log(`People: ${evidence.people.phraseBank} on the phrase bank, ${evidence.people.aiReplies} on AI replies. Split check p = ${shaped.srmPValue ?? 'not computed yet'}.\n`)
for (const [event, label] of [['answer_seconds', 'Seconds per answer'], ['meant_it', 'Said what he meant'], ['spelled_instead', 'Gave up and spelled']] as const) {
  const m = byEvent(event)
  const i = readInference(m?.inference)
  console.log(`  ${label.padEnd(22)} bank ${mean(m, 'control').padStart(6)}   AI ${mean(m, 'ai_replies').padStart(6)}   change ${pct(i?.lift).padStart(7)}   interval ${pct(i?.ciLow)} to ${pct(i?.ciHigh)}   chance AI is better ${i?.chance == null ? '-' : formatChance(i.chance)}`)
}
console.log(`\nRule (PREREGISTRATION.md): ${RULE.minPerArm} people per board, a sound split, and a ${RULE.chanceToShip * 100}% chance AI replies are faster with neither guardrail credibly worse.`)
console.log(`Verdict: ${verdict}\n`)

const decided = verdict === 'SHIP AI REPLIES' || verdict === 'KEEP PHRASE BANK'
if (reportOnly || !decided || String(experiment.status).toLowerCase() === 'completed') {
  console.log(decided ? 'Report only. Nothing was changed.' : 'The rule does not decide yet, so nothing changes. Nothing was shipped.')
  process.exit(0)
}

const rollout = verdict === 'SHIP AI REPLIES' ? 'ai_replies' : 'phrase_bank'
console.log(`Approving completes the experiment in Flagsmith and rolls "${rollout}" out to everyone through reply_mode.`)
const rl = createInterface({ input: process.stdin, output: process.stdout })
const answer = (await rl.question('Type "ship" to approve, anything else to stop: ')).trim().toLowerCase()
rl.close()
if (answer !== 'ship') {
  console.log('Stopped. Nothing was changed.')
  process.exit(0)
}
if (verdict === 'SHIP AI REPLIES') {
  const environment = api('GET', `api/v1/environments/${ENV_KEY}/`) as { project: number }
  const options = api('GET', `api/v1/projects/${environment.project}/features/${experiment.feature}/mv-options/`) as { results?: { id: number; key?: string; string_value?: string }[] } | { id: number; key?: string; string_value?: string }[]
  const list = Array.isArray(options) ? options : options.results ?? []
  const option = list.find((o) => o.key === 'ai_replies' || o.string_value === 'ai_replies')
  if (!option) throw new Error('No ai_replies variation on reply_mode')
  api('POST', `${expPath}/complete/`, { rollout_decision: 'variant', rollout_variant: option.id })
} else {
  api('POST', `${expPath}/complete/`, { rollout_decision: 'control' })
}
console.log(`Done: experiment #${experiment.id} completed, "${rollout}" rolled out through reply_mode. No redeploy needed.`)
