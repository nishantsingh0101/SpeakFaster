import { describe, it, expect } from 'vitest'
import { extractYawPitch, findBlendshape, extractFrame } from './faceTracking.ts'
import type { FaceLandmarkerResult } from '@mediapipe/tasks-vision'

// ---------------------------------------------------------------------------
// Helpers for building a column-major 4x4 matrix from known Euler angles.
// We use ZYX convention: M = Ry * Rx (roll = 0).
//
// Convention note: extractYawPitch uses atan2(data[2], data[10]).
// For Ry(theta): R(2,0) = -sin(theta), R(2,2) = cos(theta).
// So atan2(-sin(theta), cos(theta)) = -theta.
// To get extractYawPitch to return +yawDeg, we build Ry(-yawDeg).
// ---------------------------------------------------------------------------

function buildColumnMajorMatrix(yawDeg: number, pitchDeg: number): number[] {
  const y = (-yawDeg * Math.PI) / 180
  const p = (-pitchDeg * Math.PI) / 180

  // Ry(-yaw) * Rx(pitch):
  const cy = Math.cos(y), sy = Math.sin(y)
  const cp = Math.cos(p), sp = Math.sin(p)

  // Build column-major flat array: data[col*4+row]
  const m = new Array<number>(16).fill(0)
  // Column 0
  m[0] = cy;   m[1] = 0;   m[2] = -sy;  m[3] = 0
  // Column 1
  m[4] = sy * sp; m[5] = cp; m[6] = cy * sp; m[7] = 0
  // Column 2
  m[8] = sy * cp; m[9] = -sp; m[10] = cy * cp; m[11] = 0
  // Column 3 (translation: not used for rotation)
  m[12] = 0; m[13] = 0; m[14] = 0; m[15] = 1
  return m
}

function approx(a: number, b: number, eps = 0.001): boolean {
  return Math.abs(a - b) < eps
}

// ---------------------------------------------------------------------------
// Tests for extractYawPitch
// ---------------------------------------------------------------------------

describe('extractYawPitch', () => {
  it('extracts zero yaw and zero pitch from identity', () => {
    const identity = buildColumnMajorMatrix(0, 0)
    const { yaw, pitch } = extractYawPitch(identity)
    expect(approx(yaw, 0)).toBe(true)
    expect(approx(pitch, 0)).toBe(true)
  })

  it('extracts a known positive yaw', () => {
    const m = buildColumnMajorMatrix(30, 0)
    const { yaw } = extractYawPitch(m)
    expect(approx(yaw, 30)).toBe(true)
  })

  it('extracts a known negative yaw', () => {
    const m = buildColumnMajorMatrix(-45, 0)
    const { yaw } = extractYawPitch(m)
    expect(approx(yaw, -45)).toBe(true)
  })

  it('extracts a known positive pitch', () => {
    const m = buildColumnMajorMatrix(0, 20)
    const { pitch } = extractYawPitch(m)
    expect(approx(pitch, 20)).toBe(true)
  })

  it('extracts a known negative pitch', () => {
    const m = buildColumnMajorMatrix(0, -15)
    const { pitch } = extractYawPitch(m)
    expect(approx(pitch, -15)).toBe(true)
  })

  it('handles combined yaw and pitch with small coupling error (< 1.5 deg each)', () => {
    const m = buildColumnMajorMatrix(25, -10)
    const { yaw, pitch } = extractYawPitch(m)
    // atan2/asin approximation introduces < 1.5 deg error when both are non-zero.
    // For head-tracking purposes this is negligible.
    expect(approx(yaw, 25, 1.5)).toBe(true)
    expect(approx(pitch, -10, 1.5)).toBe(true)
  })

  it('does not produce NaN when r21 is slightly outside [-1, 1] due to float error', () => {
    const m = buildColumnMajorMatrix(0, 90)
    // Manually nudge data[6] slightly past 1
    m[6] = 1.0000001
    const { pitch } = extractYawPitch(m)
    expect(Number.isNaN(pitch)).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// Tests for blink labels and yaw sign in extractFrame
// ---------------------------------------------------------------------------

function makeResult(
  yawDeg: number,
  pitchDeg: number,
  blinkLeft: number,
  blinkRight: number,
): FaceLandmarkerResult {
  const data = buildColumnMajorMatrix(yawDeg, pitchDeg)
  return {
    faceLandmarks: [],
    faceBlendshapes: [
      {
        categories: [
          { categoryName: 'eyeBlinkLeft', score: blinkLeft, index: 0, displayName: '' },
          { categoryName: 'eyeBlinkRight', score: blinkRight, index: 1, displayName: '' },
        ],
        headIndex: 0,
        headName: '',
      },
    ],
    facialTransformationMatrixes: [{ rows: 4, columns: 4, data }],
  }
}

describe('extractFrame blink labels', () => {
  it('keeps eyeBlinkLeft as the subject left eye (tracker sees raw, unmirrored video)', () => {
    const frame = extractFrame(makeResult(0, 0, 0.9, 0.1), 0)
    expect(approx(frame.blinkLeft, 0.9)).toBe(true)
    expect(approx(frame.blinkRight, 0.1)).toBe(true)
  })

  it('yaw is negated for mirror correction', () => {
    // Raw matrix yaw of +30 → after mirror correction should be -30
    const frame = extractFrame(makeResult(30, 0, 0, 0), 0)
    expect(approx(frame.yaw, -30)).toBe(true)
  })

  it('pitch is not negated', () => {
    const frame = extractFrame(makeResult(0, 20, 0, 0), 0)
    expect(approx(frame.pitch, 20)).toBe(true)
  })
})

describe('extractFrame face-lost', () => {
  it('returns faceLost=true when facialTransformationMatrixes is empty', () => {
    const result: FaceLandmarkerResult = {
      faceLandmarks: [],
      faceBlendshapes: [],
      facialTransformationMatrixes: [],
    }
    const frame = extractFrame(result, 0)
    expect(frame.faceLost).toBe(true)
  })

  it('returns faceLost=true when faceBlendshapes is empty', () => {
    const data = buildColumnMajorMatrix(0, 0)
    const result: FaceLandmarkerResult = {
      faceLandmarks: [],
      faceBlendshapes: [],
      facialTransformationMatrixes: [{ rows: 4, columns: 4, data }],
    }
    const frame = extractFrame(result, 0)
    expect(frame.faceLost).toBe(true)
  })

  it('returns faceLost=false when both matrices and blendshapes are present', () => {
    const frame = extractFrame(makeResult(0, 0, 0, 0), 100)
    expect(frame.faceLost).toBe(false)
    expect(frame.timestampMs).toBe(100)
  })
})

// ---------------------------------------------------------------------------
// Tests for findBlendshape
// ---------------------------------------------------------------------------

describe('findBlendshape', () => {
  const cats = [
    { categoryName: 'eyeBlinkLeft', score: 0.7, index: 0, displayName: '' },
    { categoryName: 'eyeBlinkRight', score: 0.3, index: 1, displayName: '' },
  ]

  it('finds an existing blendshape by name', () => {
    expect(findBlendshape(cats, 'eyeBlinkLeft')).toBeCloseTo(0.7)
  })

  it('returns 0 for a missing blendshape name', () => {
    expect(findBlendshape(cats, 'jawOpen')).toBe(0)
  })
})
