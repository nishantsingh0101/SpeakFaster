import { describe, expect, it } from 'vitest'
import { answer, mulberry32, shuffled, SPEEDS, type Person, type ReplySet } from './simModel.ts'

const person: Person = { wps: 4, point: 1, letter: 2, settle: 0.2 }
const never = (): number => 0.99
const always = (): number => 0

describe('answer', () => {
  it('reads only up to the matching reply, then points and dwells', () => {
    const set: ReplySet = { replies: ['Yes please', 'No thank you', 'Later'], match: 2, waitSeconds: 0 }
    const r = answer(set, 'No', never, person)
    // 2 + 3 words at 4 words a second, then 1 s pointing and the dwell.
    expect(r.seconds).toBeCloseTo(5 / 4 + 1 + SPEEDS.dwell)
    expect(r).toMatchObject({ meant: 1, spelled: 0 })
  })

  it('adds the wait for AI replies to the answer time', () => {
    const set: ReplySet = { replies: ['Yes'], match: 1, waitSeconds: 1.5 }
    expect(answer(set, 'Yes', never, person).seconds).toBeCloseTo(1.5 + 1 / 4 + 1 + SPEEDS.dwell)
  })

  it('settles for a near miss without saying what was meant', () => {
    const set: ReplySet = { replies: ['Yes', 'No'], match: 0, waitSeconds: 0 }
    expect(answer(set, 'Yes, after dinner.', always, person)).toMatchObject({ meant: 0, spelled: 0 })
  })

  it('spells letter by letter when nothing fits, which is much slower', () => {
    const set: ReplySet = { replies: ['Yes', 'No'], match: 0, waitSeconds: 0 }
    const spelled = answer(set, 'Yes, after dinner.', never, person)
    const picked = answer({ ...set, match: 1 }, 'Yes', never, person)
    expect(spelled).toMatchObject({ meant: 1, spelled: 1 })
    // 15 letters at 2 s each, with prediction, plus one more choice.
    expect(spelled.seconds - picked.seconds).toBeGreaterThan(15 * 2 * SPEEDS.prediction)
  })
})

describe('helpers', () => {
  it('mulberry32 is deterministic per seed', () => {
    expect(mulberry32(7)()).toBe(mulberry32(7)())
    expect(mulberry32(7)()).not.toBe(mulberry32(8)())
  })

  it('shuffled keeps every item and leaves the input alone', () => {
    const input = [1, 2, 3, 4, 5]
    const out = shuffled(input, mulberry32(3))
    expect([...out].sort()).toEqual(input)
    expect(input).toEqual([1, 2, 3, 4, 5])
  })
})
