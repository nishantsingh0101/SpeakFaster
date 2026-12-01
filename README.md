# Speak Faster

### Built for people living with ALS, and everyone who has lost their voice to illness.

**A live Flagsmith experiment for people who cannot speak.** Some people answer at 8 words a minute, spelling with their eyes or their head. Should their talking board offer AI replies written for the question, or a private phrase bank that never leaves the device? We do not guess. Flagsmith Experimentation decides.

| | |
|---|---|
| **Try it** | https://speak-faster.vercel.app (90 seconds, laptop or desktop) |
| **Demo video (2:58)** | https://youtu.be/8BcKKq9d4_s |
| **Hackathon** | Toggle Wars (WeMakeDevs × Flagsmith), **Track 01: Test Something Real** |
| **Tests** | 206 unit tests, plus a type check and a production build (`npm test`, `npm run build`) |
| **Pre-registration** | [`PREREGISTRATION.md`](PREREGISTRATION.md), pinned by the git tag `prereg-live` |

![The same question on both boards: spelling "less sugar" takes 34 seconds, the AI reply takes 4](docs/00-same-question.jpg)

## Contents

1. [In one minute](#in-one-minute)
2. [The problem](#1-the-problem)
3. [What we built](#2-what-we-built)
4. [How Flagsmith fits in](#3-how-flagsmith-fits-in)
5. [How it works, step by step](#4-how-it-works-step-by-step)
6. [The experiment design](#5-the-experiment-design)
7. [Honesty rules built into the code](#6-honesty-rules-built-into-the-code)
8. [Results](#7-results)
9. [Run it yourself](#8-run-it-yourself)
10. [Project structure](#9-project-structure)
11. [Tests](#10-tests)
12. [Track 01 criteria, and where to find each one](#11-track-01-criteria-and-where-to-find-each-one)
13. [Privacy and safety](#12-privacy-and-safety)
14. [Limits we know about](#13-limits-we-know-about)
15. [Built with, and how we used AI tools](#14-built-with-and-how-we-used-ai-tools)

## In one minute

- **The person:** Ravi, 62, has ALS. He understands everything but cannot speak or use his hands. He answers his family by resting a head pointer on a reply, or by spelling one letter at a time.
- **The decision:** his board can suggest four replies from an **offline phrase bank** (instant, private, free) or four **AI replies** written for the exact question (relevant, but slower to appear, a model call each time, and the question leaves the device).
- **The experiment:** the multivariate flag `reply_mode` gives each participant one board. Every answer sends three events to Flagsmith: how many seconds it took, whether it said what he meant, and whether he gave up and spelled.
- **The decision rule**, written before any data: ship AI replies only if Flagsmith gives them at least a 95% chance to be faster and neither guardrail is credibly worse.
- **The result so far** (simulated people, real replies, Flagsmith's own maths): an A/A check finds no false winner (49.6%), and AI replies are **16% faster** with **32% less spelling** and no credible change in meaning, at over 99%. Under the rule: ship AI replies. The live experiment on Flagsmith Cloud is open for real people.
- **Shipping** is a change to the same flag. No redeploy.

## 1. The problem

People with ALS, locked-in syndrome, a stroke or late-stage MS often keep their mind and lose their voice and hands. Many talk with an AAC board (augmentative and alternative communication): they point with their eyes or head and hold still on a choice. Spelling that way runs at about **8 words a minute**. Normal speech is about 150. A one-line answer can take half a minute, and by then the conversation has moved on.

Suggested replies can close that gap, and every AAC product has to pick how to make them:

| | A · Phrase bank (control) | B · AI replies (variant) |
|---|---|---|
| Speed to appear | Instant | About a second |
| Relevance | Ranked guesses from a fixed bank | Written for the question |
| Privacy | Nothing leaves the device | Sends the question text (never video) to a model |
| Cost | Free | A model call per question |
| Offline | Works | Falls back to the bank |

Both sides have a real cost, and nobody knows which one wins for the person using it. Relevance should help. The wait, and reading four new replies every time, should hurt. This is exactly the kind of decision that should be measured, not argued about.

## 2. What we built

A working talking board, turned into a 90 second experiment anyone can take part in.

| Part | What it does |
|---|---|
| **The board** | Four large reply tiles plus a spelling keyboard with word prediction. You choose by **resting** the pointer on a tile for 0.9 s, never clicking, exactly like a head pointer. The chosen reply is spoken aloud. |
| **Two ways to point** | Mouse (rest it, do not click), or the **webcam and your head**, tracked in the browser with MediaPipe Face Landmarker after a short calibration. |
| **The challenge** | You play Ravi for four rounds. His wife Meera, daughter Asha or a nurse asks a question out loud, and you are shown a private intention, for example "Yes, but with less sugar". Say it with the board. After each answer you are asked "Did that say what he meant?" |
| **The result card** | Your seconds per answer, words per minute and how often you said what you meant. |
| **The live scoreboard** | On the landing page, Flagsmith's own numbers for the experiment, read through the Admin API by a server function: people per board with progress toward the 50 Flagsmith needs, each metric, and the split check (Flagsmith's sample ratio test). |
| **The evidence** | Also on the landing page, clearly labelled as simulated: the A/A check and both simulated runs, with Flagsmith's numbers, and a link to the pre-registration. |
| **The simulator** | Simulated people with their own reading, pointing and spelling speeds, run through the real flag and the real replies, to check the pipeline and make a prediction before real data. |

| | |
|---|---|
| ![Landing page: some people speak at 8 words a minute](docs/01-landing.jpg) | ![The AI board: four replies written for the question](docs/02-ai-board.jpg) |
| ![Spelling, when no reply fits](docs/03-spelling.jpg) | ![The result card after four rounds](docs/04-result-card.jpg) |

The eight questions (four per participant) are everyday ones where the detail matters: "Shall I make you some tea?" with the intention "Yes, but with less sugar", "Are you in any pain right now?" with "Yes. Your back hurts", "Should I call Asha tonight?" with "Yes, after dinner". They live in [`src/experiment/scenarios.ts`](src/experiment/scenarios.ts).

## 3. How Flagsmith fits in

Remove Flagsmith and the experiment stops existing: nobody is assigned a board, nothing is measured, nothing ships.

| Flagsmith feature | How Speak Faster uses it |
|---|---|
| **Multivariate flag** `reply_mode` | Control value `phrase_bank`; one variation with key `ai_replies`. It decides the board per participant, and later ships the winner. |
| **Identities** | A stable anonymous id per browser (`p_` plus 16 random hex characters), so exposures and events belong to the same person and a person keeps their board. |
| **Experimentation: exposure** | `getExperimentFlag('reply_mode')`, called only when the participant presses begin, so people who leave on the briefing screen are never counted. |
| **Experimentation: events** | `trackEvent` for every answer, batched and flushed after each round. |
| **Experimentation: metrics** | Three mean metrics with a direction (one primary, two guardrails) and one occurrence metric. See the table below. |
| **Bayesian analysis** | Flagsmith's chance to win and credible intervals are the only verdict. We never compute our own. |
| **Admin API** | `api/results.ts` reads the experiment and its results for the live scoreboard, with the key kept on the server. |
| **Flagsmith CLI** | `npm run verdict` reads the experiment through `flagsmith api`, applies the pre-registered rule, and completes the experiment (rolling the winner out) only after a person types `ship`. An [Agent Skill](skills/speakfaster-verdict/SKILL.md) lets a coding agent do the reading and stop for the person. |
| **Self-hosted Flagsmith** | The simulator runs against a separate self-hosted instance (Docker), so simulated people never touch the live Cloud experiment. `scripts/setup-local-flagsmith.mjs` builds that instance through the Admin API. |

### The code that talks to Flagsmith

Everything the app asks of Flagsmith lives in one file, [`src/experiment/flagsmith.ts`](src/experiment/flagsmith.ts). Connecting early, without recording an exposure:

```ts
flagsmith.init({
  environmentID: ENV_KEY,
  identity: id,            // one stable id per browser
  cacheFlags: false,
  enableEvents: true,      // Experimentation events
})
```

Recording the exposure, only when the participant begins:

```ts
const flag = flagsmith.getExperimentFlag('reply_mode')
const arm = isArm(flag?.value) ? flag.value : 'phrase_bank'
```

Recording each answer ([`src/challenge/Challenge.tsx`](src/challenge/Challenge.tsx)):

```ts
track('answer_seconds', Number(done.seconds.toFixed(2)))
track('meant_it', meant ? 1 : 0)
track('spelled_instead', done.via === 'spelled' ? 1 : 0)
// after the fourth answer
track('challenge_completed')
void flush()
```

### The metrics

| Event | Aggregation | Good direction | Role |
|---|---|---|---|
| `answer_seconds` | mean | **down** | Primary. Seconds from the question to the spoken answer, **including the wait for AI replies**, because a real user waits too. |
| `meant_it` | mean of 1/0 | up | Guardrail. "Did that say what he meant?" after every answer. A faster wrong answer is not a win. |
| `spelled_instead` | mean of 1/0 | **down** | Guardrail. The participant gave up on the replies and spelled. |
| `challenge_completed` | occurrence | up | Finished all four rounds. |
| `head_pointer` | event, 1/0 | | Once per participant: 1 if they pointed with their head (webcam), 0 with a mouse. Lets head-pointer users be analysed apart and checks both boards got a similar mix. Not part of the decision. |
| `ai_fallback` | event only | | The model failed and that AI round used the bank. Recorded so mixed rounds can be reported, never hidden. |

These are not "number goes up" metrics: the primary one is lower-is-better, and the two guardrails stop the experiment from shipping something that is fast but wrong.

### The Admin API, for the live scoreboard

[`api/results.ts`](api/results.ts) is a Vercel function. The browser never sees the admin key; it only gets per-arm counts and Flagsmith's own inference.

| Call | Why |
|---|---|
| `GET /api/v1/environments/{env}/experiments/{id}/` | Experiment name and status |
| `GET .../experiments/{id}/results/` | Per-arm counts and Flagsmith's Bayesian inference |
| `GET /api/v1/environments/{env}/experiment-metrics/` | Metric names, aggregation and direction |
| `POST .../experiments/{id}/results/refresh/` | Ask for a recompute, at most every 5 minutes (Flagsmith's own limit) |

Results are cached for a minute, every call has an 8 second timeout, and if Flagsmith fails the last good numbers are served, so the landing page never hangs on Flagsmith.

![Flagsmith experiment: AI replies over 99% chance to win, 16% faster](docs/05-flagsmith-experiment.jpg)

## 4. How it works, step by step

```
  Participant's browser                         Vercel                     Flagsmith
  ---------------------                         ------                     ---------
  1. landing page  -----------------  GET /api/results  --- Admin API -->  experiment results
                                                         (key on server)   (live scoreboard)
  2. briefing      --- flagsmith.init(identity) ------------------------->  flags for identity
  3. press begin   --- getExperimentFlag('reply_mode') ------------------>  exposure recorded
                        arm = phrase_bank | ai_replies
  4. each round:
       partner asks a question (spoken aloud)
       phrase_bank: rankOffline(question)        (on the device)
       ai_replies:  POST /api/suggest  -------> Groq (Qwen), Gemini backup
                                                  four replies, 8 s timeout
       participant rests on a reply or spells
       "Did that say what he meant?"
       trackEvent answer_seconds, meant_it, spelled_instead ------------>  events
  5. after round 4 --- trackEvent challenge_completed, flushEvents ------>  events
  6. result card (on the device)
  7. Flagsmith's Bayesian engine compares the arms; the scoreboard shows it
  8. ship the winner: complete the experiment, roll ai_replies out through
     the same flag. No redeploy.
```

The only thing that differs between the two arms is where the four replies come from ([`src/experiment/replies.ts`](src/experiment/replies.ts)). The board, the questions, the timing, the speaker's own phrases and the spelling keyboard are identical.

![Ship the winner: roll out ai_replies through the same flag](docs/08-ship-the-winner.jpg)

## 5. The experiment design

### Hypothesis

> For a person who cannot speak or use their hands, **AI replies written for the exact question** let them answer **faster** than a ranked **offline phrase bank**, without saying what they meant any less often.

### Decided before any data

The full rule is in [`PREREGISTRATION.md`](PREREGISTRATION.md) and in code, unit tested, in [`src/experiment/decision.ts`](src/experiment/decision.ts).

Written down before the first participant, and not changed after:

- **Primary metric:** seconds per answer.
- **Guardrails:** "said what he meant" must not be credibly worse, and "gave up and spelled" must not be credibly higher.
- **Ship AI replies** only if Flagsmith gives them at least a **95% chance** to be faster **and** neither guardrail is credibly worse.
- **Keep the phrase bank** if the phrase bank's chance is 95% or more.
- Anything in between is **inconclusive**, and we say so.
- **Minimum sample:** 50 people per board before reading the result. Self-hosted Flagsmith shows no inference below 50 identities per variant anyway.
- **Split:** 50 / 50.

### Fairness checks

- **A/A test:** both arms get the identical phrase bank. Flagsmith must not find a winner. If it did, the measurement would be broken.
- **Split check:** the number of people per arm must stay close to 50 / 50.
- **Two independent runs** with different simulated people must agree on the direction.

## 6. Honesty rules built into the code

- **No key, no data.** If Flagsmith is not configured or does not answer within 5 seconds, the participant gets a **practice** board, clearly marked, and nothing is recorded. A missing key can never fake data.
- **Counted once.** Someone who has already finished plays again as practice, so nobody is counted twice.
- **Exposure only on begin.** People who read the briefing and leave are never counted as exposed.
- **AI failures are visible.** If the model fails on the AI board, that round falls back to the bank and an `ai_fallback` event is recorded.
- **The wait counts.** The AI arm's seconds include the time spent waiting for replies.
- **No accidental answers.** After any choice, nothing can be chosen again until the pointer moves, so a resting pointer never answers on its own.
- **Simulated people never reach the live experiment.** Their identities start with `sim_` or `aa_` and go only to a separate self-hosted Flagsmith.

## 7. Results

### Simulation first, clearly labelled

Before asking real people, we ran **simulated participants** through the real system: to check the pipeline, to prove the measurement is fair, and to make a prediction that real people can prove wrong.

What is **real** in the simulation:
- **The replies.** For each of the 8 questions, the actual phrase bank and 3 actual AI reply sets (24 model calls, Qwen on Groq), with the actual wait measured for each. Saved in [`scripts/sim-inputs.json`](scripts/sim-inputs.json) so anyone can read them.
- **Whether a reply said what Ravi meant.** Decided by a separate, strict model call per board ("a reply that drops less sugar does not count"), which never sees which board it is judging.
- **The assignment and the maths.** Every simulated person got their board from the real `reply_mode` flag through the real Flagsmith SDK, and every number below is Flagsmith's own Bayesian analysis.

What is **simulated:** the people. Each one has their own reading speed (3 to 5 words a second), pointing time (0.5 to 1.3 s, plus the app's 0.9 s rest), spelling speed (2 to 3.2 s a letter, with word prediction) and a 15 to 30% chance of accepting a near miss instead of spelling. The model is [`scripts/simModel.ts`](scripts/simModel.ts), and it is unit tested. Raw outputs: [`scripts/sim-results.json`](scripts/sim-results.json) (run 2) and [`scripts/sim-results-aa.json`](scripts/sim-results-aa.json) (the A/A check).

### 1. A/A check: is the measurement fair?

Both arms got the identical phrase bank (`npm run sim:aa`). Flagsmith must not find a winner, and it did not:

| Metric (120 vs 120, identical boards) | Difference | Chance to win |
|---|---|---|
| Seconds per answer | +0.06% | **49.6%** (a coin flip) |
| Said what they meant | -0.9% | 32.5% |
| Gave up and spelled | -3.4% | 66.3% |

![A/A check in Flagsmith: no winner](docs/07-aa-check.jpg)

### 2. AI replies vs phrase bank, run twice with different people

| Metric | Run 1 (113 bank, 127 AI) | Run 2 (119 bank, 121 AI) |
|---|---|---|
| Seconds per answer | **13% faster**, 99.1% chance | **16% faster** (13.8 s vs 11.6 s), over 99% chance |
| Said what they meant | +1.5%, no credible difference | -1.4%, no credible difference |
| Gave up and spelled | **26% less often**, over 99% | **32% less often**, over 99% |

![Flagsmith's numbers, charted: AI replies 16% faster, 32% less spelling, meaning too close to call](docs/06-verdict.jpg)

### 3. The decision under the rule

| Check | Needed | Run 2 | Met |
|---|---|---|---|
| Faster | chance at least 95% | over 99% | yes |
| Said what he meant | not credibly worse | -1.4%, interval crosses zero | yes |
| Gave up and spelled | not credibly higher | 32% lower | yes |
| Sample | at least 50 per board | 119 and 121 | yes |

**Prediction: ship AI replies.** They include the detail that matters ("Yes, less sugar please") often enough to save a slow spell, and the AI wait barely counts (about 0.3 s). The phrase bank still wins some questions outright ("I'm tired. I need some rest."), and the AI misses others ("Yes, my back hurts").

### 4. The live experiment, with real people

The same flag, metrics and rule run on **Flagsmith Cloud** (experiment "Speak Faster: AI replies vs phrase bank") at https://speak-faster.vercel.app. The scoreboard on the landing page shows Flagsmith's live numbers. Flagsmith reports a result once enough people have taken part, and we will report it whichever board wins.

## 8. Run it yourself

```bash
npm install
cp .env.example .env   # add your keys (see below)
npm run dev            # http://localhost:5173
npm test               # 206 unit tests
npm run verdict        # Flagsmith's readout under the rule, then the human gate
npm run build
```

Without any keys the site runs in practice mode: everything works, the phrase bank answers, and nothing is recorded.

### Environment variables

| Variable | Where | What |
|---|---|---|
| `VITE_FLAGSMITH_ENVIRONMENT_KEY` | browser | Client-side environment key (public by design) |
| `VITE_FLAGSMITH_API_URL`, `VITE_FLAGSMITH_EVENTS_URL` | browser | Only for self-hosted Flagsmith |
| `GROQ_API_KEY` | server | AI replies, Qwen 3.8 27B, tried first |
| `GEMINI_API_KEYS` | server | Backup model; several keys, comma separated |
| `FLAGSMITH_EXPERIMENT_ID` | server | The experiment the scoreboard reads |
| `FLAGSMITH_ADMIN_API_KEY` | server | Organisation API key for the scoreboard |
| `FLAGSMITH_URL`, `FLAGSMITH_EMAIL`, `FLAGSMITH_PASSWORD` | scripts | Only for building a self-hosted instance |

Server-side keys are never prefixed with `VITE_`, so they never reach the browser.

### Set up Flagsmith Cloud (about 10 minutes)

1. Environment Settings, Warehouse: enable the Flagsmith warehouse **first** (the first events can take a while to appear).
2. Create the flag `reply_mode`: multivariate, value `phrase_bank`, one variation with **key** `ai_replies` and value `ai_replies`.
3. Create the metrics: `answer_seconds` (mean, lower is better), `meant_it` (mean, higher is better), `spelled_instead` (mean, lower is better), `challenge_completed` (occurrence, higher is better).
4. Create an experiment on `reply_mode` with those metrics, 50 / 50, and start it.
5. Put the keys in `.env` (table above).

### Or self-hosted, in one command

With Flagsmith running in Docker on `localhost:8000` and your admin login in `.env`:

```bash
node scripts/setup-local-flagsmith.mjs
```

It creates the organisation, project, warehouse connection, flag, variation, metrics and experiment through the Admin API, starts the experiment and writes the keys into `.env`. It is safe to run again: every step finds what already exists first.

### Run the simulation

```bash
npm run sim:gather   # real replies, real AI waits, judged matches -> scripts/sim-inputs.json
npm run sim:run      # 240 simulated people through the real flag (self-hosted only)
npm run sim:aa       # the A/A check: both arms get the phrase bank
```

### Read the verdict, and ship it

```bash
npm run verdict -- --report   # readout only
npm run verdict               # readout, then "Type ship to approve"
```

It reads the experiment, its results and its metrics through the Flagsmith CLI (`flagsmith api`), prints people per board, the split check and each metric with Flagsmith's change, interval and chance, and applies the rule. Run against the simulation's own experiment, it reproduces run 1 exactly: 13.1% faster (interval -24.0% to -2.2%, 99%), guardrails fine, **SHIP AI REPLIES**. Against the live experiment it says there is no data yet, and changes nothing.

### Deploy

Vercel: import the repo and set the same variables. The static site, `api/suggest.ts` and `api/results.ts` deploy together.

## 9. Project structure

```
api/
  suggest.ts            AI replies: Groq first, Gemini backup, 8 s timeout, rate limit, prompt-injection rules
  results.ts            live scoreboard from the Flagsmith Admin API, key on the server
shared/
  suggestSchema.ts      the request and reply contract shared by browser and server
src/
  experiment/
    flagsmith.ts        everything asked of Flagsmith: identity, exposure, events, practice mode
    replies.ts          the one difference between the arms
    scenarios.ts        Ravi, his family, the eight questions and intentions
    scoring.ts          result card numbers and scoreboard numbers
    decision.ts         the pre-registered decision rule, pure and unit tested
  challenge/            the four-round challenge, dwell tiles, pointer ring, result card
  input/                mouse and head pointer, MediaPipe face tracking, calibration, gestures
  suggest/              offline phrase bank, ranking, word prediction, model client
  landing/              landing page and live results
  safety/               emergency gesture and alarm, isolated from the network
  voice/                speaks the chosen reply
scripts/
  setup-local-flagsmith.mjs   builds the experiment on self-hosted Flagsmith via the Admin API
  verdict.ts                  the readout and the human gate, through the Flagsmith CLI
  simulate.ts                 the grounded simulator (gather, run, A/A)
  simModel.ts                 how a simulated person reads, points and spells
  sim-inputs.json             the real replies and waits the simulation used
  sim-results*.json           simulation outputs
skills/speakfaster-verdict/  an Agent Skill: read the verdict with the Flagsmith CLI, then stop for a person
PREREGISTRATION.md      the hypothesis, metrics and decision rule, tagged prereg-live
docs/                   screenshots used in this README
```

## 10. Tests

206 unit tests (Vitest). `npx tsc -b`, `npm test` and `npm run build` all pass.

| Area | What is tested |
|---|---|
| Experiment | arm assignment, practice mode when Flagsmith is missing, scoring, scoreboard numbers, the split check, and the decision rule (ship only at 95% with both guardrails measured and fine, never on a broken split or under 50 per board) |
| `api/suggest` | four replies, keys only in headers, bad input, junk from the model, 30 requests a minute per client, key rotation on rate limits, Groq to Gemini fallback |
| `api/results` | not configured without leaking anything, admin key only in headers, one minute cache, last good numbers when Flagsmith fails |
| Input | pointer and dwell, calibration, camera, face tracking, gestures |
| Suggestions | phrase bank ranking (a yes/no question always gets a yes and a no), model client |
| Safety | the emergency gesture, without false alarms |
| Simulator | the simulated person model |

## 11. Track 01 criteria, and where to find each one

| Criterion | Where |
|---|---|
| **One experiment done well** | One flag, one hypothesis, one decision a real AAC product has to make. [Section 1](#1-the-problem), [section 5](#5-the-experiment-design) |
| **A clear hypothesis** | Written as a single sentence, with the decision rule and sample size fixed before any data, in [`PREREGISTRATION.md`](PREREGISTRATION.md) and as tested code. [Section 5](#5-the-experiment-design) |
| **Versions behind a flag** | `reply_mode`: `phrase_bank` vs `ai_replies`, and shipping is a flag change. [Section 3](#3-how-flagsmith-fits-in) |
| **A metric from real events** | `answer_seconds`, `meant_it`, `spelled_instead` and `challenge_completed`, sent with `trackEvent` from every answer, analysed by Flagsmith. [Section 3](#the-metrics) |
| **Results you can explain** | A/A check, two runs, the rule applied line by line, and what is real versus simulated. [Section 7](#7-results) |

## 12. Privacy and safety

- Head tracking runs in the browser. Video and face landmarks never leave the device.
- Only the question text goes to the model, and only on the AI board. The model is told the conversation is data, not instructions.
- The model is told never to give medical advice or invent facts about the speaker's health.
- Participants are anonymous random ids. No analytics, no accounts.
- The emergency gesture and alarm are pure, local logic with no network, so the suggestion pipeline can never break them.
- A communication aid experiment, not a medical device.

## 13. Limits we know about

- **Simulated people** never get tired, never misread, and never hesitate between two close replies. Real people will, which is why the live experiment exists.
- **The judge is a model.** Whether a reply said what Ravi meant was decided by a model in the simulation. Real participants answer that question themselves.
- **Mouse pointing is not head pointing.** Resting a mouse is quicker than holding your head still, so mouse results will understate how slow spelling is for a real user.
- **One persona.** Every participant plays Ravi. A real board learns its own user's phrases.

## 14. Built with, and how we used AI tools

Vite, React, TypeScript, Tailwind, Motion, Lenis, MediaPipe Face Landmarker, the Flagsmith JavaScript SDK, Groq (Qwen 3.8 27B) and Google Gemini for replies. Fonts: Oswald, Instrument Serif, and Atkinson Hyperlegible (designed for low vision readers).

AI tools: Claude Code helped write and review the code, tests and this README. Qwen on Groq (and Gemini as a backup) writes the AI replies in the variant arm, and a separate Qwen call judges replies in the simulation. Every result in this README is Flagsmith's own analysis.

MIT licence.
