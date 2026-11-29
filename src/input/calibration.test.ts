import { describe, it, expect } from 'vitest'
import {
  computePointerCalibration,
  computeBlinkCalibration,
  assembleCalibrationData,
  isPoseStable,
  median,
  createBlinkObserver,
  isFarFromCentre,
  isCalibrationUsable,
  computePositioningHint,
  MIN_FACE_WIDTH_FRACTION,
  MIN_BRIGHTNESS,
  MAX_CLOSED_THRESHOLD,
  DEFAULT_BLINK_CLOSED_THRESHOLD,
  DEFAULT_LONG_BLINK_HOLD_MS,
  type DotPoses,
  type BlinkObservation,
  type PoseSample,
} from './calibration.ts'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeDots(overrides: Partial<DotPoses> = {}): DotPoses {
  return {
    centre:      { yaw:  0, pitch:  0 },
    topLeft:     { yaw: -12, pitch: -8 },
    topRight:    { yaw:  12, pitch: -8 },
    bottomLeft:  { yaw: -12, pitch:  8 },
    bottomRight: { yaw:  12, pitch:  8 },
    ...overrides,
  }
}

// ---------------------------------------------------------------------------
// median
// ---------------------------------------------------------------------------

describe('median', () => {
  it('returns 0 for empty array', () => {
    expect(median([])).toBe(0)
  })

  it('returns the single value', () => {
    expect(median([7])).toBe(7)
  })

  it('returns middle value for odd-length sorted array', () => {
    expect(median([1, 3, 5])).toBe(3)
  })

  it('returns middle value for odd-length unsorted array', () => {
    expect(median([5, 1, 3])).toBe(3)
  })

  it('returns average of two middle values for even-length array', () => {
    expect(median([2, 4, 6, 8])).toBe(5)
  })
})

// ---------------------------------------------------------------------------
// computePointerCalibration
// ---------------------------------------------------------------------------

describe('computePointerCalibration', () => {
  it('computes yawLeft as mean of topLeft and bottomLeft yaw', () => {
    const dots = makeDots()
    const cal = computePointerCalibration(dots)
    expect(cal.yawLeft).toBeCloseTo((-12 + -12) / 2)
  })

  it('computes yawRight as mean of topRight and bottomRight yaw', () => {
    const dots = makeDots()
    const cal = computePointerCalibration(dots)
    expect(cal.yawRight).toBeCloseTo((12 + 12) / 2)
  })

  it('computes pitchTop as mean of topLeft and topRight pitch', () => {
    const dots = makeDots()
    const cal = computePointerCalibration(dots)
    expect(cal.pitchTop).toBeCloseTo((-8 + -8) / 2)
  })

  it('computes pitchBottom as mean of bottomLeft and bottomRight pitch', () => {
    const dots = makeDots()
    const cal = computePointerCalibration(dots)
    expect(cal.pitchBottom).toBeCloseTo((8 + 8) / 2)
  })

  it('handles asymmetric dots (speaker tilts head)', () => {
    const dots = makeDots({
      topLeft:    { yaw: -10, pitch: -6 },
      bottomLeft: { yaw: -14, pitch:  6 },
      topRight:   { yaw:  11, pitch: -7 },
      bottomRight:{ yaw:  13, pitch:  9 },
    })
    const cal = computePointerCalibration(dots)
    expect(cal.yawLeft).toBeCloseTo((-10 + -14) / 2)
    expect(cal.yawRight).toBeCloseTo((11 + 13) / 2)
    expect(cal.pitchTop).toBeCloseTo((-6 + -7) / 2)
    expect(cal.pitchBottom).toBeCloseTo((6 + 9) / 2)
  })

  it('works with an inverted sign convention (matrix signs flipped)', () => {
    // If yaw is flipped, left dots have positive yaw. Mapping still works
    // because the formula uses the actual recorded values.
    const dots = makeDots({
      topLeft:     { yaw:  12, pitch: -8 },
      topRight:    { yaw: -12, pitch: -8 },
      bottomLeft:  { yaw:  12, pitch:  8 },
      bottomRight: { yaw: -12, pitch:  8 },
    })
    const cal = computePointerCalibration(dots)
    expect(cal.yawLeft).toBeCloseTo(12)
    expect(cal.yawRight).toBeCloseTo(-12)
    // Cursor mapping still works because pointer.ts uses cal.yawLeft/yawRight
  })
})

// ---------------------------------------------------------------------------
// computeBlinkCalibration
// ---------------------------------------------------------------------------

describe('computeBlinkCalibration: enough blinks', () => {
  const blinks: BlinkObservation[] = [
    { durationMs: 120 },
    { durationMs: 140 },
    { durationMs: 130 },
  ]
  const openScores = [0.08, 0.1, 0.09]

  it('sets naturalBlinkDurationMs to median of observed blinks', () => {
    const result = computeBlinkCalibration(blinks, openScores)
    expect(result.naturalBlinkDurationMs).toBeCloseTo(130)
  })

  it('sets longBlinkThresholdMs to max(400, 2 * median)', () => {
    const result = computeBlinkCalibration(blinks, openScores)
    expect(result.longBlinkThresholdMs).toBe(400) // max(400, 260)
  })

  it('sets longBlinkThresholdMs to 2x median when it exceeds 400', () => {
    const longBlinks: BlinkObservation[] = [
      { durationMs: 220 },
      { durationMs: 230 },
      { durationMs: 210 },
    ]
    const result = computeBlinkCalibration(longBlinks, openScores)
    expect(result.longBlinkThresholdMs).toBe(2 * 220)
  })

  it('sets openEyeBaseline to mean of open scores', () => {
    const result = computeBlinkCalibration(blinks, openScores)
    expect(result.openEyeBaseline).toBeCloseTo((0.08 + 0.1 + 0.09) / 3)
  })

  it('sets blinkClosedThreshold to midpoint between baseline and 1.0', () => {
    const result = computeBlinkCalibration(blinks, openScores)
    const baseline = result.openEyeBaseline
    expect(result.blinkClosedThreshold).toBeCloseTo(baseline + (1 - baseline) * 0.5)
  })

  it('handles droopy eyelid (high open baseline)', () => {
    const droopyScores = [0.4, 0.42, 0.38]
    const result = computeBlinkCalibration(blinks, droopyScores)
    const baseline = result.openEyeBaseline
    expect(baseline).toBeGreaterThan(0.35)
    // Closed threshold is above the droopy baseline
    expect(result.blinkClosedThreshold).toBeGreaterThan(baseline)
    expect(result.blinkClosedThreshold).toBeLessThan(1)
  })
})

describe('computeBlinkCalibration: fewer than 3 blinks (safe defaults)', () => {
  it('uses defaults when 0 blinks observed', () => {
    const result = computeBlinkCalibration([], [])
    expect(result.longBlinkThresholdMs).toBe(DEFAULT_LONG_BLINK_HOLD_MS)
    expect(result.blinkClosedThreshold).toBe(DEFAULT_BLINK_CLOSED_THRESHOLD)
  })

  it('uses the default hold when only 2 blinks observed, but the threshold still follows the baseline', () => {
    const result = computeBlinkCalibration(
      [{ durationMs: 100 }, { durationMs: 110 }],
      [0.05],
    )
    expect(result.longBlinkThresholdMs).toBe(DEFAULT_LONG_BLINK_HOLD_MS)
    expect(result.blinkClosedThreshold).toBeCloseTo(0.525)
  })

  it('keeps a droopy eyelid from reading as closed even with no blinks seen', () => {
    const result = computeBlinkCalibration([], [0.6, 0.6, 0.62])
    expect(result.blinkClosedThreshold).toBeGreaterThan(0.6)
    expect(result.blinkClosedThreshold).toBeLessThanOrEqual(MAX_CLOSED_THRESHOLD)
  })

  it('uses the median baseline so blink frames in the samples do not inflate it', () => {
    const result = computeBlinkCalibration([], [0.05, 0.05, 0.05, 0.05, 0.95])
    expect(result.openEyeBaseline).toBeCloseTo(0.05)
  })
})

describe('createBlinkObserver', () => {
  function feed(observer: ReturnType<typeof createBlinkObserver>, score: number, from: number, to: number): void {
    for (let t = from; t < to; t += 33) observer.onFrame(score, score, t)
  }

  it('records a natural blink against a droopy open baseline', () => {
    const observer = createBlinkObserver()
    feed(observer, 0.55, 0, 2000) // droopy but open
    feed(observer, 0.98, 2000, 2200) // blink
    feed(observer, 0.55, 2200, 2600)
    expect(observer.getBlinks()).toHaveLength(1)
  })

  it('ignores eyes resting closed for several seconds', () => {
    const observer = createBlinkObserver()
    feed(observer, 0.05, 0, 1000)
    feed(observer, 0.98, 1000, 4000)
    feed(observer, 0.05, 4000, 4300)
    expect(observer.getBlinks()).toHaveLength(0)
  })
})

describe('calibration guards', () => {
  it('rejects a corner dot recorded without moving away from the centre', () => {
    expect(isFarFromCentre({ yaw: 0.5, pitch: 0.4 }, { yaw: 0, pitch: 0 })).toBe(false)
    expect(isFarFromCentre({ yaw: 8, pitch: -5 }, { yaw: 0, pitch: 0 })).toBe(true)
  })

  it('flags a calibration with too little head movement as unusable', () => {
    expect(isCalibrationUsable({ yawLeft: -1, yawRight: 1, pitchTop: -1, pitchBottom: 1 })).toBe(false)
    expect(isCalibrationUsable({ yawLeft: -12, yawRight: 12, pitchTop: -8, pitchBottom: 8 })).toBe(true)
  })

  it('accepts an inverted sign convention as long as the range is big enough', () => {
    expect(isCalibrationUsable({ yawLeft: 12, yawRight: -12, pitchTop: 8, pitchBottom: -8 })).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// isPoseStable
// ---------------------------------------------------------------------------

describe('isPoseStable', () => {
  it('returns false when fewer than 3 samples', () => {
    expect(isPoseStable([{ yaw: 0, pitch: 0 }], 1000, 1, 100)).toBe(false)
  })

  it('returns true when recent samples are stable', () => {
    const samples: PoseSample[] = Array.from({ length: 15 }, () => ({
      yaw: 0 + Math.random() * 0.1,
      pitch: 0 + Math.random() * 0.1,
    }))
    expect(isPoseStable(samples, 1000, 1, 100)).toBe(true)
  })

  it('returns false when samples have high variance', () => {
    const samples: PoseSample[] = Array.from({ length: 15 }, (_, i) => ({
      yaw: i % 2 === 0 ? -10 : 10,
      pitch: 0,
    }))
    expect(isPoseStable(samples, 1000, 1, 100)).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// createBlinkObserver
// ---------------------------------------------------------------------------

/** The observer learns the open eye baseline for about half a second before detecting. */
function warmUp(obs: ReturnType<typeof createBlinkObserver>): void {
  for (let t = 0; t < 1000; t += 33) obs.onFrame(0.1, 0.1, t)
}

describe('createBlinkObserver', () => {
  it('records a blink when both eyes close then open', () => {
    const obs = createBlinkObserver()
    warmUp(obs)
    obs.onFrame(0.1, 0.1, 1000)
    obs.onFrame(0.8, 0.8, 1100)  // close
    obs.onFrame(0.8, 0.8, 1200)
    obs.onFrame(0.1, 0.1, 1300)  // open → blink of 200ms
    expect(obs.getBlinks()).toHaveLength(1)
    expect(obs.getBlinks()[0]?.durationMs).toBe(200)
  })

  it('does not record a blink when only one eye closes', () => {
    const obs = createBlinkObserver()
    obs.onFrame(0.8, 0.1, 0)   // only left closes
    obs.onFrame(0.1, 0.1, 100)
    expect(obs.getBlinks()).toHaveLength(0)
  })

  it('records multiple blinks in sequence', () => {
    const obs = createBlinkObserver()
    warmUp(obs)
    // Blink 1
    obs.onFrame(0.8, 0.8, 1000)
    obs.onFrame(0.1, 0.1, 1150)
    // Blink 2
    obs.onFrame(0.8, 0.8, 1300)
    obs.onFrame(0.1, 0.1, 1450)
    expect(obs.getBlinks()).toHaveLength(2)
  })

  it('resets state correctly', () => {
    const obs = createBlinkObserver()
    obs.onFrame(0.8, 0.8, 0)
    obs.onFrame(0.1, 0.1, 100)
    obs.reset()
    expect(obs.getBlinks()).toHaveLength(0)
  })
})

describe('assembleCalibrationData', () => {
  it('stores centre dot as neutral pose', () => {
    const dots = makeDots({ centre: { yaw: 2, pitch: -1 } })
    const data = assembleCalibrationData(dots, [], [])
    expect(data.neutralYaw).toBeCloseTo(2)
    expect(data.neutralPitch).toBeCloseTo(-1)
  })

  it('populates pointer calibration from the dot poses', () => {
    const dots = makeDots()
    const data = assembleCalibrationData(dots, [], [])
    expect(data.pointer.yawLeft).toBeCloseTo(-12)
    expect(data.pointer.yawRight).toBeCloseTo(12)
  })

  it('uses defaults when blinks are insufficient', () => {
    const data = assembleCalibrationData(makeDots(), [], [])
    expect(data.longBlinkThresholdMs).toBe(DEFAULT_LONG_BLINK_HOLD_MS)
    expect(data.blinkClosedThreshold).toBe(DEFAULT_BLINK_CLOSED_THRESHOLD)
  })
})

// ---------------------------------------------------------------------------
// computePositioningHint (R5.0)
// ---------------------------------------------------------------------------

describe('computePositioningHint', () => {
  const ok = { faceLost: false, faceWidthFraction: MIN_FACE_WIDTH_FRACTION + 0.1, brightness: MIN_BRIGHTNESS + 0.1 }

  it('returns "Face the screen" when face is lost', () => {
    expect(computePositioningHint(true, 0.5, 0.5)).toBe('Face the screen')
  })

  it('returns "Move a little closer" when face is too small', () => {
    expect(computePositioningHint(false, MIN_FACE_WIDTH_FRACTION - 0.01, 0.5)).toMatch(/closer/i)
  })

  it('returns "More light please" when brightness is below threshold', () => {
    expect(computePositioningHint(false, ok.faceWidthFraction, MIN_BRIGHTNESS - 0.01)).toMatch(/light/i)
  })

  it('returns a ready message when everything is fine', () => {
    expect(computePositioningHint(false, ok.faceWidthFraction, ok.brightness)).toMatch(/ready/i)
  })

  it('prioritises face-lost over small face', () => {
    expect(computePositioningHint(true, MIN_FACE_WIDTH_FRACTION - 0.1, 0.5)).toBe('Face the screen')
  })

  it('prioritises small face over low brightness', () => {
    expect(computePositioningHint(false, MIN_FACE_WIDTH_FRACTION - 0.1, MIN_BRIGHTNESS - 0.1)).toMatch(/closer/i)
  })
})
