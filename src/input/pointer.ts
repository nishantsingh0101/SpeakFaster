/**
 * pointer.ts
 * One Euro filter + dead zone + calibration-driven cursor mapping.
 *
 * Cursor mapping (from design.md "Pose to cursor mapping"):
 *   x = (yaw   - yawLeft)   / (yawRight   - yawLeft)
 *   y = (pitch - pitchTop)  / (pitchBottom - pitchTop)
 *   Both clamped to [0, 1].
 *
 * yawLeft / yawRight are the means of the two left and two right calibration
 * dots. pitchTop / pitchBottom are the means of the two top and two bottom
 * dots. This way, if the matrix sign convention is ever wrong, calibration
 * still maps "head toward the right dots" to "cursor right".
 */

import type { RawInputFrame } from './faceTracking.ts'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface PointerState {
  x: number       // normalised 0.0 to 1.0
  y: number       // normalised 0.0 to 1.0
  frozen: boolean // true when faceLost
}

/** Subset of CalibrationData that pointer.ts needs. Full shape lives in calibration.ts. */
export interface PointerCalibration {
  /** Mean yaw of the two LEFT calibration dots (top-left, bottom-left). */
  yawLeft: number
  /** Mean yaw of the two RIGHT calibration dots (top-right, bottom-right). */
  yawRight: number
  /** Mean pitch of the two TOP calibration dots (top-left, top-right). */
  pitchTop: number
  /** Mean pitch of the two BOTTOM calibration dots (bottom-left, bottom-right). */
  pitchBottom: number
}

// ---------------------------------------------------------------------------
// Default calibration: used before the user has calibrated.
// Values are typical at ~60 cm from a laptop webcam; override via calibration.
// ---------------------------------------------------------------------------
export const DEFAULT_CALIBRATION: PointerCalibration = {
  yawLeft: -15,
  yawRight: 15,
  pitchTop: -10,
  pitchBottom: 10,
}

// ---------------------------------------------------------------------------
// Dead zone
// ---------------------------------------------------------------------------

/**
 * Dead zone as a fraction of the calibrated range. Small on purpose: the One
 * Euro filter already removes jitter, this only absorbs slow tremor and
 * breathing. A bigger band would leave the cursor visibly behind the head.
 */
export const DEAD_ZONE_FRACTION = 0.03

function deadZoneSize(cal: PointerCalibration): { yaw: number; pitch: number } {
  return {
    yaw: Math.abs(cal.yawRight - cal.yawLeft) * DEAD_ZONE_FRACTION,
    pitch: Math.abs(cal.pitchBottom - cal.pitchTop) * DEAD_ZONE_FRACTION,
  }
}

/**
 * Backlash style dead band: the held value only moves once the target leaves
 * the band, and then it follows smoothly at the band's edge. A plain "hold
 * until the change is big enough" rule makes the cursor jump in steps.
 */
export function followWithDeadband(held: number, target: number, band: number): number {
  const delta = target - held
  if (Math.abs(delta) <= band) return held
  return target - Math.sign(delta) * band
}

// ---------------------------------------------------------------------------
// One Euro Filter
// ---------------------------------------------------------------------------

export const ONE_EURO_DEFAULTS = {
  minCutoff: 1.0,   // lower reduces jitter at rest; too low causes lag
  // Our signal is in degrees (head speed about 20 to 100 deg/s), not pixels, so
  // beta is larger than the classic 0.007 for pixel input. 0.05 lifts the
  // cutoff to about 2 to 6 Hz while moving: steady at rest, little lag in motion.
  beta: 0.05,       // higher reduces lag during fast movement
  dCutoff: 1.0,     // smoothing on the speed signal; leave at 1.0
} as const

export class OneEuroFilter {
  private readonly minCutoff: number
  private readonly beta: number
  private readonly dCutoff: number

  private prevValue: number | null = null
  private prevDerivative: number = 0
  private prevTimestampMs: number | null = null

  constructor(
    minCutoff = ONE_EURO_DEFAULTS.minCutoff,
    beta = ONE_EURO_DEFAULTS.beta,
    dCutoff = ONE_EURO_DEFAULTS.dCutoff,
  ) {
    this.minCutoff = minCutoff
    this.beta = beta
    this.dCutoff = dCutoff
  }

  reset(): void {
    this.prevValue = null
    this.prevDerivative = 0
    this.prevTimestampMs = null
  }

  filter(value: number, timestampMs: number): number {
    if (this.prevValue === null || this.prevTimestampMs === null) {
      this.prevValue = value
      this.prevTimestampMs = timestampMs
      return value
    }

    const dt = Math.max((timestampMs - this.prevTimestampMs) / 1000, 1e-6) // seconds

    // Derivative estimate (low-pass filtered)
    const rawDerivative = (value - this.prevValue) / dt
    const alphaD = this.alpha(dt, this.dCutoff)
    const derivative = alphaD * rawDerivative + (1 - alphaD) * this.prevDerivative

    // Adaptive cutoff: higher speed -> higher cutoff -> less lag
    const cutoff = this.minCutoff + this.beta * Math.abs(derivative)
    const alphaV = this.alpha(dt, cutoff)
    const filtered = alphaV * value + (1 - alphaV) * this.prevValue

    this.prevDerivative = derivative
    this.prevValue = filtered
    this.prevTimestampMs = timestampMs

    return filtered
  }

  private alpha(dt: number, cutoff: number): number {
    const tau = 1 / (2 * Math.PI * cutoff)
    return 1 / (1 + tau / dt)
  }
}

// ---------------------------------------------------------------------------
// Cursor mapping
// ---------------------------------------------------------------------------

/**
 * Maps filtered yaw and pitch to a normalised cursor position using the
 * calibration-defined direction: "head toward right dots → cursor right".
 */
/**
 * The calibration dots sit this far in from each screen edge, so the pose
 * recorded at a left dot means "x = 0.15", not "x = 0". Shared with the
 * calibration screen so the two can never drift apart.
 */
export const CALIBRATION_DOT_INSET = 0.15

/**
 * Unclamped projection of a pose onto the screen (0..1 inside, beyond it
 * outside). The emergency "look up and hold" gesture needs the overshoot.
 */
export function projectPose(
  yaw: number,
  pitch: number,
  cal: PointerCalibration,
): { x: number; y: number } {
  const span = 1 - 2 * CALIBRATION_DOT_INSET
  const rangeX = cal.yawRight - cal.yawLeft
  const rangeY = cal.pitchBottom - cal.pitchTop
  const fx = rangeX === 0 ? 0.5 : (yaw - cal.yawLeft) / rangeX
  const fy = rangeY === 0 ? 0.5 : (pitch - cal.pitchTop) / rangeY
  return {
    x: CALIBRATION_DOT_INSET + fx * span,
    y: CALIBRATION_DOT_INSET + fy * span,
  }
}

export function mapToNormalisedCursor(
  yaw: number,
  pitch: number,
  cal: PointerCalibration,
): { x: number; y: number } {
  const { x, y } = projectPose(yaw, pitch, cal)
  return {
    x: Math.max(0, Math.min(1, x)),
    y: Math.max(0, Math.min(1, y)),
  }
}

// ---------------------------------------------------------------------------
// Pointer engine (subscribe store, lives outside React)
// ---------------------------------------------------------------------------

type Listener = (state: PointerState) => void

export class PointerEngine {
  private readonly filterYaw: OneEuroFilter
  private readonly filterPitch: OneEuroFilter
  private calibration: PointerCalibration
  private listeners: Set<Listener> = new Set()
  private state: PointerState = { x: 0.5, y: 0.5, frozen: false }
  private lastYaw: number | null = null
  private lastPitch: number | null = null

  constructor(calibration: PointerCalibration = DEFAULT_CALIBRATION) {
    this.calibration = calibration
    this.filterYaw = new OneEuroFilter()
    this.filterPitch = new OneEuroFilter()
  }

  updateCalibration(cal: PointerCalibration): void {
    this.calibration = cal
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn)
    return () => { this.listeners.delete(fn) }
  }

  getState(): PointerState {
    return this.state
  }

  /**
   * Process one RawInputFrame. Called every rAF frame.
   * Returns the new PointerState.
   */
  processFrame(frame: RawInputFrame): PointerState {
    if (frame.faceLost) {
      // Reset filters on face-lost so they restart cleanly on recovery.
      this.filterYaw.reset()
      this.filterPitch.reset()
      this.lastYaw = null
      this.lastPitch = null
      const next: PointerState = { ...this.state, frozen: true }
      this.emit(next)
      return next
    }

    const filteredYaw = this.filterYaw.filter(frame.yaw, frame.timestampMs)
    const filteredPitch = this.filterPitch.filter(frame.pitch, frame.timestampMs)

    // Dead zone per axis (R3.3): tiny changes are absorbed, larger ones followed smoothly.
    const dz = deadZoneSize(this.calibration)
    const heldYaw = this.lastYaw === null ? filteredYaw : followWithDeadband(this.lastYaw, filteredYaw, dz.yaw)
    const heldPitch = this.lastPitch === null ? filteredPitch : followWithDeadband(this.lastPitch, filteredPitch, dz.pitch)
    this.lastYaw = heldYaw
    this.lastPitch = heldPitch

    const { x, y } = mapToNormalisedCursor(heldYaw, heldPitch, this.calibration)
    const next: PointerState = { x, y, frozen: false }
    this.emit(next)
    return next
  }

  private emit(next: PointerState): void {
    this.state = next
    for (const fn of this.listeners) fn(next)
  }
}
