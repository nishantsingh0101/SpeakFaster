import { describe, it, expect, vi } from 'vitest'
import { pickScenarios, SCENARIOS, ROUNDS_PER_CHALLENGE } from './scenarios.ts'
import { practiceArm, isArm } from './flagsmith.ts'
import { bankReplies, repliesFor } from './replies.ts'
import { summarise, findProbability, formatChance, armMean, wordCount, type Answer } from './scoring.ts'

describe('scenarios', () => {
  it('gives each participant a stable set of distinct rounds', () => {
    const a = pickScenarios('p_one')
    expect(a).toHaveLength(ROUNDS_PER_CHALLENGE)
    expect(new Set(a.map((s) => s.id)).size).toBe(ROUNDS_PER_CHALLENGE)
    expect(pickScenarios('p_one').map((s) => s.id)).toEqual(a.map((s) => s.id))
  })

  it('varies the rounds between participants', () => {
    const orders = new Set(['p1', 'p2', 'p3', 'p4', 'p5'].map((id) => pickScenarios(id).map((s) => s.id).join()))
    expect(orders.size).toBeGreaterThan(1)
  })
})

describe('arm assignment', () => {
  it('splits practice participants roughly in half and stays stable', () => {
    const arms = Array.from({ length: 400 }, (_, i) => practiceArm(`p_${i}`))
    const bank = arms.filter((a) => a === 'phrase_bank').length
    expect(bank).toBeGreaterThan(150)
    expect(bank).toBeLessThan(250)
    expect(practiceArm('p_7')).toBe(practiceArm('p_7'))
  })

  it('accepts only the two arm values', () => {
    expect(isArm('ai_replies')).toBe(true)
    expect(isArm('control')).toBe(false)
  })
})

describe('replies', () => {
  it('gives the bank arm four replies for every scenario', () => {
    for (const s of SCENARIOS) expect(bankReplies(s)).toHaveLength(4)
  })

  it('offers a yes and a no in the bank for yes/no questions', () => {
    const window = SCENARIOS.find((s) => s.id === 'window')
    if (!window) throw new Error('missing scenario')
    const texts = bankReplies(window).map((r) => r.text.toLowerCase())
    expect(texts.some((t) => t.startsWith('yes'))).toBe(true)
    expect(texts.some((t) => t.startsWith('no'))).toBe(true)
  })

  it('uses the model for the AI arm', async () => {
    const fetchAi = vi.fn().mockResolvedValue(['No, I am cold.', 'Yes please.', 'Just a little.', 'Later.'])
    const out = await repliesFor('ai_replies', SCENARIOS[0]!, fetchAi)
    expect(out.aiFallback).toBe(false)
    expect(out.replies[0]?.source).toBe('ai')
    expect(fetchAi.mock.calls[0]?.[0].heard).toBe(SCENARIOS[0]!.question)
  })

  it('falls back to the bank and says so when the model fails', async () => {
    const out = await repliesFor('ai_replies', SCENARIOS[0]!, vi.fn().mockResolvedValue(null))
    expect(out.aiFallback).toBe(true)
    expect(out.replies).toHaveLength(4)
  })

  it('never calls the model for the bank arm', async () => {
    const fetchAi = vi.fn()
    await repliesFor('phrase_bank', SCENARIOS[0]!, fetchAi)
    expect(fetchAi).not.toHaveBeenCalled()
  })
})

describe('scoring', () => {
  const answers: Answer[] = [
    { scenarioId: 'a', seconds: 4, via: 'reply', meant: true, text: 'Yes please.' },
    { scenarioId: 'b', seconds: 20, via: 'spelled', meant: true, text: 'back hurts' },
    { scenarioId: 'c', seconds: 6, via: 'reply', meant: false, text: 'No, thank you.' },
  ]

  it('summarises time, meaning and fallback to spelling', () => {
    const s = summarise(answers)
    expect(s.averageSeconds).toBe(10)
    expect(s.meantRate).toBeCloseTo(2 / 3)
    expect(s.spelledRate).toBeCloseTo(1 / 3)
    expect(s.wordsPerMinute).toBeCloseTo((7 / 30) * 60)
  })

  it('handles no answers', () => {
    expect(summarise([]).answers).toBe(0)
  })

  it('counts words', () => {
    expect(wordCount('  Yes,  please. ')).toBe(2)
  })

  it('reads a probability wherever the inference keeps it', () => {
    expect(findProbability({ ai_replies: { probability_to_beat_control: 0.97 } })).toBe(0.97)
    expect(findProbability({ lift: 2 })).toBeNull()
  })

  it('never rounds a chance up to certainty, or down to impossibility', () => {
    expect(formatChance(0.999)).toBe('over 99%')
    expect(formatChance(0.991)).toBe('99%')
    expect(formatChance(0.5)).toBe('50%')
    expect(formatChance(0.001)).toBe('under 1%')
  })

  it("reads Flagsmith's chance_to_win, not the interval bounds", () => {
    // The real shape Flagsmith returns for a metric's inference.
    const inference = { ai_replies: { lift: -0.13, ci_low: -0.24, ci_high: -0.02, chance_to_win: 0.99 } }
    expect(findProbability(inference)).toBe(0.99)
  })

  it('computes arm means safely', () => {
    expect(armMean({ n: 4, sum: 20 })).toBe(5)
    expect(armMean({ n: 0, sum: 0 })).toBeNull()
    expect(armMean(undefined)).toBeNull()
  })
})
