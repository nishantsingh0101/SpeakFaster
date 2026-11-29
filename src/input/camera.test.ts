import { describe, it, expect } from 'vitest'
import { classifyGetUserMediaError } from './camera.ts'

function makeDOMException(name: string): DOMException {
  return new DOMException('test', name)
}

describe('classifyGetUserMediaError', () => {
  it('maps NotAllowedError to PermissionDenied', () => {
    const result = classifyGetUserMediaError(makeDOMException('NotAllowedError'))
    expect(result.kind).toBe('PermissionDenied')
  })

  it('maps PermissionDeniedError to PermissionDenied', () => {
    const result = classifyGetUserMediaError(makeDOMException('PermissionDeniedError'))
    expect(result.kind).toBe('PermissionDenied')
  })

  it('maps NotFoundError to NoCameraFound', () => {
    const result = classifyGetUserMediaError(makeDOMException('NotFoundError'))
    expect(result.kind).toBe('NoCameraFound')
  })

  it('maps DevicesNotFoundError to NoCameraFound', () => {
    const result = classifyGetUserMediaError(makeDOMException('DevicesNotFoundError'))
    expect(result.kind).toBe('NoCameraFound')
  })

  it('maps NotReadableError to CameraInUse', () => {
    const result = classifyGetUserMediaError(makeDOMException('NotReadableError'))
    expect(result.kind).toBe('CameraInUse')
  })

  it('maps TrackStartError to CameraInUse', () => {
    const result = classifyGetUserMediaError(makeDOMException('TrackStartError'))
    expect(result.kind).toBe('CameraInUse')
  })

  it('maps an unknown DOMException name to Unknown', () => {
    const result = classifyGetUserMediaError(makeDOMException('SomethingWeirdError'))
    expect(result.kind).toBe('Unknown')
  })

  it('maps a plain Error to Unknown', () => {
    const result = classifyGetUserMediaError(new Error('oops'))
    expect(result.kind).toBe('Unknown')
  })

  it('maps a non-error value to Unknown', () => {
    const result = classifyGetUserMediaError('string error')
    expect(result.kind).toBe('Unknown')
  })

  it('preserves the original cause', () => {
    const original = makeDOMException('NotAllowedError')
    const result = classifyGetUserMediaError(original)
    expect(result.cause).toBe(original)
  })
})
