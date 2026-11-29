# Speak Faster

### Built for people living with ALS, and everyone who has lost their voice to illness.

**A live Flagsmith experiment for people who cannot speak.** Some people answer at 8 words a minute, spelling with their eyes. Should their talking board use AI replies, or a private phrase bank? We are finding out with real people, and Flagsmith Experimentation decides.

**Try it: https://speak-faster.vercel.app** (90 seconds, works on a laptop or desktop)

**Demo video (2:58): https://youtu.be/8BcKKq9d4_s**

Toggle Wars (WeMakeDevs × Flagsmith), **Track 01: Test Something Real**.

![The same question on both boards: spelling "less sugar" takes 34 seconds, the AI reply takes 4](docs/00-same-question.jpg)

| | |
|---|---|
| ![Landing page: some people speak at 8 words a minute](docs/01-landing.jpg) | ![The AI board: four replies written for the question](docs/02-ai-board.jpg) |
| ![Flagsmith experiment: AI replies over 99% chance to win, 16% faster](docs/05-flagsmith-experiment.jpg) | ![Ship the winner: roll out ai_replies through the same flag](docs/08-ship-the-winner.jpg) |

## The hypothesis

> For a person who cannot speak or use their hands, **AI replies written for the exact question** let them answer **faster** than a ranked **offline phrase bank**, without saying what they meant any less often.

It is a real product decision with a real cost on each side:

| | A · Phrase bank (control) | B · AI replies (variant) |
|---|---|---|
| Speed to appear | Instant | About a second |
| Relevance | Ranked guesses from a fixed bank | Written for the question |
| Privacy | Nothing leaves the device | Sends the question text (never video) to a model |
| Cost | Free | A model call per question |

Nobody knows which one wins. Relevance should help, the wait and the reading should hurt.

## The experiment

Every participant plays Ravi, 62, with ALS: he understands everything but cannot speak or use his hands. In four rounds, his wife or daughter asks him something out loud, and the participant is shown a private intention (for example "Yes, but with less sugar"). They answer by **resting** the pointer on a reply, never clicking, exactly like a head pointer. Or they use the webcam and their head. If no reply fits, they spell it.

| Piece | In Flagsmith |
|---|---|
| Flag | `reply_mode`, multivariate. Default value `phrase_bank` is control; the variation with key `ai_replies` is the variant |
| Exposure | `getExperimentFlag('reply_mode')`, called only when the participant actually begins, so people who leave on the briefing screen are never counted |
| Identity | A stable anonymous id per browser, so exposures and events belong to the same person |
| Primary metric | `answer_seconds`, mean, **lower is better** (one event per answer, value in seconds, including the wait for replies) |
| Quality metric | `meant_it`, mean of 1/0, **higher is better** ("Did that say what he meant?" after every answer) |
| Guardrail | `spelled_instead`, mean of 1/0, **lower is better** (gave up on the replies and spelled) |
| Completion | `challenge_completed`, occurrence |
| Decision | Flagsmith's Bayesian engine, winner above a 95% chance to beat control |
| Ship | End the experiment and roll the winner out through the same flag. No redeploy |

### Decided before any data

Written down before the first participant, and not changed after:
- **Primary metric:** seconds per answer. **Guardrails:** "said what he meant" must not be credibly worse, and "gave up and spelled" must not be credibly higher.
- **Ship AI replies** only if Flagsmith gives them at least a **95% chance** to be faster **and** neither guardrail is credibly worse. **Keep the phrase bank** if its chance is 95% or more. Anything in between is **inconclusive**, and we say so.
- **Minimum:** 50 people per board before reading the result (smaller samples are noise).
- **Fairness checks:** an A/A test (both arms get the same board) must find no winner, and the split must stay close to 50/50.

Honesty rules built into the code:
- If Flagsmith is not configured or unreachable, the participant gets a **practice** board and **nothing is recorded**. A missing key can never fake data.
- Someone who has already finished plays again as practice, so nobody is counted twice.
- If the model fails on the AI board, that round falls back to the bank and an `ai_fallback` event is recorded, so mixed rounds can be reported, not hidden.
- After any choice, nothing can be chosen again until the pointer moves, so a resting pointer never answers on its own.

## Simulation first: what we expect (clearly simulated)

Before asking real people, we ran **simulated participants** through the real system: to check the pipeline, to prove the measurement is fair, and to make a prediction that real people can prove wrong.

What is real in the simulation:
- **The replies.** For each of the 8 questions, the actual phrase bank and 3 actual AI reply sets (24 model calls, Qwen on Groq), with the actual wait measured for each. Saved in [`scripts/sim-inputs.json`](scripts/sim-inputs.json) so anyone can read them.
- **Whether a reply said what Ravi meant.** Decided by a separate, strict model call per board ("a reply that drops less sugar does not count"), not by us.
- **The assignment and the maths.** Every simulated person got their board from the real `reply_mode` flag through the real Flagsmith SDK, and every number below is Flagsmith's own Bayesian analysis.

What is simulated: the people. Each one has their own reading speed (3 to 5 words a second), pointing time (0.5 to 1.3 s, plus the app's 0.9 s rest), spelling speed (2 to 3.2 s a letter, with word prediction) and a 15 to 30% chance of accepting a near miss instead of spelling. The model is [`scripts/simModel.ts`](scripts/simModel.ts), and it is unit tested.

Simulated identities start with `sim_` or `aa_`, and went only to a **separate, self-hosted Flagsmith**, never to the live experiment.

**1. A/A check: is the measurement fair?** Both arms got the identical phrase bank (`npm run sim:aa`). Flagsmith must not find a winner, and it did not:

| Metric (120 vs 120, identical boards) | Difference | Chance to win |
|---|---|---|
| Seconds per answer | +0.06% | **49.6%** (a coin flip) |
| Said what they meant | -0.9% | 32.5% |
| Gave up and spelled | -3.4% | 66.3% |

**2. AI replies vs phrase bank, run twice with different people:**

| Metric | Run 1 (113 bank, 127 AI) | Run 2 (119 bank, 121 AI) |
|---|---|---|
| Seconds per answer | **13% faster**, 99.1% chance | **16% faster** (13.8 s vs 11.6 s), over 99% chance |
| Said what they meant | +1.5%, no credible difference | -1.4%, no credible difference |
| Gave up and spelled | **26% less often**, over 99% | **32% less often**, over 99% |

![Flagsmith's numbers, charted: AI replies 16% faster, 32% less spelling, meaning too close to call](docs/06-verdict.jpg)

**Prediction under the rule above: ship AI replies.** They include the detail that matters ("Yes, less sugar please") often enough to save a slow spell, and the AI wait barely counts (about 0.3 s). The phrase bank still wins some questions outright ("I'm tired. I need some rest."), and the AI misses others ("Yes, my back hurts").

Limits we know about: simulated people never get tired, never misread, and never hesitate between two close replies, and the judge is itself a model. Rerun it with `npm run sim:gather`, `npm run sim:run` and `npm run sim:aa`. **The real answer comes from the live experiment on Flagsmith Cloud, and we report it either way.**

## How Flagsmith is used

- **Experimentation** decides the hypothesis: flag, exposures, three metrics, Bayesian result.
- **Multivariate flag** picks the board per participant and ships the winner.
- **Admin API** feeds the live scoreboard on the site (`api/results.ts`, key kept on the server, cached for a minute).

Remove Flagsmith and the experiment stops existing: nobody is assigned a board, nothing is measured, nothing ships.

## Run it

```bash
npm install
cp .env.example .env   # add your keys
npm run dev            # http://localhost:5173
npm test               # 192 unit tests
npm run build
```

### Set up Flagsmith (Cloud, about 10 minutes)

1. Environment Settings, Warehouse: enable the Flagsmith warehouse **first** (the first events can take a while to appear).
2. Create the flag `reply_mode`: multivariate, value `phrase_bank`, one variation with **key** `ai_replies` and value `ai_replies`.
3. Create the metrics: `answer_seconds` (mean, lower is better), `meant_it` (mean, higher is better), `spelled_instead` (mean, lower is better), `challenge_completed` (occurrence, higher is better).
4. Create an experiment on `reply_mode` with those metrics and start it.
5. Put the client-side environment key in `VITE_FLAGSMITH_ENVIRONMENT_KEY`, the experiment id in `FLAGSMITH_EXPERIMENT_ID` and an organisation API key in `FLAGSMITH_ADMIN_API_KEY`.

AI replies need a free Groq key in `GROQ_API_KEY` (Qwen 3.8 27B, tried first) and/or a free Gemini key in `GEMINI_API_KEYS` (the backup). Both stay server side only.

### Deploy

Vercel: import the repo and set the same variables. The static site, `api/suggest.ts` and `api/results.ts` deploy together.

## Privacy

Head tracking runs in the browser; video and face landmarks never leave the device. Only the question text goes to the model, and only on the AI board. Participants are anonymous ids. No analytics.

## Built with

Vite, React, TypeScript, Tailwind, Motion, Lenis, MediaPipe Face Landmarker, the Flagsmith JavaScript SDK, Gemini.
Fonts: Oswald, Instrument Serif, Atkinson Hyperlegible (designed for low vision readers).

A communication aid experiment, not a medical device. MIT licence.
