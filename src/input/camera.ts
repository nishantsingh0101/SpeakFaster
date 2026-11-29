/**
 * camera.ts
 * Camera stream acquisition and CameraError classification.
 * FaceLandmarker initialisation is also handled here (Task 3).
 */

// ---------------------------------------------------------------------------
// Error types
// ---------------------------------------------------------------------------

export type CameraErrorKind =
  | 'PermissionDenied'
  | 'NoCameraFound'
  | 'CameraInUse'
  | 'Unknown'

export interface CameraError {
  kind: CameraErrorKind
  /** Original exception, for debugging. */
  cause: unknown
}

/**
 * Maps a DOMException (or any error) thrown by getUserMedia to a CameraError.
 * Exported so it can be unit-tested independently of the browser camera.
 */
export function classifyGetUserMediaError(err: unknown): CameraError {
  if (err instanceof DOMException) {
    // https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia#exceptions
    switch (err.name) {
      case 'NotAllowedError':
      case 'PermissionDeniedError':
        return { kind: 'PermissionDenied', cause: err }

      case 'NotFoundError':
      case 'DevicesNotFoundError':
        return { kind: 'NoCameraFound', cause: err }

      case 'NotReadableError':
      case 'TrackStartError':
        return { kind: 'CameraInUse', cause: err }

      default:
        return { kind: 'Unknown', cause: err }
    }
  }
  return { kind: 'Unknown', cause: err }
}

// ---------------------------------------------------------------------------
// Stream acquisition
// ---------------------------------------------------------------------------

export type CameraResult =
  | { ok: true; stream: MediaStream }
  | { ok: false; error: CameraError }

/**
 * Requests the user camera. Returns the stream on success or a typed
 * CameraError on failure. Never throws.
 */
export async function requestCamera(): Promise<CameraResult> {
  // mediaDevices is undefined outside a secure context (plain http on a LAN address).
  if (!navigator.mediaDevices?.getUserMedia) {
    return { ok: false, error: { kind: 'Unknown', cause: new Error('Camera API unavailable: open the app over https or localhost') } }
  }
  try {
    // A modest, front facing stream keeps face tracking fast on cheap laptops.
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
      audio: false,
    })
    return { ok: true, stream }
  } catch (err) {
    return { ok: false, error: classifyGetUserMediaError(err) }
  }
}
