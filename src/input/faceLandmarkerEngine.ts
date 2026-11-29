/**
 * faceLandmarkerEngine.ts
 * Initialises FaceLandmarker on the main thread with GPU delegate,
 * falls back to CPU on failure, starts the rAF detection loop,
 * and pauses when the browser tab is hidden.
 */

import {
  FaceLandmarker,
  FilesetResolver,
  type FaceLandmarkerResult,
} from '@mediapipe/tasks-vision'

// ---------------------------------------------------------------------------
// Error type
// ---------------------------------------------------------------------------

export type DelegateKind = 'GPU' | 'CPU'

export type FaceLandmarkerErrorKind = 'InitFailed' | 'BothDelegatesFailed'

export interface FaceLandmarkerEngineError {
  kind: FaceLandmarkerErrorKind
  cause: unknown
}

// ---------------------------------------------------------------------------
// Paths (served from public/)
// ---------------------------------------------------------------------------

// BASE_URL keeps the paths right if the app is ever served from a sub path.
const WASM_PATH = `${import.meta.env.BASE_URL}mediapipe/wasm`
const MODEL_PATH = `${import.meta.env.BASE_URL}mediapipe/models/face_landmarker.task`

// ---------------------------------------------------------------------------
// Initialisation helpers
// ---------------------------------------------------------------------------

async function createLandmarker(delegate: DelegateKind): Promise<FaceLandmarker> {
  const vision = await FilesetResolver.forVisionTasks(WASM_PATH)
  return FaceLandmarker.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath: MODEL_PATH,
      delegate,
    },
    runningMode: 'VIDEO',
    numFaces: 1,
    outputFaceBlendshapes: true,
    outputFacialTransformationMatrixes: true,
  })
}

export type InitResult =
  | { ok: true; landmarker: FaceLandmarker; delegate: DelegateKind }
  | { ok: false; error: FaceLandmarkerEngineError }

/**
 * Tries GPU first. Falls back to CPU on failure.
 * Exported for unit testing with stubs.
 */
export async function initialiseLandmarker(
  createFn: (delegate: DelegateKind) => Promise<FaceLandmarker> = createLandmarker,
): Promise<InitResult> {
  try {
    const landmarker = await createFn('GPU')
    return { ok: true, landmarker, delegate: 'GPU' }
  } catch (gpuErr) {
    console.warn('[planchette] GPU delegate failed, falling back to CPU:', gpuErr)
    try {
      const landmarker = await createFn('CPU')
      return { ok: true, landmarker, delegate: 'CPU' }
    } catch (cpuErr) {
      return {
        ok: false,
        error: { kind: 'BothDelegatesFailed', cause: cpuErr },
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Detection loop
// ---------------------------------------------------------------------------

export type FrameCallback = (result: FaceLandmarkerResult, timestampMs: number) => void

export interface DetectionLoop {
  stop: () => void
}

/**
 * Starts an rAF loop that calls `detectForVideo` on every frame where
 * `video.currentTime` has advanced. Pauses while the tab is hidden.
 */
export function startDetectionLoop(
  video: HTMLVideoElement,
  landmarker: FaceLandmarker,
  onFrame: FrameCallback,
): DetectionLoop {
  let running = true
  let lastVideoTime = -1

  function tick(): void {
    if (!running) return

    if (!document.hidden && video.readyState >= 2 && video.currentTime !== lastVideoTime) {
      lastVideoTime = video.currentTime
      const timestampMs = performance.now()
      try {
        const result = landmarker.detectForVideo(video, timestampMs)
        onFrame(result, timestampMs)
      } catch (err) {
        // One bad frame (for example a lost GPU context) must not stop tracking for good.
        console.warn('[planchette] detection frame failed:', err)
      }
    }

    requestAnimationFrame(tick)
  }

  requestAnimationFrame(tick)

  return {
    stop(): void {
      running = false
    },
  }
}
