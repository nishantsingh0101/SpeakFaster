---
name: speakfaster-verdict
description: Read the Speak Faster experiment (AI replies vs phrase bank, flag reply_mode) from Flagsmith with the Flagsmith CLI, apply the pre-registered decision rule, and hand the decision to a person. Use when someone asks how the Speak Faster experiment is going, whether it has a winner, or to ship the winning board.
---

# Speak Faster: read the verdict, then stop for a person

You report what Flagsmith says about the Speak Faster experiment and apply the rule in `PREREGISTRATION.md`. You never decide on your own, and you never ship without a person.

## What you need

- `npm install` done in this repository (it brings the Flagsmith CLI, `@flagsmith/cli`).
- In `.env`: `FLAGSMITH_ADMIN_API_KEY` (an organisation API key), `FLAGSMITH_ENVIRONMENT_KEY` (or `VITE_FLAGSMITH_ENVIRONMENT_KEY`), `FLAGSMITH_EXPERIMENT_ID`, and `FLAGSMITH_API_URL` for self-hosted Flagsmith.

If a key is missing, ask the person. Never print keys.

## Steps

1. Read the readout without changing anything:
   ```bash
   npm run verdict -- --report
   ```
   It calls `flagsmith api` for the experiment, its results and its metrics, and prints people per board, the split check, each metric with Flagsmith's change, interval and chance, and the verdict.

2. Tell the person exactly what it printed. Say which numbers are Flagsmith's and what the verdict means:
   - **NOT ENOUGH PEOPLE / NO DATA:** nothing to decide yet. Say how many people each board still needs (50 each).
   - **SPLIT BROKEN:** the assignment looks wrong. Nothing should be decided until it is explained.
   - **INCONCLUSIVE:** the rule is not met. Nothing ships.
   - **SHIP AI REPLIES / KEEP PHRASE BANK:** the rule is met. Explain that approving completes the experiment in Flagsmith and rolls that board out to everyone through `reply_mode`, with no redeploy.

3. Stop. If the verdict decides and the person wants to ship, they run `npm run verdict` themselves and type `ship` at the prompt. Never type it for them, and never call the experiment's `complete` endpoint yourself.

## Rules you never break

- Never change `PREREGISTRATION.md`, the rule in `src/experiment/decision.ts`, or the flag while the experiment is running.
- Never send test or simulated identities to the live experiment.
- Never report a number that did not come from Flagsmith.
