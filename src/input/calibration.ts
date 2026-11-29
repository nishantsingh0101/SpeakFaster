/**
 * calibration.ts
 * Five-point calibration logic.
 *
 * The UI drives the sequence; this module provides pure functions that
 * transform accumulated pose and blink samples into CalibrationData.
 * That keeps the logic fully testable without a browser.
 */

import type { CalibrationData } from '@/profile/profile.ts'
import type { PointerCalibration } from './pointer.ts'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type DotId = 'centre' | 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight'

/** Order in which the five dots are shown. */
export const DOT_SEQUENCE: DotId[] = [
  'centre',
  'topLeft',
  'topRight',
  'bottomLeft',
  'bottomRight',
]

export interface PoseSample {
  yaw: number
  pitch: number
}

/** Map from each dot to the averaged pose recorded at that dot. */
export type DotPoses = Record<DotId, PoseSample>

export interface BlinkObservation {
  durationMs: number
}

// ---------------------------------------------------------------------------
// Safe defaults used when calibration data is insufficient.
// ---------------------------------------------------------------------------

/** Default closed threshold when calibration did not observe enough blinks. */
export const DEFAULT_BLINK_CLOSED_THRESHOLD = 0.5

/** Default long-blink hold when fewer than 3 natural blinks were observed. */
export const DEFAULT_LONG_BLINK_HOLD_MS = 400

/** Default open eye baseline (healthy eyes). */
export const DEFAULT_OPEN_EYE_BASELINE = 0.0

/** Typical natural blink length, used when too few blinks were seen. */
export const DEFAULT_NATURAL_BLINK_MS = 200

/** Highest closed threshold allowed, so a very droopy baseline still leaves room to detect a blink. */
export const MAX_CLOSED_THRESHOLD = 0.9

/** A corner dot only counts once the head has moved at least this far from the centre pose. */
export const MIN_DOT_DISTANCE_DEG = 3

/** Below this range the calibration is too small to steer with and must be redone. */
export const MIN_USABLE_RANGE_DEG = { yaw: 4, pitch: 3 } as const

/** Natural blinks last roughly 100 to 400 ms; anything outside this window is noise or eyes resting. */
const BLINK_MIN_MS = 50
const BLINK_MAX_MS = 800

/** Closed threshold: halfway between the open baseline and fully closed, capped. */
export function closedThresholdFor(openEyeBaseline: number): number {
  return Math.min(MAX_CLOSED_THRESHOLD, openEyeBaseline + (1 - openEyeBaseline) * 0.5)
}

/** True when a corner dot pose is far enough from the centre pose to be a real head movement. */
export function isFarFromCentre(pose: PoseSample, centre: PoseSample): boolean {
  return Math.hypot(pose.yaw - centre.yaw, pose.pitch - centre.pitch) >= MIN_DOT_DISTANCE_DEG
}

/** False when the recorded range is too small to steer with (the person barely moved). */
export function isCalibrationUsable(cal: PointerCalibration): boolean {
  return (
    Math.abs(cal.yawRight - cal.yawLeft) >= MIN_USABLE_RANGE_DEG.yaw &&
    Math.abs(cal.pitchBottom - cal.pitchTop) >= MIN_USABLE_RANGE_DEG.pitch
  )
}

// ---------------------------------------------------------------------------
// Stability detection
// Exported so the UI can call it every rAF frame.
// ---------------------------------------------------------------------------

/**
 * Returns true when the last `windowMs` of pose samples have a standard
 * deviation below `thresholdDeg` on both axes. Used to detect when the
 * speaker has held their head still long enough to record a dot.
 */
export function isPoseStable(
  samples: PoseSample[],
  windowMs: number,
  thresholdDeg: number,
  sampleIntervalMs: number,
): boolean {
  const windowCount = Math.ceil(windowMs / sampleIntervalMs)
  const recent = samples.slice(-windowCount)
  if (recent.length < 3) return false

  const sdYaw = stdDev(recent.map((s) => s.yaw))
  const sdPitch = stdDev(recent.map((s) => s.pitch))
  return sdYaw < thresholdDeg && sdPitch < thresholdDeg
}

function stdDev(values: number[]): number {
  if (values.length < 2) return 0
  const mean = values.reduce((a, b) => a + b, 0) / values.length
  const variance = values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length
  return Math.sqrt(variance)
}

function mean(values: number[]): number {
  if (values.length === 0) return 0
  return values.reduce((a, b) => a + b, 0) / values.length
}

// ---------------------------------------------------------------------------
// Median
// ---------------------------------------------------------------------------

export function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0
    ? ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2
    : (sorted[mid] ?? 0)
}

// ---------------------------------------------------------------------------
// Head range bounding box
// ---------------------------------------------------------------------------

/**
 * Computes the PointerCalibration from the five recorded dot poses.
 * Direction comes from the calibration, not from hard-coded signs.
 *
 * yawLeft  = mean(topLeft.yaw,    bottomLeft.yaw)
 * yawRight = mean(topRight.yaw,   bottomRight.yaw)
 * pitchTop    = mean(topLeft.pitch,  topRight.pitch)
 * pitchBottom = mean(bottomLeft.pitch, bottomRight.pitch)
 */
export function computePointerCalibration(dots: DotPoses): PointerCalibration {
  return {
    yawLeft: mean([dots.topLeft.yaw, dots.bottomLeft.yaw]),
    yawRight: mean([dots.topRight.yaw, dots.bottomRight.yaw]),
    pitchTop: mean([dots.topLeft.pitch, dots.topRight.pitch]),
    pitchBottom: mean([dots.bottomLeft.pitch, dots.bottomRight.pitch]),
  }
}

// ---------------------------------------------------------------------------
// Blink threshold computation
// ---------------------------------------------------------------------------

export interface BlinkCalibrationResult {
  naturalBlinkDurationMs: number
  longBlinkThresholdMs: number
  openEyeBaseline: number
  blinkClosedThreshold: number
}

/**
 * Computes blink calibration values from passively observed blinks.
 *
 * Rules (R5.5):
 *   closedThreshold = midpoint between openBaseline and 1.0
 *   longBlinkHold   = max(400, 2 * medianBlinkDuration)
 *   If fewer than 3 blinks were observed, use safe defaults.
 */
export function computeBlinkCalibration(
  blinks: BlinkObservation[],
  openEyeBaselineScores: number[],
): BlinkCalibrationResult {
  // Median, not mean: the samples include frames taken mid blink, which would inflate a mean.
  const openEyeBaseline =
    openEyeBaselineScores.length > 0
      ? median(openEyeBaselineScores)
      : DEFAULT_OPEN_EYE_BASELINE

  // The closed threshold always follows the measured baseline, even with few
  // blinks. A fixed 0.5 would read a droopy eyelid (baseline 0.5+) as closed all the time.
  const blinkClosedThreshold = closedThresholdFor(openEyeBaseline)

  if (blinks.length < 3) {
    return {
      naturalBlinkDurationMs: DEFAULT_NATURAL_BLINK_MS,
      longBlinkThresholdMs: DEFAULT_LONG_BLINK_HOLD_MS,
      openEyeBaseline,
      blinkClosedThreshold,
    }
  }

  const durations = blinks.map((b) => b.durationMs)
  const naturalBlinkDurationMs = median(durations)
  const longBlinkThresholdMs = Math.max(400, 2 * naturalBlinkDurationMs)

  return {
    naturalBlinkDurationMs,
    longBlinkThresholdMs,
    openEyeBaseline,
    blinkClosedThreshold,
  }
}

// ---------------------------------------------------------------------------
// Passive blink observer
// Exported so the UI can feed it blink scores every frame and collect
// natural blink durations without asking the user to blink.
// ---------------------------------------------------------------------------

export interface BlinkObserver {
  /** Feed one frame of blink scores (0-1, both eyes). */
  onFrame(blinkLeft: number, blinkRight: number, timestampMs: number): void
  /** All completed blink observations so far. */
  getBlinks(): BlinkObservation[]
  reset(): void
}

/** Frames kept to estimate the running open eye baseline (about 3 s at 30 fps). */
const BASELINE_WINDOW = 90

/** Frames to learn the baseline before detecting blinks (about 0.5 s at 30 fps). */
const BASELINE_WARMUP_FRAMES = 15

/**
 * A blink is "closed" when BOTH eye scores rise above a threshold derived from
 * the running open eye baseline (not a fixed 0.5, which fails for droopy
 * eyelids). Duration = time between closing and re-opening; only durations
 * that look like natural blinks are kept.
 */
export function createBlinkObserver(): BlinkObserver {
  const blinks: BlinkObservation[] = []
  let recent: number[] = []
  let closedStartMs: number | null = null

  return {
    onFrame(blinkLeft: number, blinkRight: number, timestampMs: number): void {
      const score = Math.min(blinkLeft, blinkRight)
      // Every frame feeds the baseline: blinks are a few percent of frames, so the
      // median stays on the open eye value. Skipping "closed" frames would let a
      // droopy eyelid look closed from frame one and the baseline would never learn.
      recent = [...recent.slice(-(BASELINE_WINDOW - 1)), score]
      if (recent.length < BASELINE_WARMUP_FRAMES) return

      const closed = score > closedThresholdFor(median(recent))
      if (closed && closedStartMs === null) {
        closedStartMs = timestampMs
      } else if (!closed && closedStartMs !== null) {
        const durationMs = timestampMs - closedStartMs
        if (durationMs >= BLINK_MIN_MS && durationMs <= BLINK_MAX_MS) {
          blinks.push({ durationMs })
        }
        closedStartMs = null
      }
    },
    getBlinks(): BlinkObservation[] {
      return [...blinks]
    },
    reset(): void {
      blinks.length = 0
      recent = []
      closedStartMs = null
    },
  }
}

/** Below this fraction of the frame width the face is too small to track reliably. */
export const MIN_FACE_WIDTH_FRACTION = 0.2

/** Above this brightness (0-1 mean luma) the picture is comfortably usable. */
export const MIN_BRIGHTNESS = 0.15

/**
 * R5.0 positioning hint. Priority: face lost, too small, too dark, otherwise ready.
 * Returns the plain hint string shown under the preview.
 */
export function computePositioningHint(
  faceLost: boolean,
  faceWidthFraction: number,
  brightness: number,
): string {
  if (faceLost) return 'Face the screen'
  if (faceWidthFraction < MIN_FACE_WIDTH_FRACTION) return 'Move a little closer'
  if (brightness < MIN_BRIGHTNESS) return 'More light please'
  return 'Face detected. Tap "Start" when you are ready.'
}

// ---------------------------------------------------------------------------
// Assemble full CalibrationData
// ---------------------------------------------------------------------------

export function assembleCalibrationData(
  dots: DotPoses,
  blinks: BlinkObservation[],
  openEyeBaselineScores: number[],
): CalibrationData {
  const pointer = computePointerCalibration(dots)
  const blinkCal = computeBlinkCalibration(blinks, openEyeBaselineScores)

  return {
    pointer,
    neutralYaw: dots.centre.yaw,
    neutralPitch: dots.centre.pitch,
    naturalBlinkDurationMs: blinkCal.naturalBlinkDurationMs,
    longBlinkThresholdMs: blinkCal.longBlinkThresholdMs,
    openEyeBaseline: blinkCal.openEyeBaseline,
    blinkClosedThreshold: blinkCal.blinkClosedThreshold,
  }
}
