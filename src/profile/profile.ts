/**
 * profile.ts
 * Speaker profile schema and IndexedDB persistence.
 * This is the single source of truth for all persisted user data.
 */

import type { PointerCalibration } from '@/input/pointer.ts'

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------

export interface CalibrationData {
  /** Calibration-driven direction anchors for pointer mapping. */
  pointer: PointerCalibration
  /** Yaw at the centre dot (neutral pose). */
  neutralYaw: number
  /** Pitch at the centre dot (neutral pose). */
  neutralPitch: number
  /** Median of passively observed natural blinks during calibration. */
  naturalBlinkDurationMs: number
  /** max(400, 2 * naturalBlinkDurationMs) */
  longBlinkThresholdMs: number
  /** Typical blendshape score with eyes open (can be > 0 for droopy eyelids). */
  openEyeBaseline: number
  /** Blendshape score above which the eye is treated as "closed". */
  blinkClosedThreshold: number
}

export interface SpeakerProfile {
  name: string
  language: 'en' | 'hi'
  calibration: CalibrationData | null
  usualPhrases: string[]
}

const DEFAULT_PROFILE: SpeakerProfile = {
  name: '',
  language: 'en',
  calibration: null,
  usualPhrases: [],
}

// ---------------------------------------------------------------------------
// IndexedDB helpers
// ---------------------------------------------------------------------------

const DB_NAME = 'planchette'
const DB_VERSION = 1
const STORE_PROFILE = 'profile'
const PROFILE_KEY = 'speaker'

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_PROFILE)) {
        db.createObjectStore(STORE_PROFILE)
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function loadProfile(): Promise<SpeakerProfile> {
  try {
    const db = await openDB()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PROFILE, 'readonly')
      const store = tx.objectStore(STORE_PROFILE)
      const req = store.get(PROFILE_KEY)
      req.onsuccess = () => {
        const val = req.result as SpeakerProfile | undefined
        resolve(val ?? { ...DEFAULT_PROFILE })
      }
      req.onerror = () => reject(req.error)
    })
  } catch {
    return { ...DEFAULT_PROFILE }
  }
}

export async function saveProfile(profile: SpeakerProfile): Promise<void> {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PROFILE, 'readwrite')
    const store = tx.objectStore(STORE_PROFILE)
    const req = store.put(profile, PROFILE_KEY)
    req.onsuccess = () => resolve()
    req.onerror = () => reject(req.error)
  })
}

export async function saveCalibration(calibration: CalibrationData): Promise<void> {
  const profile = await loadProfile()
  await saveProfile({ ...profile, calibration })
}

export async function loadCalibration(): Promise<CalibrationData | null> {
  const profile = await loadProfile()
  return profile.calibration
}
