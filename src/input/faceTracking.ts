/**
 * faceTracking.ts
 * Consumes a FaceLandmarkerResult and emits a RawInputFrame.
 *
 * Matrix layout confirmed: facialTransformationMatrixes[0].data is a
 * column-major 16-element flat array, identical to what getPackedDataList()
 * returned in the legacy Face Mesh API and what THREE.Matrix4.fromArray()
 * expects. The layout is:
 *
 *   data[col * 4 + row]
 *
 *   index  0  1  2  3  |  4  5  6  7  |  8  9 10 11  | 12 13 14 15
 *   col    0  0  0  0  |  1  1  1  1  |  2  2  2  2  |  3  3  3  3
 *   row    0  1  2  3  |  0  1  2  3  |  0  1  2  3  |  0  1  2  3
 *
 * So the rotation sub-matrix is:
 *   R(row, col) = data[col * 4 + row]
 *   R(0,0)=data[0]  R(0,1)=data[4]  R(0,2)=data[8]
 *   R(1,0)=data[1]  R(1,1)=data[5]  R(1,2)=data[9]
 *   R(2,0)=data[2]  R(2,1)=data[6]  R(2,2)=data[10]
 *
 * ZYX Euler decomposition (yaw-pitch-roll):
 *   pitch = asin(-R(2,1))       = asin(-data[6])
 *   yaw   = atan2(R(2,0), R(2,2)) = atan2(data[2], data[10])
 *   roll  = atan2(R(0,1), R(1,1]) = atan2(data[4], data[5])  (unused)
 *
 * Yaw is negated to correct for the mirrored camera preview.
 */

import type { FaceLandmarkerResult } from '@mediapipe/tasks-vision'

// ---------------------------------------------------------------------------
// Output types (also imported by pointer.ts, gestures.ts, etc.)
// ---------------------------------------------------------------------------

export interface RawInputFrame {
  /** Yaw in degrees. Positive = speaker's head turning right on screen. */
  yaw: number
  /** Pitch in degrees. Positive = speaker looking up. */
  pitch: number
  /** Blink score for the subject's LEFT eye (0.0 open, 1.0 closed). */
  blinkLeft: number
  /** Blink score for the subject's RIGHT eye (0.0 open, 1.0 closed). */
  blinkRight: number
  /** True when the face tracker returned no face this frame. */
  faceLost: boolean
  timestampMs: number
}

// ---------------------------------------------------------------------------
// Matrix helpers (exported for testing)
// ---------------------------------------------------------------------------

const RAD_TO_DEG = 180 / Math.PI

/**
 * Extracts yaw and pitch from a column-major 16-element transformation matrix.
 * Returns angles in degrees.
 */
export function extractYawPitch(data: number[]): { yaw: number; pitch: number } {
  // Guard: caller must have already checked data.length >= 16
  // R(row, col) = data[col * 4 + row]
  const r20 = data[2]  ?? 0 // R(2,0)
  const r21 = data[6]  ?? 0 // R(2,1)
  const r22 = data[10] ?? 0 // R(2,2)

  // Clamp r21 to [-1, 1] before asin to avoid NaN on floating-point overshoot
  const pitchRad = Math.asin(-Math.max(-1, Math.min(1, r21)))
  const yawRad = Math.atan2(r20, r22)

  return {
    yaw: yawRad * RAD_TO_DEG,
    pitch: pitchRad * RAD_TO_DEG,
  }
}

/**
 * Finds a blendshape score by category name. Returns 0 if not found.
 */
export function findBlendshape(
  categories: Array<{ categoryName: string; score: number }>,
  name: string,
): number {
  return categories.find((c) => c.categoryName === name)?.score ?? 0
}

// ---------------------------------------------------------------------------
// Main extraction function
// ---------------------------------------------------------------------------

/**
 * Converts a raw FaceLandmarkerResult into a RawInputFrame.
 *
 * Blinks: only the on screen preview is mirrored (with CSS). The tracker
 * reads the raw, unmirrored video, and MediaPipe labels blendshapes from the
 * subject's own point of view, so eyeBlinkLeft already is the subject's left
 * eye. No swap is needed.
 *
 * Yaw sign correction: a positive yaw in the raw matrix means the head turned
 * to the subject's left (which appears on the right of the mirrored preview).
 * We negate yaw so that turning right on screen produces a positive x pointer
 * movement.
 */
export function extractFrame(
  result: FaceLandmarkerResult,
  timestampMs: number,
): RawInputFrame {
  const matrices = result.facialTransformationMatrixes
  const blendshapes = result.faceBlendshapes

  const faceLost =
    !matrices ||
    matrices.length === 0 ||
    !blendshapes ||
    blendshapes.length === 0

  if (faceLost) {
    return {
      yaw: 0,
      pitch: 0,
      blinkLeft: 0,
      blinkRight: 0,
      faceLost: true,
      timestampMs,
    }
  }

  const matrix = matrices[0]
  if (!matrix || !matrix.data || matrix.data.length < 16) {
    return { yaw: 0, pitch: 0, blinkLeft: 0, blinkRight: 0, faceLost: true, timestampMs }
  }

  const { yaw, pitch } = extractYawPitch(matrix.data)

  const categories = blendshapes[0]?.categories ?? []

  // Labels are already from the subject's point of view (raw video, not mirrored).
  const blinkLeft = findBlendshape(categories, 'eyeBlinkLeft')
  const blinkRight = findBlendshape(categories, 'eyeBlinkRight')

  return {
    yaw: -yaw,   // negate: mirror correction so right on screen = positive
    pitch,
    blinkLeft,
    blinkRight,
    faceLost: false,
    timestampMs,
  }
}
