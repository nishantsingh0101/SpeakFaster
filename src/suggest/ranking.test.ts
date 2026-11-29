import { describe, it, expect } from 'vitest'
import { classify, rankOffline, tokenize, SUGGESTION_COUNT, type RankContext } from './ranking.ts'
import { PHRASES } from './phrases.ts'
import { completeWord, predictWords } from './predict.ts'

function ctx(heard: string, overrides: Partial<RankContext> = {}): RankContext {
  return { heard, language: 'en', usage: {}, personal: [], ...overrides }
}

describe('classify', () => {
  it.each([
    ['Do you want the window open?', 'yesNo'],
    ['Are you comfortable?', 'yesNo'],
    ['क्या आपको पानी चाहिए?', 'yesNo'],
    ['How are you feeling today?', 'howFeel'],
    ['आप कैसे हो?', 'howFeel'],
    ['Good morning!', 'greeting'],
    ["I'm going now, bye", 'farewell'],
    ['Thank you for waiting', 'thanks'],
    ['What should we cook tonight?', 'open'],
    ['', 'none'],
  ])('%s -> %s', (text, kind) => {
    expect(classify(text)).toBe(kind)
  })
})

describe('rankOffline', () => {
  it('always returns exactly four distinct replies', () => {
    for (const heard of ['', 'Do you want tea?', 'random words here', 'How are you?']) {
      const out = rankOffline(ctx(heard))
      expect(out).toHaveLength(SUGGESTION_COUNT)
      expect(new Set(out.map((s) => s.text)).size).toBe(SUGGESTION_COUNT)
    }
  })

  it('offers both a yes and a no for a yes/no question, matched to the topic', () => {
    const ids = rankOffline(ctx('Do you want the window open?')).map((s) => s.id)
    expect(ids).toContain('window-open')
    expect(ids).toContain('window-closed')
  })

  it('brings up feelings for "how are you"', () => {
    const out = rankOffline(ctx('How are you feeling today?'))
    const kinds = out.map((s) => PHRASES.find((p) => p.id === s.id)?.kind)
    expect(kinds.filter((k) => k === 'feeling').length).toBeGreaterThanOrEqual(2)
  })

  it('matches topics in Hindi', () => {
    const ids = rankOffline(ctx('क्या आपको पानी चाहिए?', { language: 'hi' })).map((s) => s.id)
    expect(ids).toContain('water')
  })

  it('returns Hindi text when the language is Hindi', () => {
    const out = rankOffline(ctx('Do you want some water?', { language: 'hi' }))
    expect(out.some((s) => /[ऀ-ॿ]/.test(s.text))).toBe(true)
  })

  it('includes a matching personal phrase', () => {
    const out = rankOffline(ctx('Shall we watch the cricket?', { personal: ['Put on the cricket, India is batting!'] }))
    expect(out.some((s) => s.source === 'personal')).toBe(true)
  })

  it('lets often used replies rise', () => {
    const used = rankOffline(ctx('What do you think?', { usage: { 'tell-more': 40 } })).map((s) => s.id)
    expect(used).toContain('tell-more')
  })
})

describe('tokenize', () => {
  it('keeps Devanagari words whole', () => {
    expect(tokenize('क्या आपको पानी चाहिए?')).toEqual(['क्या', 'आपको', 'पानी', 'चाहिए'])
  })
})

describe('word prediction', () => {
  it('predicts words from the partial word', () => {
    expect(predictWords('i want wa')).toContain('water')
  })

  it("puts the speaker's own words first", () => {
    expect(predictWords('call as', ['Asha', 'Ashok'])[0]).toBe('asha')
  })

  it('predicts nothing after a space', () => {
    expect(predictWords('water ')).toEqual([])
  })

  it('completes the partial word', () => {
    expect(completeWord('i want wa', 'water')).toBe('i want water ')
  })
})
