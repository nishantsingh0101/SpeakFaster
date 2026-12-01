import { describe, expect, it } from 'vitest'
import { decide, readInference, RULE, type Evidence, type Inference } from './decision.ts'

const inf = (chance: number | null, ciLow: number | null, ciHigh: number | null): Inference => ({ lift: null, ciLow, ciHigh, chance })

/** A clear win for AI replies, with both guardrails fine. Each test changes one thing. */
const win = (over: Partial<Evidence> = {}): Evidence => ({
  people: { phraseBank: 60, aiReplies: 60 },
  srmPValue: 0.5,
  speed: inf(0.99, 0.08, 0.2),
  meant: inf(0.4, -0.05, 0.03),
  spelled: inf(0.9, -0.4, -0.1),
  ...over,
})

describe('the pre-registered decision rule', () => {
  it('ships AI replies when they are faster at 95% or more and both guardrails hold', () => {
    expect(decide(win())).toBe('SHIP AI REPLIES')
  })

  it('never ships when saying what he meant is credibly worse', () => {
    expect(decide(win({ meant: inf(0.01, -0.12, -0.02) }))).toBe('INCONCLUSIVE')
  })

  it('never ships when giving up and spelling is credibly higher', () => {
    expect(decide(win({ spelled: inf(0.02, 0.05, 0.3) }))).toBe('INCONCLUSIVE')
  })

  it('never ships on a guardrail Flagsmith has not measured', () => {
    expect(decide(win({ meant: null }))).toBe('INCONCLUSIVE')
  })

  it('never ships below the 95% bar', () => {
    expect(decide(win({ speed: inf(0.9, -0.01, 0.2) }))).toBe('INCONCLUSIVE')
  })

  it('keeps the phrase bank when it is clearly faster', () => {
    expect(decide(win({ speed: inf(0.03, -0.3, -0.05) }))).toBe('KEEP PHRASE BANK')
  })

  it('waits until both boards have 50 people', () => {
    expect(decide(win({ people: { phraseBank: RULE.minPerArm - 1, aiReplies: 80 } }))).toBe('NOT ENOUGH PEOPLE')
  })

  it('refuses to decide when the split is broken', () => {
    expect(decide(win({ srmPValue: 0.001 }))).toBe('SPLIT BROKEN')
  })

  it('says when there is no data at all', () => {
    expect(decide(win({ people: { phraseBank: 0, aiReplies: 0 } }))).toBe('NO DATA')
  })
})

describe('readInference', () => {
  it("reads Flagsmith's inference for the ai_replies arm", () => {
    expect(readInference({ ai_replies: { lift: -0.16, ci_low: -0.2, ci_high: -0.1, chance_to_win: 0.999 } })).toEqual({
      lift: -0.16, ciLow: -0.2, ciHigh: -0.1, chance: 0.999,
    })
  })

  it('returns null for a missing or malformed inference', () => {
    expect(readInference(null)).toBeNull()
    expect(readInference({ other: {} })).toBeNull()
    expect(readInference({ ai_replies: { chance_to_win: 'high' } })).toEqual({ lift: null, ciLow: null, ciHigh: null, chance: null })
  })
})
