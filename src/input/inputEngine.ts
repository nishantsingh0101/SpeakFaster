/**
 * inputEngine.ts
 * The one place where camera frames become selections.
 *
 *   camera -> FaceLandmarker -> extractFrame -> PointerEngine -> hit test
 *          -> sticky hover -> active gesture -> selection
 *          -> emergency detector -> alarm
 *
 * It is a plain store outside React. Components read low frequency state
 * (hovered tile, face warning, emergency) through subscribe/getSnapshot, and
 * the planchette cursor reads the per frame position through onFrame without
 * re-rendering anything.
 *
 * A mouse source drives the same pipeline, so the board can be tried without
 * a camera and every flow works with a mouse (accessibility.md parity).
 */

import type { FaceLandmarker, FaceLandmarkerResult } from '@mediapipe/tasks-vision'
import { extractFrame, type RawInputFrame } from './faceTracking.ts'
import { initialiseLandmarker, startDetectionLoop, type DelegateKind, type DetectionLoop } from './faceLandmarkerEngine.ts'
import { DEFAULT_CALIBRATION, PointerEngine, projectPose, type PointerCalibration } from './pointer.ts'
import { DEFAULT_BLINK_CLOSED_THRESHOLD, DEFAULT_LONG_BLINK_HOLD_MS } from './calibration.ts'
import {
  createGesture,
  DEFAULT_GLANCE_MS,
  stickyHover,
  type GestureMode,
  type SelectionGesture,
} from './gestures.ts'
import { createEmergencyDetector, type EmergencyTrigger } from '@/safety/emergency.ts'
import { playSelectChime, startAlarm, stopAlarm } from '@/safety/alarm.ts'
import type { CalibrationData } from '@/profile/profile.ts'

export type InputSource = 'camera' | 'mouse'
export type SelectVia = GestureMode | 'click' | 'key'

export interface EngineSnapshot {
  source: InputSource | null
  status: 'idle' | 'loading' | 'running' | 'error'
  error: string | null
  delegate: DelegateKind | null
  mode: GestureMode
  hoveredTileId: string | null
  scanTileId: string | null
  /** Face missing for longer than FACE_WARNING_MS. */
  faceWarning: boolean
  emergency: boolean
  calibrated: boolean
}

export interface EngineFrame {
  /** Cursor position in CSS pixels. */
  px: number
  py: number
  /** 0..1 selection progress on the target tile. */
  progress: number
  /** 0..1 progress toward the emergency gesture. */
  emergencyProgress: number
  frozen: boolean
  raw: RawInputFrame | null
  fps: number
}

export interface EngineOptions {
  mode: GestureMode
  dwellMs: number
  scanMs: number
  emergencyTrigger: EmergencyTrigger
  chime: boolean
}

/** Face missing this long shows the warning (R8.2). Selection is blocked at once (R8.3). */
export const FACE_WARNING_MS = 300
/** After the face comes back it must be stable this long before selection resumes (R8.4). */
export const FACE_REGAIN_MS = 300
/** After a selection, the pointer must move this far before dwell can choose anything again. */
export const REARM_MOVE_PX = 40

const TILE_SELECTOR = '[data-tile-id]'

type Listener = () => void

export class InputEngine {
  private snapshot: EngineSnapshot = {
    source: null,
    status: 'idle',
    error: null,
    delegate: null,
    mode: 'dwell',
    hoveredTileId: null,
    scanTileId: null,
    faceWarning: false,
    emergency: false,
    calibrated: false,
  }

  private readonly listeners = new Set<Listener>()
  private readonly frameListeners = new Set<(f: EngineFrame) => void>()
  private readonly selectListeners = new Set<(tileId: string, via: SelectVia) => void>()

  private options: EngineOptions = {
    mode: 'dwell',
    dwellMs: 1000,
    scanMs: 1500,
    emergencyTrigger: 'lookUp',
    chime: true,
  }

  private readonly pointer = new PointerEngine(DEFAULT_CALIBRATION)
  private calibration: PointerCalibration = DEFAULT_CALIBRATION
  private closedThreshold = DEFAULT_BLINK_CLOSED_THRESHOLD
  private longBlinkHoldMs = DEFAULT_LONG_BLINK_HOLD_MS
  private gesture: SelectionGesture = createGesture('dwell')
  private readonly emergency = createEmergencyDetector('lookUp')
  private emergencyArmed = false

  // Camera
  private video: HTMLVideoElement | null = null
  private stream: MediaStream | null = null
  private landmarker: FaceLandmarker | null = null
  private loop: DetectionLoop | null = null
  private lastRaw: RawInputFrame | null = null
  private faceWidthFraction = 0
  private lostSinceMs: number | null = null
  private regainedAtMs: number | null = null

  // Mouse
  private mouseX = -1
  private mouseY = -1
  private rafId: number | null = null

  // Hover and scanning
  private hoveredEl: HTMLElement | null = null
  /** A tile just clicked is ignored by dwell until the cursor leaves it, so one click never selects twice. */
  private clickLock: string | null = null
  private rearmFrom: { x: number; y: number } | null = null
  private lastPx = -1
  private lastPy = -1
  private scanTimer: number | null = null
  private scanIndex = -1

  // fps
  private frameCount = 0
  private fpsWindowStart = 0
  private fps = 0

  constructor() {
    this.onKeyDown = this.onKeyDown.bind(this)
    this.onMouseMove = this.onMouseMove.bind(this)
  }

  // -------------------------------------------------------------------------
  // Subscriptions
  // -------------------------------------------------------------------------

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  getSnapshot = (): EngineSnapshot => this.snapshot

  onFrame(fn: (f: EngineFrame) => void): () => void {
    this.frameListeners.add(fn)
    return () => this.frameListeners.delete(fn)
  }

  onSelect(fn: (tileId: string, via: SelectVia) => void): () => void {
    this.selectListeners.add(fn)
    return () => this.selectListeners.delete(fn)
  }

  private patch(next: Partial<EngineSnapshot>): void {
    let changed = false
    for (const key of Object.keys(next) as (keyof EngineSnapshot)[]) {
      if (this.snapshot[key] !== next[key]) changed = true
    }
    if (!changed) return
    this.snapshot = { ...this.snapshot, ...next }
    for (const fn of this.listeners) fn()
  }

  // -------------------------------------------------------------------------
  // Configuration
  // -------------------------------------------------------------------------

  configure(options: EngineOptions): void {
    const modeChanged = options.mode !== this.options.mode || options.dwellMs !== this.options.dwellMs
    const scanChanged = options.scanMs !== this.options.scanMs || options.mode !== this.options.mode
    this.options = options
    this.emergency.setTrigger(options.emergencyTrigger)
    if (modeChanged) this.rebuildGesture()
    if (scanChanged) this.updateScanning()
    this.patch({ mode: options.mode })
  }

  setCalibration(data: CalibrationData | null): void {
    this.calibration = data?.pointer ?? DEFAULT_CALIBRATION
    this.pointer.updateCalibration(this.calibration)
    this.closedThreshold = data?.blinkClosedThreshold ?? DEFAULT_BLINK_CLOSED_THRESHOLD
    this.longBlinkHoldMs = data?.longBlinkThresholdMs ?? DEFAULT_LONG_BLINK_HOLD_MS
    this.rebuildGesture()
    this.patch({ calibrated: data !== null })
  }

  private rebuildGesture(): void {
    // A mouse cannot blink, so the mouse source always uses dwell.
    const mode = this.snapshot.source === 'mouse' && this.options.mode !== 'switch' ? 'dwell' : this.options.mode
    this.gesture = createGesture(mode, {
      dwellMs: this.options.dwellMs,
      longBlinkHoldMs: this.longBlinkHoldMs,
      glanceMs: DEFAULT_GLANCE_MS,
    })
  }

  // -------------------------------------------------------------------------
  // Sources
  // -------------------------------------------------------------------------

  async startCamera(stream: MediaStream): Promise<void> {
    this.stopSources()
    this.stream = stream
    this.patch({ source: 'camera', status: 'loading', error: null })
    this.rebuildGesture()

    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.setAttribute('aria-hidden', 'true')
    // Kept in the DOM (some browsers throttle detached videos) but invisible.
    Object.assign(video.style, { position: 'fixed', width: '1px', height: '1px', opacity: '0', pointerEvents: 'none', left: '0', top: '0' })
    video.srcObject = stream
    document.body.appendChild(video)
    this.video = video

    try {
      await video.play()
    } catch {
      // Autoplay of a muted stream normally succeeds; detection waits for readyState anyway.
    }

    const init = await initialiseLandmarker()
    if (!init.ok) {
      this.patch({ status: 'error', error: 'Face tracking could not start on this device.' })
      return
    }
    // The source may have changed while the model loaded.
    if (this.stream !== stream) {
      init.landmarker.close()
      return
    }
    this.landmarker = init.landmarker
    this.loop = startDetectionLoop(video, init.landmarker, (result, ts) => this.onCameraFrame(result, ts))
    this.attachKeys()
    this.updateScanning()
    this.patch({ status: 'running', delegate: init.delegate })
  }

  startMouse(): void {
    this.stopSources()
    this.patch({ source: 'mouse', status: 'running', error: null, delegate: null })
    this.rebuildGesture()
    window.addEventListener('pointermove', this.onMouseMove, { passive: true })
    this.attachKeys()
    this.updateScanning()
    const tick = (): void => {
      this.onMouseFrame(performance.now())
      this.rafId = requestAnimationFrame(tick)
    }
    this.rafId = requestAnimationFrame(tick)
  }

  stop(): void {
    this.stopSources()
    this.patch({ source: null, status: 'idle', hoveredTileId: null, scanTileId: null, faceWarning: false })
  }

  private stopSources(): void {
    this.loop?.stop()
    this.loop = null
    this.landmarker?.close()
    this.landmarker = null
    for (const track of this.stream?.getTracks() ?? []) track.stop()
    this.stream = null
    this.video?.remove()
    this.video = null
    if (this.rafId !== null) cancelAnimationFrame(this.rafId)
    this.rafId = null
    window.removeEventListener('pointermove', this.onMouseMove)
    window.removeEventListener('keydown', this.onKeyDown)
    this.stopScanning()
    this.lastRaw = null
    this.lostSinceMs = null
    this.regainedAtMs = null
  }

  // -------------------------------------------------------------------------
  // Pose source for the calibration screen
  // -------------------------------------------------------------------------

  getVideoElement(): HTMLVideoElement | null {
    return this.video
  }

  getRawFrame(): RawInputFrame | null {
    return this.lastRaw
  }

  getFaceWidthFraction(): number {
    return this.faceWidthFraction
  }

  // -------------------------------------------------------------------------
  // Per frame
  // -------------------------------------------------------------------------

  private onCameraFrame(result: FaceLandmarkerResult, ts: number): void {
    const raw = extractFrame(result, ts)
    this.lastRaw = raw
    this.faceWidthFraction = faceWidth(result)
    this.countFps(ts)

    // Face lost and regained timing (R8).
    if (raw.faceLost) {
      if (this.lostSinceMs === null) this.lostSinceMs = ts
      this.regainedAtMs = null
    } else if (this.lostSinceMs !== null) {
      this.lostSinceMs = null
      this.regainedAtMs = ts
      this.gesture.reset()
    }
    const faceWarning = this.lostSinceMs !== null && ts - this.lostSinceMs > FACE_WARNING_MS
    const settling = this.regainedAtMs !== null && ts - this.regainedAtMs < FACE_REGAIN_MS
    const blocked = raw.faceLost || settling || this.snapshot.emergency

    const p = this.pointer.processFrame(raw)
    const px = p.x * window.innerWidth
    const py = p.y * window.innerHeight
    const hovered = this.hitTest(px, py, raw.faceLost)

    let progress = 0
    if (this.options.mode !== 'switch') {
      const out = this.gesture.onFrame({
        pointer: { ...p, frozen: blocked },
        blinkLeft: raw.blinkLeft,
        blinkRight: raw.blinkRight,
        blinkClosedThreshold: this.closedThreshold,
        hoveredTileId: this.gate(hovered, px, py),
        timestampMs: ts,
      })
      progress = out.progress
      if (out.event) this.select(out.event.tileId, out.event.gestureType)
    }

    // Not armed during calibration, where "point at the top dot and hold" would look like the gesture.
    const em = this.emergency.onFrame({
      faceLost: raw.faceLost || !this.emergencyArmed,
      projectedY: projectPose(raw.yaw, raw.pitch, this.calibration).y,
      blinkLeft: raw.blinkLeft,
      blinkRight: raw.blinkRight,
      blinkClosedThreshold: this.closedThreshold,
      timestampMs: ts,
    })
    if (em.fired) this.triggerEmergency()

    this.patch({ faceWarning })
    this.emitFrame({ px, py, progress, emergencyProgress: em.progress, frozen: p.frozen, raw, fps: this.fps })
  }

  private onMouseFrame(ts: number): void {
    this.countFps(ts)
    const known = this.mouseX >= 0
    const px = known ? this.mouseX : window.innerWidth / 2
    const py = known ? this.mouseY : window.innerHeight / 2
    const hovered = known ? this.hitTest(px, py, false) : null

    let progress = 0
    if (this.options.mode !== 'switch' && known) {
      const out = this.gesture.onFrame({
        pointer: { x: px / window.innerWidth, y: py / window.innerHeight, frozen: this.snapshot.emergency },
        blinkLeft: 0,
        blinkRight: 0,
        blinkClosedThreshold: 1,
        hoveredTileId: this.gate(hovered, px, py),
        timestampMs: ts,
      })
      progress = out.progress
      if (out.event) this.select(out.event.tileId, out.event.gestureType)
    }
    this.emitFrame({ px, py, progress, emergencyProgress: 0, frozen: false, raw: null, fps: this.fps })
  }

  private onMouseMove(e: PointerEvent): void {
    if (e.pointerType === 'touch') return
    this.mouseX = e.clientX
    this.mouseY = e.clientY
  }

  private unlessClickLocked(hovered: string | null): string | null {
    if (this.clickLock !== null && hovered !== this.clickLock) this.clickLock = null
    return hovered === this.clickLock ? null : hovered
  }

  /**
   * After any selection the screen usually changes, and a new tile can appear
   * right under a pointer that is resting still. Without this it would be
   * chosen on its own a second later. Dwell only re-arms once the pointer has
   * really moved.
   */
  private gate(hovered: string | null, px: number, py: number): string | null {
    if (this.rearmFrom) {
      if (Math.hypot(px - this.rearmFrom.x, py - this.rearmFrom.y) < REARM_MOVE_PX) return null
      this.rearmFrom = null
    }
    return this.unlessClickLocked(hovered)
  }

  private emitFrame(frame: EngineFrame): void {
    this.lastPx = frame.px
    this.lastPy = frame.py
    // Tiles draw their own dwell bar from this variable, without re-rendering.
    this.hoveredEl?.style.setProperty('--dwell', String(frame.progress))
    for (const fn of this.frameListeners) fn(frame)
  }

  private countFps(ts: number): void {
    this.frameCount += 1
    if (ts - this.fpsWindowStart >= 1000) {
      this.fps = Math.round((this.frameCount * 1000) / Math.max(1, ts - this.fpsWindowStart))
      this.frameCount = 0
      this.fpsWindowStart = ts
    }
  }

  // -------------------------------------------------------------------------
  // Hit testing (R6.7)
  // -------------------------------------------------------------------------

  private hitTest(px: number, py: number, frozen: boolean): string | null {
    if (frozen) return this.snapshot.hoveredTileId
    const hit = document.elementFromPoint(px, py)?.closest<HTMLElement>(TILE_SELECTOR) ?? null
    const rawId = hit?.dataset.tileId ?? null
    const currentId = this.hoveredEl?.isConnected ? this.hoveredEl.dataset.tileId ?? null : null
    const rect = this.hoveredEl?.isConnected ? this.hoveredEl.getBoundingClientRect() : null
    const id = stickyHover(rawId, currentId, rect, px, py)
    const nextEl = id === null ? null : id === rawId ? hit : this.hoveredEl
    if (nextEl !== this.hoveredEl) this.hoveredEl?.style.removeProperty('--dwell')
    this.hoveredEl = nextEl
    this.patch({ hoveredTileId: id })
    return id
  }

  // -------------------------------------------------------------------------
  // Selection, switch and keyboard (R7)
  // -------------------------------------------------------------------------

  /** Selects a tile. Used by gestures, clicks, keys and the scanner, so feedback is identical. */
  select(tileId: string, via: SelectVia): void {
    if (this.snapshot.emergency) return
    if (via === 'click') this.clickLock = tileId
    this.rearmFrom = this.lastPx >= 0 ? { x: this.lastPx, y: this.lastPy } : null
    if (this.options.chime) playSelectChime()
    for (const fn of this.selectListeners) fn(tileId, via)
  }

  private attachKeys(): void {
    window.removeEventListener('keydown', this.onKeyDown)
    window.addEventListener('keydown', this.onKeyDown)
  }

  private onKeyDown(e: KeyboardEvent): void {
    if (e.code !== 'Space' || e.repeat) return
    const active = document.activeElement
    // A focused control (a settings field, or a focused tile which clicks itself) handles its own space.
    if (active && active !== document.body && active.tagName !== 'HTML') return
    e.preventDefault()
    const target = this.options.mode === 'switch' ? this.snapshot.scanTileId : this.snapshot.hoveredTileId
    if (target) this.select(target, 'key')
  }

  private updateScanning(): void {
    this.stopScanning()
    if (this.options.mode !== 'switch' || this.snapshot.source === null) return
    this.scanTimer = window.setInterval(() => this.advanceScan(), this.options.scanMs)
    this.advanceScan()
  }

  private advanceScan(): void {
    const tiles = Array.from(document.querySelectorAll<HTMLElement>(TILE_SELECTOR)).filter(
      (el) => el.dataset.scan !== 'skip' && el.offsetParent !== null,
    )
    if (tiles.length === 0) {
      this.patch({ scanTileId: null })
      return
    }
    this.scanIndex = (this.scanIndex + 1) % tiles.length
    this.patch({ scanTileId: tiles[this.scanIndex]?.dataset.tileId ?? null })
  }

  /** Restart scanning from the first tile (after the board changes page). */
  restartScan(): void {
    if (this.scanTimer === null) return
    this.updateScanning()
  }

  private stopScanning(): void {
    if (this.scanTimer !== null) window.clearInterval(this.scanTimer)
    this.scanTimer = null
    this.scanIndex = -1
    this.patch({ scanTileId: null })
  }

  // -------------------------------------------------------------------------
  // Emergency
  // -------------------------------------------------------------------------

  /** The emergency gesture only listens while the board is open. The help tile always works. */
  setEmergencyArmed(armed: boolean): void {
    this.emergencyArmed = armed
    this.emergency.reset()
  }

  triggerEmergency(): void {
    if (this.snapshot.emergency) return
    startAlarm()
    this.gesture.reset()
    this.patch({ emergency: true })
  }

  clearEmergency(): void {
    stopAlarm()
    this.emergency.reset()
    this.gesture.reset()
    this.patch({ emergency: false })
  }
}

/** Face width as a share of the frame, from the landmark bounding box. */
function faceWidth(result: FaceLandmarkerResult): number {
  const points = result.faceLandmarks[0]
  if (!points || points.length === 0) return 0
  let min = 1
  let max = 0
  for (const p of points) {
    if (p.x < min) min = p.x
    if (p.x > max) max = p.x
  }
  return Math.max(0, max - min)
}

export const engine = new InputEngine()
