import { describe, it, expect, vi } from 'vitest'
import { initialiseLandmarker } from './faceLandmarkerEngine.ts'
import type { FaceLandmarker } from '@mediapipe/tasks-vision'

// A minimal stub that satisfies the FaceLandmarker shape we need
function makeLandmarkerStub(): FaceLandmarker {
  return { detectForVideo: vi.fn() } as unknown as FaceLandmarker
}

describe('initialiseLandmarker', () => {
  it('returns ok with GPU when GPU succeeds', async () => {
    const stub = makeLandmarkerStub()
    const createFn = vi.fn().mockResolvedValue(stub)

    const result = await initialiseLandmarker(createFn)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.delegate).toBe('GPU')
    expect(createFn).toHaveBeenCalledWith('GPU')
    expect(createFn).toHaveBeenCalledTimes(1)
  })

  it('falls back to CPU when GPU fails and returns ok with CPU', async () => {
    const stub = makeLandmarkerStub()
    const createFn = vi
      .fn()
      .mockRejectedValueOnce(new Error('GPU unavailable'))
      .mockResolvedValueOnce(stub)

    const result = await initialiseLandmarker(createFn)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.delegate).toBe('CPU')
    expect(createFn).toHaveBeenNthCalledWith(1, 'GPU')
    expect(createFn).toHaveBeenNthCalledWith(2, 'CPU')
  })

  it('returns BothDelegatesFailed when both GPU and CPU fail', async () => {
    const createFn = vi.fn().mockRejectedValue(new Error('no GPU or CPU'))

    const result = await initialiseLandmarker(createFn)

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.kind).toBe('BothDelegatesFailed')
  })

  it('still tries CPU even if the GPU error is a non-Error value', async () => {
    const stub = makeLandmarkerStub()
    const createFn = vi
      .fn()
      .mockRejectedValueOnce('string error')
      .mockResolvedValueOnce(stub)

    const result = await initialiseLandmarker(createFn)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.delegate).toBe('CPU')
  })
})
