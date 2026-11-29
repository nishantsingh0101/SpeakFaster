/**
 * CalibrationFlow.tsx
 * Five-point calibration UI.
 *
 * Covers R5.0 (positioning step with mirrored preview, face guide, hints),
 * R5.1 (5-dot sequence), R5.6 (summary/accept/redo with usability check).
 * Pose recording and blink observation live in calibration.ts.
 */

import { useState, useEffect, useRef, useCallback } from 'react'
import {
  DOT_SEQUENCE,
  isPoseStable,
  isFarFromCentre,
  isCalibrationUsable,
  assembleCalibrationData,
  createBlinkObserver,
  computePositioningHint,
  type DotId,
  type DotPoses,
  type PoseSample,
} from '@/input/calibration.ts'
import { saveCalibration, type CalibrationData } from '@/profile/profile.ts'
import { CALIBRATION_DOT_INSET } from '@/input/pointer.ts'

// ---------------------------------------------------------------------------
// Dot positions on screen (percentage of container)
// ---------------------------------------------------------------------------

// Must match the inset the pointer mapping assumes.
const NEAR = CALIBRATION_DOT_INSET * 100
const FAR = 100 - NEAR
const DOT_POSITIONS: Record<DotId, { x: number; y: number }> = {
  centre:      { x: 50, y: 50 },
  topLeft:     { x: NEAR, y: NEAR },
  topRight:    { x: FAR, y: NEAR },
  bottomLeft:  { x: NEAR, y: FAR },
  bottomRight: { x: FAR, y: FAR },
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

export interface FaceInfo {
  /** True when no face was found this frame. */
  faceLost: boolean
  /** Face bounding box width as a fraction of the video frame width (0-1). 0 when face lost. */
  faceWidthFraction: number
}

export interface PoseSource {
  /** Current head pose from the input engine. */
  getPose: () => PoseSample & { faceLost: boolean }
  /** Current blink scores (0-1) for each eye. */
  getBlinks: () => { blinkLeft: number; blinkRight: number }
  /**
   * The live camera HTMLVideoElement. The preview mirrors it with CSS.
   * Optional: when absent the camera preview is hidden (useful in tests).
   */
  videoEl?: HTMLVideoElement | null
  /** Face size fraction and face-lost status, updated every frame. */
  getFaceInfo: () => FaceInfo
}

interface Props {
  poseSource: PoseSource
  onComplete: (data: CalibrationData) => void
  onSkip?: () => void
}

// ---------------------------------------------------------------------------
// Step types
// ---------------------------------------------------------------------------

type Step = 'positioning' | 'dot' | 'summary'

// ---------------------------------------------------------------------------
// Measure frame brightness from the video element using an off-screen canvas.
// Returns a 0-1 mean luma estimate.
// ---------------------------------------------------------------------------

function measureBrightness(video: HTMLVideoElement): number {
  try {
    const canvas = document.createElement('canvas')
    // Sample at low resolution for speed
    canvas.width = 32
    canvas.height = 24
    const ctx = canvas.getContext('2d')
    if (!ctx) return 1
    ctx.drawImage(video, 0, 0, 32, 24)
    const data = ctx.getImageData(0, 0, 32, 24).data
    let sum = 0
    for (let i = 0; i < data.length; i += 4) {
      // Rec.601 luma approximation
      sum += ((data[i] ?? 0) * 299 + (data[i + 1] ?? 0) * 587 + (data[i + 2] ?? 0) * 114) / 1000
    }
    return sum / (data.length / 4) / 255
  } catch {
    return 1 // canvas may throw in some security contexts
  }
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function CalibrationFlow({ poseSource, onComplete, onSkip }: Props): React.JSX.Element {
  const [step, setStep] = useState<Step>('positioning')
  const [dotIndex, setDotIndex] = useState(0)
  const [dotPoses, setDotPoses] = useState<Partial<DotPoses>>({})
  const [stable, setStable] = useState(false)
  const [progress, setProgress] = useState(0)

  // R5.0 hint state
  const [hint, setHint] = useState('')
  const positioningRafRef = useRef<number | null>(null)

  // Passive blink / open-eye observation
  const blinkObserverRef = useRef(createBlinkObserver())
  const openEyeScoresRef = useRef<number[]>([])

  // Rolling pose sample buffer for stability detection
  const sampleBufferRef = useRef<PoseSample[]>([])

  // Stale-closure-safe reference to dotPoses
  const dotPosesRef = useRef<Partial<DotPoses>>({})

  const [result, setResult] = useState<CalibrationData | null>(null)

  const videoRef = useRef<HTMLVideoElement | null>(poseSource.videoEl ?? null)
  useEffect(() => { videoRef.current = poseSource.videoEl ?? null }, [poseSource.videoEl])

  const currentDotId: DotId | undefined = DOT_SEQUENCE[dotIndex]
  const dotPos = currentDotId ? DOT_POSITIONS[currentDotId] : undefined

  // ---------------------------------------------------------------------------
  // R5.0: Positioning step rAF: updates hint from live video
  // ---------------------------------------------------------------------------

  useEffect(() => {
    if (step !== 'positioning') return

    function tick(): void {
      const { faceLost, faceWidthFraction } = poseSource.getFaceInfo()
      const video = videoRef.current
      const brightness = video && video.readyState >= 2
        ? measureBrightness(video)
        : 1
      setHint(computePositioningHint(faceLost, faceWidthFraction, brightness))
      positioningRafRef.current = requestAnimationFrame(tick)
    }

    positioningRafRef.current = requestAnimationFrame(tick)
    return () => {
      if (positioningRafRef.current !== null) cancelAnimationFrame(positioningRafRef.current)
    }
  }, [step, poseSource])

  // ---------------------------------------------------------------------------
  // rAF loop: runs during 'dot' step
  // ---------------------------------------------------------------------------

  const rafRef = useRef<number | null>(null)
  const dwellStartRef = useRef<number | null>(null)

  const runDotStep = useCallback(() => {
    const { faceLost, yaw, pitch } = poseSource.getPose()
    const { blinkLeft, blinkRight } = poseSource.getBlinks()

    if (!faceLost) {
      openEyeScoresRef.current.push(Math.min(blinkLeft, blinkRight))
      blinkObserverRef.current.onFrame(blinkLeft, blinkRight, performance.now())
      sampleBufferRef.current.push({ yaw, pitch })
      if (sampleBufferRef.current.length > 120) {
        sampleBufferRef.current = sampleBufferRef.current.slice(-120)
      }
    }

    const centre = dotPosesRef.current.centre
    const movedEnough =
      currentDotId === 'centre' || !centre || isFarFromCentre({ yaw, pitch }, centre)

    const isStable =
      !faceLost &&
      movedEnough &&
      isPoseStable(sampleBufferRef.current, 1000, 1.5, 16)

    setStable(isStable)

    if (!isStable) {
      dwellStartRef.current = null
      setProgress(0)
    } else {
      if (dwellStartRef.current === null) dwellStartRef.current = performance.now()
      const elapsed = performance.now() - dwellStartRef.current
      setProgress(Math.min(100, (elapsed / 1000) * 100))

      if (elapsed >= 1000) {
        const recentSamples = sampleBufferRef.current.slice(-30)
        const avgYaw = recentSamples.reduce((s, p) => s + p.yaw, 0) / recentSamples.length
        const avgPitch = recentSamples.reduce((s, p) => s + p.pitch, 0) / recentSamples.length

        const dotId = DOT_SEQUENCE[dotIndex]
        if (dotId) {
          dotPosesRef.current = { ...dotPosesRef.current, [dotId]: { yaw: avgYaw, pitch: avgPitch } }
          setDotPoses({ ...dotPosesRef.current })
        }

        dwellStartRef.current = null
        sampleBufferRef.current = []
        setProgress(0)
        setStable(false)

        if (dotIndex < DOT_SEQUENCE.length - 1) {
          setDotIndex((i) => i + 1)
        } else {
          if (rafRef.current !== null) cancelAnimationFrame(rafRef.current)
          rafRef.current = null
          setStep('summary')
          return
        }
      }
    }

    rafRef.current = requestAnimationFrame(runDotStep)
  }, [dotIndex, poseSource, currentDotId])

  useEffect(() => {
    if (step !== 'dot') return
    rafRef.current = requestAnimationFrame(runDotStep)
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current)
    }
  }, [step, runDotStep])

  // ---------------------------------------------------------------------------
  // Build result when all dots are recorded
  // ---------------------------------------------------------------------------

  useEffect(() => {
    if (step !== 'summary') return
    const allDots = dotPoses as DotPoses
    const data = assembleCalibrationData(
      allDots,
      blinkObserverRef.current.getBlinks(),
      openEyeScoresRef.current,
    )
    setResult(data)
  }, [step, dotPoses])

  // ---------------------------------------------------------------------------
  // Accept / save
  // ---------------------------------------------------------------------------

  async function handleAccept(): Promise<void> {
    if (!result) return
    try {
      await saveCalibration(result)
    } catch (err) {
      console.warn('[planchette] could not save calibration:', err)
    }
    onComplete(result)
  }

  const usable = result ? isCalibrationUsable(result.pointer) : false

  // ---------------------------------------------------------------------------
  // Render helpers
  // ---------------------------------------------------------------------------

  const previewPanel = (
    <div
      aria-label="Camera preview"
      style={{
        width: 240,
        height: 180,
        position: 'relative',
        borderRadius: 8,
        overflow: 'hidden',
        border: '2px solid var(--color-brass)',
        background: '#000',
      }}
    >
      {poseSource.videoEl && (
        <video
          ref={(el) => { if (el) el.srcObject = poseSource.videoEl?.srcObject ?? null }}
          autoPlay
          playsInline
          muted
          aria-hidden="true"
          style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)' }}
        />
      )}
      {/* Face guide oval */}
      <svg
        aria-hidden="true"
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
        viewBox="0 0 240 180"
      >
        <ellipse
          cx="120" cy="90" rx="60" ry="75"
          fill="none"
          stroke="var(--color-brass)"
          strokeWidth="2"
          strokeDasharray="6 4"
          opacity="0.7"
        />
      </svg>
    </div>
  )

  // ---------------------------------------------------------------------------
  // Positioning step
  // ---------------------------------------------------------------------------

  if (step === 'positioning') {
    return (
      <div
        className="wood text-parchment min-h-screen flex flex-col items-center justify-center gap-6 p-8"
      >
        <h1 className="engraved text-2xl md:text-4xl">
          Camera positioning
        </h1>

        {previewPanel}

        <p
          role="status"
          aria-live="polite"
          className="max-w-xs text-center"
          style={{ minHeight: '1.5em' }}
        >
          {hint || 'Starting camera…'}
        </p>

        <div className="flex gap-4 mt-2">
          <button
            type="button"
            className="px-6 py-3 rounded-lg font-semibold"
            style={{ background: 'var(--color-brass)', color: 'var(--color-wood)', minWidth: 120, minHeight: 56 }}
            onClick={() => setStep('dot')}
          >
            Start calibration
          </button>
          {onSkip && (
            <button
              type="button"
              className="px-6 py-3 rounded-lg"
              style={{ background: 'var(--color-surface)', color: 'var(--color-text)', minWidth: 120, minHeight: 56 }}
              onClick={onSkip}
            >
              Skip (use defaults)
            </button>
          )}
        </div>
      </div>
    )
  }

  // ---------------------------------------------------------------------------
  // Dot step
  // ---------------------------------------------------------------------------

  if (step === 'dot' && dotPos && currentDotId) {
    return (
      <div
        className="wood text-parchment min-h-screen relative"
      >
        <p className="absolute top-4 left-0 right-0 text-center">
          Point your head at the glowing dot and hold still
          {' '}({dotIndex + 1}&nbsp;/&nbsp;{DOT_SEQUENCE.length})
        </p>

        <div
          role="img"
          aria-label={`Calibration dot ${dotIndex + 1} of ${DOT_SEQUENCE.length}`}
          style={{
            position: 'absolute',
            left: `${dotPos.x}%`,
            top: `${dotPos.y}%`,
            transform: 'translate(-50%, -50%)',
            width: 40,
            height: 40,
            borderRadius: '50%',
            background: stable ? 'var(--color-glow)' : 'var(--color-brass)',
            boxShadow: stable ? '0 0 24px var(--color-glow)' : 'none',
            transition: 'background 0.2s, box-shadow 0.2s',
          }}
        />

        {stable && (
          <p style={{ position: 'absolute', left: '50%', bottom: '10%', transform: 'translateX(-50%)' }}>
            Hold still… {Math.round(progress)}%
          </p>
        )}
      </div>
    )
  }

  // ---------------------------------------------------------------------------
  // Summary step
  // ---------------------------------------------------------------------------

  if (step === 'summary' && result) {
    return (
      <div
        className="wood text-parchment min-h-screen flex flex-col items-center justify-center gap-6 p-8"
      >
        <h1 className="engraved text-2xl md:text-4xl">
          Calibration complete
        </h1>
        <ul className="text-sm flex flex-col gap-1">
          <li>Yaw range: {result.pointer.yawLeft.toFixed(1)}° to {result.pointer.yawRight.toFixed(1)}°</li>
          <li>Pitch range: {result.pointer.pitchTop.toFixed(1)}° to {result.pointer.pitchBottom.toFixed(1)}°</li>
          <li>Long-blink hold: {result.longBlinkThresholdMs}&nbsp;ms</li>
          <li>Closed threshold: {result.blinkClosedThreshold.toFixed(2)}</li>
        </ul>
        {!usable && (
          <p role="alert" className="max-w-sm text-center" style={{ color: 'var(--color-warning)' }}>
            The head movement was too small to steer with. Please redo it and turn a little further toward each dot.
          </p>
        )}
        <div className="flex gap-4 mt-4">
          <button
            type="button"
            className="px-6 py-3 rounded-lg font-semibold disabled:opacity-50"
            style={{ background: 'var(--color-brass)', color: 'var(--color-wood)', minWidth: 120, minHeight: 56 }}
            disabled={!usable}
            onClick={() => void handleAccept()}
          >
            Accept
          </button>
          <button
            type="button"
            className="px-6 py-3 rounded-lg"
            style={{ background: 'var(--color-surface)', color: 'var(--color-text)', minWidth: 120, minHeight: 56 }}
            onClick={() => {
              setDotIndex(0)
              setDotPoses({})
              dotPosesRef.current = {}
              blinkObserverRef.current.reset()
              openEyeScoresRef.current = []
              sampleBufferRef.current = []
              setResult(null)
              setStep('dot')
            }}
          >
            Redo
          </button>
        </div>
      </div>
    )
  }

  return <div style={{ background: 'var(--color-wood)', minHeight: '100vh' }} />
}
