# Speak Faster

**A live Flagsmith experiment for people who cannot speak.** Some people answer at 8 words a minute, spelling with their eyes. Should their talking board use AI replies, or a private phrase bank? We are finding out with real people, and Flagsmith Experimentation decides.

**Try it: https://speak-faster.vercel.app** (90 seconds, works on a laptop or desktop)

Toggle Wars (WeMakeDevs × Flagsmith), **Track 01: Test Something Real**.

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

Honesty rules built into the code:
- If Flagsmith is not configured or unreachable, the participant gets a **practice** board and **nothing is recorded**. A missing key can never fake data.
- Someone who has already finished plays again as practice, so nobody is counted twice.
- If the model fails on the AI board, that round falls back to the bank and an `ai_fallback` event is recorded, so mixed rounds can be reported, not hidden.
- After any choice, nothing can be chosen again until the pointer moves, so a resting pointer never answers on its own.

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
npm test               # 176 unit tests
npm run build
```

### Set up Flagsmith (Cloud, about 10 minutes)

1. Environment Settings, Warehouse: enable the Flagsmith warehouse **first** (the first events can take a while to appear).
2. Create the flag `reply_mode`: multivariate, value `phrase_bank`, one variation with **key** `ai_replies` and value `ai_replies`.
3. Create the metrics: `answer_seconds` (mean, lower is better), `meant_it` (mean, higher is better), `spelled_instead` (mean, lower is better), `challenge_completed` (occurrence, higher is better).
4. Create an experiment on `reply_mode` with those metrics and start it.
5. Put the client-side environment key in `VITE_FLAGSMITH_ENVIRONMENT_KEY`, the experiment id in `FLAGSMITH_EXPERIMENT_ID` and an organisation API key in `FLAGSMITH_ADMIN_API_KEY`.

AI replies need a free Gemini API key in `GEMINI_API_KEY` (server side only).

### Deploy

Vercel: import the repo and set the same variables. The static site, `api/suggest.ts` and `api/results.ts` deploy together.

## Privacy

Head tracking runs in the browser; video and face landmarks never leave the device. Only the question text goes to the model, and only on the AI board. Participants are anonymous ids. No analytics.

## Built with

Vite, React, TypeScript, Tailwind, Motion, Lenis, MediaPipe Face Landmarker, the Flagsmith JavaScript SDK, Gemini.
Fonts: Oswald, Instrument Serif, Atkinson Hyperlegible (designed for low vision readers).

A communication aid experiment, not a medical device. MIT licence.
