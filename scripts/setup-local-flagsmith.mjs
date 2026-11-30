// Sets up the Speak Faster experiment on a self-hosted Flagsmith, end to end,
// and writes the resulting keys into .env. Safe to run again: every step
// finds what already exists before creating anything.
//
//   node scripts/setup-local-flagsmith.mjs
//
// Settings (environment variables, all optional):
//   FLAGSMITH_URL       default http://127.0.0.1:8000
//   FLAGSMITH_EMAIL     admin login for that instance
//   FLAGSMITH_PASSWORD
//
// No secret is printed. Keys go straight into .env (git-ignored).

import { readFileSync, writeFileSync, existsSync } from 'node:fs'

// Cloud mode: `node scripts/setup-local-flagsmith.mjs --cloud` reads
// FLAGSMITH_CLOUD_ADMIN_API_KEY from .env and uses Flagsmith Cloud.
const CLOUD = process.argv.includes('--cloud')
const DOTENV = existsSync('.env') ? Object.fromEntries([...readFileSync('.env', 'utf8').matchAll(/^([A-Z0-9_]+)=(.*)$/gm)].map((m) => [m[1], m[2].trim()])) : {}
const API_KEY = CLOUD ? process.env.FLAGSMITH_CLOUD_ADMIN_API_KEY || DOTENV.FLAGSMITH_CLOUD_ADMIN_API_KEY : ''
const BASE = (process.env.FLAGSMITH_URL || (CLOUD ? 'https://api.flagsmith.com' : 'http://127.0.0.1:8000')).replace(/\/+$/, '')
// Your own admin login, from the environment or .env. There is no default.
const EMAIL = process.env.FLAGSMITH_EMAIL || DOTENV.FLAGSMITH_EMAIL
const PASSWORD = process.env.FLAGSMITH_PASSWORD || DOTENV.FLAGSMITH_PASSWORD

// On Cloud, use the organisation that already exists; locally, a dedicated one.
const ORG = process.env.FLAGSMITH_ORG || (CLOUD ? null : 'Speak Faster')
const PROJECT = 'Speak Faster'
const ENVIRONMENT = 'Production'
const FLAG = 'reply_mode'
const CONTROL = 'phrase_bank'
const VARIANT = 'ai_replies'

// event -> [label, aggregation, direction of good, expected direction in the experiment]
const METRICS = {
  answer_seconds: ['Seconds per answer', 'mean', 'down', 'not_increase'],
  meant_it: ['Said what they meant', 'mean', 'up', 'not_decrease'],
  spelled_instead: ['Gave up and spelled', 'mean', 'down', 'not_increase'],
  challenge_completed: ['Finished the challenge', 'occurrence', 'up', 'not_decrease'],
}

let token = ''

async function api(method, path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(API_KEY ? { Authorization: `Api-Key ${API_KEY}` } : token ? { Authorization: `Token ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${text.slice(0, 300)}`)
  return text ? JSON.parse(text) : null
}

async function all(path) {
  const first = await api('GET', path)
  if (Array.isArray(first)) return first
  const items = [...(first.results ?? [])]
  let next = first.next
  while (next) {
    const page = await api('GET', next.replace(BASE, ''))
    items.push(...(page.results ?? []))
    next = page.next
  }
  return items
}

const step = (msg) => console.log(`- ${msg}`)

async function main() {
  if (CLOUD) {
    if (!API_KEY) throw new Error('FLAGSMITH_CLOUD_ADMIN_API_KEY is missing from .env')
    step('using the organisation API key')
  } else {
    if (!EMAIL || !PASSWORD) throw new Error('set FLAGSMITH_EMAIL and FLAGSMITH_PASSWORD (your self-hosted admin login) in .env')
    token = (await api('POST', '/api/v1/auth/login/', { email: EMAIL, password: PASSWORD })).key
    step('logged in')
  }

  const orgs = await all('/api/v1/organisations/')
  const org = ORG ? orgs.find((o) => o.name === ORG) ?? (await api('POST', '/api/v1/organisations/', { name: ORG })) : orgs[0]
  if (!org) throw new Error('no organisation found for this key')
  step(`organisation "${org.name}" (#${org.id})`)

  const projects = await all(`/api/v1/projects/?organisation=${org.id}`)
  const project = projects.find((p) => p.name === PROJECT) ?? (await api('POST', '/api/v1/projects/', { name: PROJECT, organisation: org.id }))
  step(`project "${PROJECT}" (#${project.id})`)

  const envs = await all(`/api/v1/environments/?project=${project.id}`)
  const env = envs.find((e) => e.name === ENVIRONMENT) ?? (await api('POST', '/api/v1/environments/', { name: ENVIRONMENT, project: project.id }))
  const envKey = env.api_key
  step(`environment "${ENVIRONMENT}"`)

  // Self-hosted Flagsmith keeps SDK events in its own Postgres with this connection.
  const whPath = `/api/v1/environments/${envKey}/warehouse-connections/`
  const warehouse = { warehouse_type: 'postgres', config: { source: 'flagsmith_database' } }
  const connections = await all(whPath)
  // On Cloud the managed Flagsmith warehouse is enabled in the dashboard instead.
  if (CLOUD) {
    if (connections.length === 0) throw new Error('enable the Flagsmith warehouse in Production first (Environment Settings, Warehouse)')
  } else if (!connections.some((c) => c.config?.source === 'flagsmith_database')) {
    const created = await api('POST', whPath, { ...warehouse, name: 'Flagsmith database' })
    await api('POST', `${whPath}${created.id}/test-warehouse-connection/`).catch(() => null)
  }
  step('event warehouse connected')

  const features = await all(`/api/v1/projects/${project.id}/features/?search=${FLAG}`)
  let feature = features.find((f) => f.name === FLAG)
  if (!feature) {
    feature = await api('POST', `/api/v1/projects/${project.id}/features/`, {
      name: FLAG,
      description: 'Which reply board a participant gets: the offline phrase bank (control) or AI replies.',
      type: 'MULTIVARIATE',
      default_enabled: true,
      initial_value: CONTROL,
      is_server_key_only: false,
    })
  }
  const optionsPath = `/api/v1/projects/${project.id}/features/${feature.id}/mv-options/`
  let option = (await all(optionsPath)).find((o) => o.key === VARIANT)
  if (!option) {
    option = await api('POST', optionsPath, {
      type: 'unicode',
      string_value: VARIANT,
      default_percentage_allocation: 0,
      key: VARIANT,
      feature: feature.id,
    })
  }
  step(`flag "${FLAG}": control ${CONTROL}, variation ${VARIANT}`)

  const metricPath = `/api/v1/environments/${envKey}/experiment-metrics/`
  const existing = await all(metricPath)
  const metricIds = {}
  for (const [event, [name, aggregation, direction]] of Object.entries(METRICS)) {
    const found = existing.find((m) => m.name === name)
    const metric = found ?? (await api('POST', metricPath, { name, aggregation, direction, definition: { version: 1, event } }))
    metricIds[event] = metric.id
  }
  step(`metrics: ${Object.keys(METRICS).join(', ')}`)

  const expPath = `/api/v1/environments/${envKey}/experiments/`
  const experiments = await all(expPath)
  let experiment = experiments.find((e) => e.feature === feature.id && !['completed', 'ended'].includes(String(e.status).toLowerCase()))
  if (!experiment) {
    experiment = await api('POST', expPath, {
      feature: feature.id,
      name: 'Speak Faster: AI replies vs phrase bank',
      hypothesis:
        'For a person who cannot speak or use their hands, AI replies written for the exact question let them answer faster than a ranked offline phrase bank, without saying what they meant any less often.',
      metrics: Object.entries(METRICS).map(([event, [, , , expected]]) => ({ metric: String(metricIds[event]), expected_direction: expected })),
      experiment_rollout: {
        enabled: true,
        rollout_percentage: 100,
        feature_state_value: { type: 'string', value: CONTROL },
        multivariate_feature_state_values: [{ multivariate_feature_option: option.id, percentage_allocation: 50 }],
        audience: { match: 'any', segment_ids: [] },
      },
    })
    step(`experiment created (#${experiment.id})`)
  } else {
    step(`experiment exists (#${experiment.id}, ${experiment.status})`)
  }
  if (!['running', 'started', 'active'].includes(String(experiment.status).toLowerCase())) {
    await api('POST', `${expPath}${experiment.id}/start/`).catch((e) => step(`start: ${e.message.slice(0, 120)}`))
    step('experiment started, 50 / 50, everyone enrolled')
  }

  writeEnv(
    CLOUD
      ? {
          VITE_FLAGSMITH_ENVIRONMENT_KEY: envKey,
          // Empty: the SDK uses Flagsmith Cloud's own addresses.
          VITE_FLAGSMITH_API_URL: '',
          VITE_FLAGSMITH_EVENTS_URL: '',
          FLAGSMITH_API_URL: BASE,
          FLAGSMITH_EXPERIMENT_ID: String(experiment.id),
          FLAGSMITH_ADMIN_API_KEY: API_KEY,
          FLAGSMITH_ADMIN_TOKEN: '',
        }
      : {
          VITE_FLAGSMITH_ENVIRONMENT_KEY: envKey,
          VITE_FLAGSMITH_API_URL: '/flagsmith/api/v1/',
          VITE_FLAGSMITH_EVENTS_URL: '/flagsmith/api/',
          FLAGSMITH_API_URL: BASE,
          FLAGSMITH_EXPERIMENT_ID: String(experiment.id),
          FLAGSMITH_ADMIN_TOKEN: token,
        },
  )
  step('.env updated (values not shown)')
}

function writeEnv(values) {
  const path = '.env'
  let text = existsSync(path) ? readFileSync(path, 'utf8') : ''
  for (const [k, v] of Object.entries(values)) {
    const line = `${k}=${v}`
    const re = new RegExp(`^${k}=.*$`, 'm')
    text = re.test(text) ? text.replace(re, line) : `${text.replace(/\n*$/, '\n')}${line}\n`
  }
  writeFileSync(path, text)
}

main().catch((err) => {
  console.error(`Setup failed: ${err.message}`)
  process.exit(1)
})
