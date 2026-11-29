import { describe, it, expect } from 'vitest'
import {
  createDwellGesture,
  createLongBlinkGesture,
  createGlanceGesture,
  createGesture,
  stickyHover,
  LONG_BLINK_MAX_MS,
  STICKY_MARGIN_PX,
  type GestureInputState,
  type SelectionGesture,
} from './gestures.ts'

function frame(overrides: Partial<GestureInputState> = {}): GestureInputState {
  return {
    pointer: { x: 0.8, y: 0.8, frozen: false },
    blinkLeft: 0.05,
    blinkRight: 0.05,
    blinkClosedThreshold: 0.5,
    hoveredTileId: 'a',
    timestampMs: 0,
    ...overrides,
  }
}

/** Runs a gesture from fromMs to toMs at about 30 fps and returns the selected tile ids. */
function run(g: SelectionGesture, fromMs: number, toMs: number, overrides: Partial<GestureInputState> = {}): string[] {
  const picked: string[] = []
  for (let t = fromMs; t <= toMs; t += 33) {
    const out = g.onFrame(frame({ ...overrides, timestampMs: t }))
    if (out.event) picked.push(out.event.tileId)
  }
  return picked
}

describe('dwell gesture', () => {
  it('selects after the dwell time and reports rising progress', () => {
    const g = createDwellGesture(1000)
    expect(g.onFrame(frame({ timestampMs: 0 })).progress).toBe(0)
    expect(g.onFrame(frame({ timestampMs: 500 })).progress).toBeCloseTo(0.5)
    expect(run(g, 533, 1100)).toEqual(['a'])
  })

  it('restarts the timer when the cursor moves to another tile', () => {
    const g = createDwellGesture(1000)
    run(g, 0, 800)
    expect(run(g, 833, 1500, { hoveredTileId: 'b' })).toEqual([])
  })

  it('never selects while the pointer is frozen (face lost)', () => {
    const g = createDwellGesture(1000)
    expect(run(g, 0, 3000, { pointer: { x: 0.8, y: 0.8, frozen: true } })).toEqual([])
  })

  it('never selects again while the pointer rests on the same tile', () => {
    const g = createDwellGesture(1000)
    expect(run(g, 0, 20_000)).toEqual(['a'])
  })

  it('allows the same tile again right away after the cursor leaves and returns', () => {
    const g = createDwellGesture(1000)
    run(g, 0, 1000)
    run(g, 1033, 1100, { hoveredTileId: null })
    expect(run(g, 1133, 2200)).toEqual(['a'])
  })
})

describe('long blink gesture', () => {
  const closed = { blinkLeft: 0.9, blinkRight: 0.9 }

  it('selects on reopening after a long enough closure', () => {
    const g = createLongBlinkGesture(400)
    run(g, 0, 300)
    run(g, 333, 900, closed)
    expect(run(g, 933, 966)).toEqual(['a'])
  })

  it('never selects on a natural blink', () => {
    const g = createLongBlinkGesture(400)
    run(g, 0, 300)
    run(g, 333, 500, closed)
    expect(run(g, 533, 900)).toEqual([])
  })

  it('selects the tile that was hovered when the eyes began to close', () => {
    const g = createLongBlinkGesture(400)
    run(g, 0, 300, { hoveredTileId: 'yes' })
    // The head dips during the blink and the cursor drifts onto another tile.
    run(g, 333, 900, { ...closed, hoveredTileId: 'no' })
    expect(run(g, 933, 966, { hoveredTileId: 'no' })).toEqual(['yes'])
  })

  it('leaves very long closures to the emergency detector', () => {
    const g = createLongBlinkGesture(400)
    run(g, 0, 300)
    run(g, 333, 333 + LONG_BLINK_MAX_MS + 500, closed)
    expect(run(g, 3000, 3100)).toEqual([])
  })

  it('needs both eyes closed', () => {
    const g = createLongBlinkGesture(400)
    run(g, 0, 300)
    run(g, 333, 900, { blinkLeft: 0.9, blinkRight: 0.1 })
    expect(run(g, 933, 966)).toEqual([])
  })

  it('respects a raised threshold for droopy eyelids', () => {
    const g = createLongBlinkGesture(400)
    const droopy = { blinkLeft: 0.6, blinkRight: 0.6, blinkClosedThreshold: 0.8 }
    expect(run(g, 0, 2000, droopy)).toEqual([])
  })
})

describe('glance gesture', () => {
  it('selects a quadrant tile after a short hold', () => {
    const g = createGlanceGesture(600)
    expect(run(g, 0, 700, { pointer: { x: 0.9, y: 0.1, frozen: false }, hoveredTileId: 'tr' })).toEqual(['tr'])
  })

  it('treats the centre as a resting area', () => {
    const g = createGlanceGesture(600)
    expect(run(g, 0, 3000, { pointer: { x: 0.52, y: 0.49, frozen: false }, hoveredTileId: 'tl' })).toEqual([])
  })
})

describe('createGesture', () => {
  it('builds every mode from the factory map', () => {
    for (const mode of ['dwell', 'longBlink', 'glance', 'switch'] as const) {
      expect(createGesture(mode).mode).toBe(mode)
    }
  })

  it('switch mode never selects from head frames', () => {
    expect(run(createGesture('switch'), 0, 5000)).toEqual([])
  })
})

describe('stickyHover', () => {
  const rect = { left: 100, top: 100, right: 300, bottom: 250 }

  it('keeps the current tile while the cursor is just outside its edge', () => {
    expect(stickyHover(null, 'a', rect, 300 + STICKY_MARGIN_PX - 1, 200)).toBe('a')
  })

  it('lets go once the cursor is clearly outside', () => {
    expect(stickyHover('b', 'a', rect, 300 + STICKY_MARGIN_PX + 40, 200)).toBe('b')
  })

  it('passes the raw tile through when nothing is hovered yet', () => {
    expect(stickyHover('b', null, null, 10, 10)).toBe('b')
  })
})
