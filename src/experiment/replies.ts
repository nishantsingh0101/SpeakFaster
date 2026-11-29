/**
 * replies.ts
 * The only thing that differs between the two arms: where the four suggested
 * replies come from.
 *
 * - phrase_bank: the offline bank, ranked against the question. Private and
 *   instant; nothing leaves the device.
 * - ai_replies: four replies written for the exact question by the language
 *   model behind api/suggest. The wait for them is part of the measured time,
 *   because a real user waits too.
 *
 * If the model cannot answer, the AI arm falls back to the bank and says so,
 * so that round can be reported honestly instead of silently mixing arms.
 */

import { rankOffline, type Suggestion } from '@/suggest/ranking.ts'
import { fetchAiReplies } from '@/suggest/modelClient.ts'
import type { Arm } from './flagsmith.ts'
import { PERSONA, type Scenario } from './scenarios.ts'

export interface RoundReplies {
  replies: Suggestion[]
  /** True when the AI arm had to use the bank for this round. */
  aiFallback: boolean
}

export function bankReplies(scenario: Scenario): Suggestion[] {
  return rankOffline({ heard: scenario.question, language: 'en', usage: {}, personal: PERSONA.phrases })
}

export async function repliesFor(
  arm: Arm,
  scenario: Scenario,
  fetchAi: typeof fetchAiReplies = fetchAiReplies,
): Promise<RoundReplies> {
  if (arm === 'phrase_bank') return { replies: bankReplies(scenario), aiFallback: false }

  const ai = await fetchAi({
    heard: scenario.question,
    history: [],
    language: 'en',
    speaker: { name: PERSONA.name, people: PERSONA.people, likes: PERSONA.likes, phrases: PERSONA.phrases },
  })
  if (!ai || ai.length === 0) return { replies: bankReplies(scenario), aiFallback: true }
  return {
    replies: ai.map((text, i) => ({ id: `ai-${scenario.id}-${i}`, text, source: 'ai' as const })),
    aiFallback: false,
  }
}
