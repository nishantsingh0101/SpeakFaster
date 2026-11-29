import { followWithDeadband } from './pointer.ts'
import { describe, it, expect } from 'vitest'
import {
  OneEuroFilter,
  PointerEngine,
  mapToNormalisedCursor,
  projectPose,
  CALIBRATION_DOT_INSET,
  DEFAULT_CALIBRATION,
  type PointerCalibration,
} from './pointer.ts'
import type { RawInputFrame } from './faceTracking.ts'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeFrame(overrides: Partial<RawInputFrame> = {}): RawInputFrame {
  return {
    yaw: 0,
    pitch: 0,
    blinkLeft: 0,
    blinkRight: 0,
    faceLost: false,
    timestampMs: 0,
    ...overrides,
  }
}

const CAL: PointerCalibration = {
  yawLeft: -15,
  yawRight: 15,
  pitchTop: -10,
  pitchBottom: 10,
}

// ---------------------------------------------------------------------------
// OneEuroFilter tests
// ---------------------------------------------------------------------------

describe('OneEuroFilter', () => {
  it('returns the input on the first call', () => {
    const f = new OneEuroFilter()
    expect(f.filter(42, 0)).toBe(42)
  })

  it('converges to a constant input', () => {
    const f = new OneEuroFilter()
    let v = 0
    for (let t = 0; t < 2000; t += 16) {
      v = f.filter(10, t)
    }
    expect(Math.abs(v - 10)).toBeLessThan(0.1)
  })

  it('tracks a step input without over-smoothing (reaches 90% within 500 ms)', () => {
    const f = new OneEuroFilter()
    f.filter(0, 0)
    let v = 0
    for (let t = 16; t <= 500; t += 16) {
      v = f.filter(100, t)
    }
    expect(v).toBeGreaterThan(90)
  })

  it('suppresses small jitter (output variance < input variance)', () => {
    const f = new OneEuroFilter()
    const jitter = [0.1, -0.1, 0.12, -0.08, 0.09, -0.11, 0.1, -0.09]
    const outputs: number[] = []
    jitter.forEach((v, i) => {
      outputs.push(f.filter(v, i * 16))
    })
    const inVar = jitter.reduce((s, v) => s + v * v, 0) / jitter.length
    const outVar = outputs.reduce((s, v) => s + v * v, 0) / outputs.length
    expect(outVar).toBeLessThan(inVar)
  })

  it('resets state so the next call treats the value as fresh', () => {
    const f = new OneEuroFilter()
    f.filter(0, 0)
    f.filter(0, 16)
    f.reset()
    // After reset, the first call should return the value unchanged
    expect(f.filter(50, 100)).toBe(50)
  })
})

// ---------------------------------------------------------------------------
// mapToNormalisedCursor tests (calibration-driven direction)
// ---------------------------------------------------------------------------

describe('mapToNormalisedCursor', () => {
  it('maps the left dots to where the left dots were drawn', () => {
    const { x } = mapToNormalisedCursor(CAL.yawLeft, 0, CAL)
    expect(x).toBeCloseTo(CALIBRATION_DOT_INSET)
  })

  it('maps the right dots to where the right dots were drawn', () => {
    const { x } = mapToNormalisedCursor(CAL.yawRight, 0, CAL)
    expect(x).toBeCloseTo(1 - CALIBRATION_DOT_INSET)
  })

  it('maps the top dots to where the top dots were drawn', () => {
    const { y } = mapToNormalisedCursor(0, CAL.pitchTop, CAL)
    expect(y).toBeCloseTo(CALIBRATION_DOT_INSET)
  })

  it('maps the bottom dots to where the bottom dots were drawn', () => {
    const { y } = mapToNormalisedCursor(0, CAL.pitchBottom, CAL)
    expect(y).toBeCloseTo(1 - CALIBRATION_DOT_INSET)
  })

  it('projectPose keeps the overshoot beyond the screen edge', () => {
    const range = CAL.pitchBottom - CAL.pitchTop
    const { y } = projectPose(0, CAL.pitchTop - range, CAL)
    expect(y).toBeLessThan(0)
  })

  it('maps the centre to x=0.5, y=0.5', () => {
    const midYaw = (CAL.yawLeft + CAL.yawRight) / 2
    const midPitch = (CAL.pitchTop + CAL.pitchBottom) / 2
    const { x, y } = mapToNormalisedCursor(midYaw, midPitch, CAL)
    expect(x).toBeCloseTo(0.5)
    expect(y).toBeCloseTo(0.5)
  })

  it('clamps values beyond the calibrated range to [0, 1]', () => {
    const { x, y } = mapToNormalisedCursor(-100, 100, CAL)
    expect(x).toBe(0)
    expect(y).toBe(1)
  })

  it('handles inverted calibration (yawLeft > yawRight)', () => {
    const invertedCal: PointerCalibration = { ...CAL, yawLeft: 15, yawRight: -15 }
    // With inverted cal, yaw=15 is where the left dots were drawn
    const { x } = mapToNormalisedCursor(15, 0, invertedCal)
    expect(x).toBeCloseTo(CALIBRATION_DOT_INSET)
  })
})

// ---------------------------------------------------------------------------
// PointerEngine: dead zone
// ---------------------------------------------------------------------------

describe('PointerEngine dead zone', () => {
  it('holds cursor position when change is below the dead zone', () => {
    const engine = new PointerEngine(CAL)
    // Warm up the filter to settle near yaw=0, pitch=0
    for (let t = 0; t < 500; t += 16) {
      engine.processFrame(makeFrame({ yaw: 0, pitch: 0, timestampMs: t }))
    }
    const before = engine.getState()

    // Move by much less than 5% of range (range=30, 5%=1.5 deg; move 0.1 deg)
    engine.processFrame(makeFrame({ yaw: 0.1, pitch: 0, timestampMs: 500 }))
    const after = engine.getState()

    expect(after.x).toBeCloseTo(before.x, 3)
  })

  it('moves cursor when change exceeds the dead zone', () => {
    const engine = new PointerEngine(CAL)
    for (let t = 0; t < 500; t += 16) {
      engine.processFrame(makeFrame({ yaw: 0, pitch: 0, timestampMs: t }))
    }
    const before = engine.getState()

    // Send several frames at yaw=12 so the filter moves well past the 1.5-deg dead zone
    for (let t = 500; t <= 700; t += 16) {
      engine.processFrame(makeFrame({ yaw: 12, pitch: 0, timestampMs: t }))
    }
    const after = engine.getState()

    expect(after.x).not.toBeCloseTo(before.x, 1)
    expect(after.x).toBeGreaterThan(before.x)
  })
})

// ---------------------------------------------------------------------------
// PointerEngine: face-lost freeze
// ---------------------------------------------------------------------------

describe('PointerEngine face-lost', () => {
  it('sets frozen=true when face is lost', () => {
    const engine = new PointerEngine(CAL)
    engine.processFrame(makeFrame({ yaw: 5, pitch: 2, timestampMs: 0 }))
    const state = engine.processFrame(makeFrame({ faceLost: true, timestampMs: 50 }))
    expect(state.frozen).toBe(true)
  })

  it('holds cursor at last position when frozen', () => {
    const engine = new PointerEngine(CAL)
    // Position cursor away from centre
    for (let t = 0; t < 300; t += 16) {
      engine.processFrame(makeFrame({ yaw: 10, pitch: 5, timestampMs: t }))
    }
    const before = engine.getState()
    engine.processFrame(makeFrame({ faceLost: true, timestampMs: 300 }))
    const after = engine.getState()
    expect(after.x).toBeCloseTo(before.x, 3)
    expect(after.y).toBeCloseTo(before.y, 3)
  })

  it('unfreezes and resumes tracking when face is recovered', () => {
    const engine = new PointerEngine(CAL)
    engine.processFrame(makeFrame({ faceLost: true, timestampMs: 0 }))
    expect(engine.getState().frozen).toBe(true)

    // Large enough movement to exit dead zone immediately
    engine.processFrame(makeFrame({ yaw: 15, pitch: 10, timestampMs: 50 }))
    expect(engine.getState().frozen).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// PointerEngine: subscribe
// ---------------------------------------------------------------------------

describe('PointerEngine subscribe', () => {
  it('calls listener on each frame', () => {
    const engine = new PointerEngine(CAL)
    const calls: number[] = []
    engine.subscribe(() => calls.push(1))
    engine.processFrame(makeFrame({ timestampMs: 0 }))
    engine.processFrame(makeFrame({ timestampMs: 16 }))
    expect(calls.length).toBe(2)
  })

  it('unsubscribe stops calls', () => {
    const engine = new PointerEngine(CAL)
    const calls: number[] = []
    const unsub = engine.subscribe(() => calls.push(1))
    engine.processFrame(makeFrame({ timestampMs: 0 }))
    unsub()
    engine.processFrame(makeFrame({ timestampMs: 16 }))
    expect(calls.length).toBe(1)
  })
})

// ---------------------------------------------------------------------------
// DEFAULT_CALIBRATION sanity check
// ---------------------------------------------------------------------------

describe('DEFAULT_CALIBRATION', () => {
  it('maps zero pose to x=0.5, y=0.5', () => {
    const midYaw = (DEFAULT_CALIBRATION.yawLeft + DEFAULT_CALIBRATION.yawRight) / 2
    const midPitch = (DEFAULT_CALIBRATION.pitchTop + DEFAULT_CALIBRATION.pitchBottom) / 2
    const { x, y } = mapToNormalisedCursor(midYaw, midPitch, DEFAULT_CALIBRATION)
    expect(x).toBeCloseTo(0.5)
    expect(y).toBeCloseTo(0.5)
  })
})

describe('followWithDeadband', () => {
  it('holds inside the band', () => {
    expect(followWithDeadband(10, 10.5, 1)).toBe(10)
  })

  it('follows smoothly at the band edge instead of jumping', () => {
    expect(followWithDeadband(10, 13, 1)).toBe(12)
    expect(followWithDeadband(10, 7, 1)).toBe(8)
  })

  it('moves the cursor continuously during a slow head turn (no staircase)', () => {
    let held = 0
    const positions: number[] = []
    for (let target = 0; target <= 5; target += 0.1) {
      held = followWithDeadband(held, target, 0.5)
      positions.push(held)
    }
    const steps = positions.slice(1).map((p, i) => p - (positions[i] ?? 0))
    expect(Math.max(...steps)).toBeLessThan(0.15)
  })
})

