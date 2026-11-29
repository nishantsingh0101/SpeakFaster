/**
 * emergency.ts
 * Detects the emergency gesture. Pure logic, no network, no React, so the
 * alarm path can never be broken by the suggestion pipeline (structure.md).
 *
 * Default trigger is "look up and hold": a sleeping person closes their eyes
 * and their head drops, so "eyes closed" can raise false alarms at night.
 * "Eyes closed" is still offered for speakers who cannot lift their head.
 */

export type EmergencyTrigger = 'lookUp' | 'eyesClosed' | 'off'

export interface EmergencyInput {
  faceLost: boolean
  /** Unclamped vertical pointer position: below 0 means above the top edge. */
  projectedY: number
  blinkLeft: number
  blinkRight: number
  blinkClosedThreshold: number
  timestampMs: number
}

export interface EmergencyFrame {
  /** 0..1 progress toward triggering, for a visible warning ring. */
  progress: number
  fired: boolean
}

export const EMERGENCY_HOLD_MS: Record<Exclude<EmergencyTrigger, 'off'>, number> = {
  lookUp: 2000,
  eyesClosed: 3000,
}

/** How far above the top edge the head must point to count as "looking up". */
export const LOOK_UP_Y = -0.08

/** Progress is only shown after this share of the hold, so normal movement never flashes a warning. */
const SHOW_PROGRESS_AFTER = 0.25

export interface EmergencyDetector {
  onFrame(input: EmergencyInput): EmergencyFrame
  setTrigger(trigger: EmergencyTrigger): void
  reset(): void
}

export function createEmergencyDetector(initial: EmergencyTrigger = 'lookUp'): EmergencyDetector {
  let trigger = initial
  let sinceMs: number | null = null
  // After firing, the gesture must be released before it can fire again.
  let armed = true

  function active(input: EmergencyInput): boolean {
    if (input.faceLost || trigger === 'off') return false
    if (trigger === 'lookUp') return input.projectedY < LOOK_UP_Y
    return input.blinkLeft > input.blinkClosedThreshold && input.blinkRight > input.blinkClosedThreshold
  }

  return {
    onFrame(input) {
      if (!active(input)) {
        sinceMs = null
        armed = true
        return { progress: 0, fired: false }
      }
      if (!armed || trigger === 'off') return { progress: 0, fired: false }
      if (sinceMs === null) sinceMs = input.timestampMs

      const hold = EMERGENCY_HOLD_MS[trigger]
      const ratio = Math.min(1, (input.timestampMs - sinceMs) / hold)
      if (ratio >= 1) {
        armed = false
        sinceMs = null
        return { progress: 1, fired: true }
      }
      return { progress: ratio < SHOW_PROGRESS_AFTER ? 0 : ratio, fired: false }
    },
    setTrigger(next) {
      trigger = next
      sinceMs = null
      armed = true
    },
    reset() {
      sinceMs = null
      armed = true
    },
  }
}
