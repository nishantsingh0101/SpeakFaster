# Speak Faster pre-registration

The decision rule for the live experiment on Flagsmith Cloud (`reply_mode`, experiment "Speak Faster: AI replies vs phrase bank"). It was first written in the README on 29 November 2026 (commit `de8fef0`), before any real participant took part, and is collected here unchanged so it can be pinned with the git tag `prereg-live`. The live experiment had no results when this file was tagged; the scoreboard and `npm run verdict` show that.

## Hypothesis

For a person who cannot speak or use their hands, **AI replies written for the exact question** let them answer **faster** than a ranked **offline phrase bank**, without saying what they meant any less often.

## Arms

One multivariate flag, `reply_mode`, 50 / 50:

- **Control:** `phrase_bank`, four replies from the offline bank, ranked against the question.
- **Variant:** `ai_replies`, four replies written for the question by a language model.

Everything else is identical: the questions, the board, the timing, the speaker's own phrases and the spelling keyboard.

## Metrics

| Event | Aggregation | Good direction | Role |
|---|---|---|---|
| `answer_seconds` | mean | down | Primary: seconds from the question to the spoken answer, including the wait for AI replies |
| `meant_it` | mean of 1/0 | up | Guardrail: "Did that say what he meant?" |
| `spelled_instead` | mean of 1/0 | down | Guardrail: gave up on the replies and spelled |
| `challenge_completed` | occurrence | up | Finished all four rounds |
| `head_pointer` | mean of 1/0 | | Recorded per participant (added 1 December 2026, before any result): lets people who pointed with their head be analysed apart. Not part of the decision |

## Decision rule

Read once both boards have at least 50 people, from Flagsmith's own analysis (`npm run verdict` applies it; `src/experiment/decision.ts`, unit tested):

1. **NOT ENOUGH PEOPLE** while either board has fewer than 50 people.
2. **SPLIT BROKEN** if Flagsmith's sample ratio test gives p < 0.01. No decision until it is explained.
3. **SHIP AI REPLIES** if Flagsmith gives AI replies at least a **95% chance** to be faster, **and** "said what he meant" is not credibly worse (its interval is not entirely below zero), **and** "gave up and spelled" is not credibly higher (its interval is not entirely above zero). A guardrail Flagsmith has not measured counts as not met.
4. **KEEP PHRASE BANK** if the chance is 5% or less.
5. **INCONCLUSIVE** otherwise, and we say so.

A verdict only lets the script ask. It completes the experiment in Flagsmith (rolling the winner out through `reply_mode`) only after a person types `ship`.

## Fairness checks

- **A/A test:** both arms on the identical phrase bank must find no winner (done in simulation: 49.6%).
- **Split check:** the number of people per board stays close to 50 / 50, shown live on the site.
- **Counted once:** someone who has already finished plays again as practice.
- **No key, no data:** without Flagsmith the site runs as practice and records nothing.

## What is simulated

The simulation (README, section 7) used simulated people with real replies, the real flag, the real SDK and Flagsmith's own analysis, on a separate self-hosted Flagsmith. Its identities never reach the live experiment. Its results are a prediction, labelled as simulated everywhere they appear.
