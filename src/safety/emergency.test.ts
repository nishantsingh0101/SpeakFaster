import { describe, it, expect } from 'vitest'
import { createEmergencyDetector, EMERGENCY_HOLD_MS, type EmergencyInput } from './emergency.ts'

function input(overrides: Partial<EmergencyInput> = {}): EmergencyInput {
  return {
    faceLost: false,
    projectedY: 0.5,
    blinkLeft: 0.05,
    blinkRight: 0.05,
    blinkClosedThreshold: 0.5,
    timestampMs: 0,
    ...overrides,
  }
}

function hold(
  d: ReturnType<typeof createEmergencyDetector>,
  fromMs: number,
  toMs: number,
  overrides: Partial<EmergencyInput>,
): number {
  let fired = 0
  for (let t = fromMs; t <= toMs; t += 33) {
    if (d.onFrame(input({ ...overrides, timestampMs: t })).fired) fired += 1
  }
  return fired
}

describe('emergency detector, look up', () => {
  it('fires once after looking up for the full hold', () => {
    const d = createEmergencyDetector('lookUp')
    expect(hold(d, 0, EMERGENCY_HOLD_MS.lookUp + 600, { projectedY: -0.3 })).toBe(1)
  })

  it('does not fire for a short look up', () => {
    const d = createEmergencyDetector('lookUp')
    expect(hold(d, 0, EMERGENCY_HOLD_MS.lookUp - 300, { projectedY: -0.3 })).toBe(0)
  })

  it('does not fire when closing the eyes (falling asleep)', () => {
    const d = createEmergencyDetector('lookUp')
    expect(hold(d, 0, 10_000, { blinkLeft: 1, blinkRight: 1 })).toBe(0)
  })

  it('re-arms only after the gesture is released', () => {
    const d = createEmergencyDetector('lookUp')
    hold(d, 0, 2500, { projectedY: -0.3 })
    expect(hold(d, 2533, 6000, { projectedY: -0.3 })).toBe(0)
    hold(d, 6033, 6100, { projectedY: 0.5 })
    expect(hold(d, 6133, 9000, { projectedY: -0.3 })).toBe(1)
  })

  it('ignores frames without a face', () => {
    const d = createEmergencyDetector('lookUp')
    expect(hold(d, 0, 5000, { faceLost: true, projectedY: -0.3 })).toBe(0)
  })
})

describe('emergency detector, eyes closed', () => {
  it('fires after the eyes stay closed for the hold', () => {
    const d = createEmergencyDetector('eyesClosed')
    expect(hold(d, 0, EMERGENCY_HOLD_MS.eyesClosed + 100, { blinkLeft: 0.95, blinkRight: 0.95 })).toBe(1)
  })

  it('never fires when switched off', () => {
    const d = createEmergencyDetector('off')
    expect(hold(d, 0, 10_000, { projectedY: -0.5, blinkLeft: 1, blinkRight: 1 })).toBe(0)
  })
})
