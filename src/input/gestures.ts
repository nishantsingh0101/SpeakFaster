/**
 * gestures.ts
 * Selection gestures behind one plug-in interface (R6).
 *
 * Each gesture sees one frame at a time and answers with a GestureFrame:
 * an optional selection plus a 0..1 progress value for the planchette's ring.
 * Adding a gesture means implementing SelectionGesture and adding it to
 * GESTURE_FACTORIES. Nothing else changes.
 */

import type { PointerState } from './pointer.ts'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type GestureMode = 'dwell' | 'longBlink' | 'glance' | 'switch'

export interface SelectionEvent {
  tileId: string
  gestureType: GestureMode
  timestampMs: number
}

export interface GestureInputState {
  pointer: PointerState
  blinkLeft: number
  blinkRight: number
  /** Calibrated score above which an eye counts as closed. */
  blinkClosedThreshold: number
  hoveredTileId: string | null
  timestampMs: number
}

export interface GestureFrame {
  event: SelectionEvent | null
  /** 0..1, how close the current target is to being selected. */
  progress: number
  /** The tile the progress refers to. */
  targetTileId: string | null
}

export interface SelectionGesture {
  readonly mode: GestureMode
  onFrame(state: GestureInputState): GestureFrame
  reset(): void
}

export interface GestureOptions {
  dwellMs: number
  longBlinkHoldMs: number
  glanceMs: number
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const DEFAULT_DWELL_MS = 1000
export const MIN_DWELL_MS = 500
export const MAX_DWELL_MS = 3000
export const DEFAULT_GLANCE_MS = 600


/**
 * Eyes closed longer than this are not a "long blink" selection. They are
 * either rest or the emergency gesture, which the emergency detector owns.
 */
export const LONG_BLINK_MAX_MS = 1800

/** In glance mode the centre of the screen is a neutral resting area. */
export const GLANCE_NEUTRAL_RADIUS = 0.14

export const DEFAULT_GESTURE_OPTIONS: GestureOptions = {
  dwellMs: DEFAULT_DWELL_MS,
  longBlinkHoldMs: 400,
  glanceMs: DEFAULT_GLANCE_MS,
}

const IDLE: GestureFrame = { event: null, progress: 0, targetTileId: null }

// ---------------------------------------------------------------------------
// Dwell timing shared by dwell and glance
// ---------------------------------------------------------------------------

interface DwellTimer {
  step(tileId: string | null, nowMs: number, holdMs: number): { fired: boolean; progress: number }
  reset(): void
}

/**
 * Times how long the cursor stays on one tile. After firing, that tile is
 * locked until the cursor leaves it (R6.6). There is deliberately no time
 * based re-arm: a speaker who rests their head on one spot would otherwise
 * make the board speak again and again on its own. A double letter (the LL
 * in HELLO) is made by moving off the tile and back.
 */
function createDwellTimer(): DwellTimer {
  let tile: string | null = null
  let startMs = 0
  let lockedTile: string | null = null

  return {
    step(tileId, nowMs, holdMs) {
      if (tileId !== lockedTile) lockedTile = null
      if (tileId === null) {
        tile = null
        return { fired: false, progress: 0 }
      }
      if (tileId === lockedTile) {
        tile = null
        return { fired: false, progress: 0 }
      }
      if (tileId !== tile) {
        tile = tileId
        startMs = nowMs
      }
      const progress = Math.min(1, (nowMs - startMs) / holdMs)
      if (progress < 1) return { fired: false, progress }

      lockedTile = tileId
      tile = null
      return { fired: true, progress: 1 }
    },
    reset() {
      tile = null
      lockedTile = null
    },
  }
}

// ---------------------------------------------------------------------------
// Gestures
// ---------------------------------------------------------------------------

export function createDwellGesture(dwellMs: number = DEFAULT_DWELL_MS): SelectionGesture {
  const timer = createDwellTimer()
  return {
    mode: 'dwell',
    onFrame(state) {
      if (state.pointer.frozen) {
        timer.reset()
        return IDLE
      }
      const { fired, progress } = timer.step(state.hoveredTileId, state.timestampMs, dwellMs)
      const tileId = state.hoveredTileId
      return {
        event: fired && tileId ? { tileId, gestureType: 'dwell', timestampMs: state.timestampMs } : null,
        progress,
        targetTileId: tileId,
      }
    },
    reset: () => timer.reset(),
  }
}

/**
 * Long blink (R6.3): close both eyes for the calibrated hold, then open them.
 * The tile under the cursor when the eyes BEGAN to close is selected, because
 * the head often dips during a blink. Natural blinks are shorter than the hold
 * and never select; very long closures belong to the emergency detector.
 */
export function createLongBlinkGesture(holdMs: number): SelectionGesture {
  let closedSinceMs: number | null = null
  let target: string | null = null
  let lastHovered: string | null = null

  return {
    mode: 'longBlink',
    onFrame(state) {
      if (state.pointer.frozen) {
        closedSinceMs = null
        target = null
        return IDLE
      }
      const closed =
        state.blinkLeft > state.blinkClosedThreshold && state.blinkRight > state.blinkClosedThreshold

      if (!closed) {
        let event: SelectionEvent | null = null
        if (closedSinceMs !== null && target) {
          const held = state.timestampMs - closedSinceMs
          if (held >= holdMs && held <= LONG_BLINK_MAX_MS) {
            event = { tileId: target, gestureType: 'longBlink', timestampMs: state.timestampMs }
          }
        }
        closedSinceMs = null
        target = null
        lastHovered = state.hoveredTileId
        return { event, progress: 0, targetTileId: state.hoveredTileId }
      }

      if (closedSinceMs === null) {
        closedSinceMs = state.timestampMs
        target = lastHovered ?? state.hoveredTileId
      }
      const held = state.timestampMs - closedSinceMs
      const progress = held > LONG_BLINK_MAX_MS ? 0 : Math.min(1, held / holdMs)
      return { event: null, progress, targetTileId: target }
    },
    reset() {
      closedSinceMs = null
      target = null
      lastHovered = null
    },
  }
}

/**
 * Glance (R6.4): the board shows four huge targets. A short hold on one of
 * them selects it; the centre of the screen is a neutral resting area, so
 * the speaker can rest there without selecting anything.
 */
export function createGlanceGesture(glanceMs: number = DEFAULT_GLANCE_MS): SelectionGesture {
  const timer = createDwellTimer()
  return {
    mode: 'glance',
    onFrame(state) {
      if (state.pointer.frozen) {
        timer.reset()
        return IDLE
      }
      const { x, y } = state.pointer
      const resting = Math.hypot(x - 0.5, y - 0.5) < GLANCE_NEUTRAL_RADIUS
      const tileId = resting ? null : state.hoveredTileId
      const { fired, progress } = timer.step(tileId, state.timestampMs, glanceMs)
      return {
        event: fired && tileId ? { tileId, gestureType: 'glance', timestampMs: state.timestampMs } : null,
        progress,
        targetTileId: tileId,
      }
    },
    reset: () => timer.reset(),
  }
}

/** Switch scanning is driven by the scanner and the space bar, not by head frames. */
export function createSwitchGesture(): SelectionGesture {
  return { mode: 'switch', onFrame: () => IDLE, reset: () => undefined }
}

export const GESTURE_FACTORIES: Record<GestureMode, (opts: GestureOptions) => SelectionGesture> = {
  dwell: (o) => createDwellGesture(o.dwellMs),
  longBlink: (o) => createLongBlinkGesture(o.longBlinkHoldMs),
  glance: (o) => createGlanceGesture(o.glanceMs),
  switch: () => createSwitchGesture(),
}

export function createGesture(mode: GestureMode, opts: GestureOptions = DEFAULT_GESTURE_OPTIONS): SelectionGesture {
  return GESTURE_FACTORIES[mode](opts)
}

// ---------------------------------------------------------------------------
// Sticky hover (R6.7)
// ---------------------------------------------------------------------------

/** How far (px) the cursor may stray outside the hovered tile before hover moves on. */
export const STICKY_MARGIN_PX = 24

export interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

/**
 * Keeps the current tile hovered while the cursor is within STICKY_MARGIN_PX
 * of its edge, so small drift at a border does not reset the dwell.
 */
export function stickyHover(
  rawTileId: string | null,
  currentTileId: string | null,
  currentRect: Rect | null,
  px: number,
  py: number,
): string | null {
  if (currentTileId && currentRect && rawTileId !== currentTileId) {
    const m = STICKY_MARGIN_PX
    const inside =
      px >= currentRect.left - m && px <= currentRect.right + m &&
      py >= currentRect.top - m && py <= currentRect.bottom + m
    if (inside) return currentTileId
  }
  return rawTileId
}
