/**
 * store.ts
 * Caregiver settings and the speaker's details, kept in localStorage so the
 * board opens exactly as the caregiver left it. Every value is validated on
 * load: a corrupted or old entry falls back to defaults instead of crashing.
 */

import { useSyncExternalStore } from 'react'
import { DEFAULT_DWELL_MS, MAX_DWELL_MS, MIN_DWELL_MS, type GestureMode } from '@/input/gestures.ts'
import type { EmergencyTrigger } from '@/safety/emergency.ts'

export type Language = 'en' | 'hi'

export interface Settings {
  mode: GestureMode
  dwellMs: number
  scanMs: number
  language: Language
  voiceURI: string | null
  speechRate: number
  cloudSuggestions: boolean
  listening: boolean
  emergencyTrigger: EmergencyTrigger
  chime: boolean
  debug: boolean
}

export interface SpeakerDetails {
  name: string
  /** Comma separated, e.g. "Asha (daughter), Ravi (son)". */
  people: string
  /** Comma separated likes, e.g. "cricket, chai, old Hindi songs". */
  likes: string
  /** One phrase per line, the things this person often says. */
  phrases: string
}

export const MIN_SCAN_MS = 600
export const MAX_SCAN_MS = 4000

export const DEFAULT_SETTINGS: Settings = {
  mode: 'dwell',
  dwellMs: DEFAULT_DWELL_MS,
  scanMs: 1500,
  language: 'en',
  voiceURI: null,
  speechRate: 0.95,
  cloudSuggestions: true,
  listening: true,
  emergencyTrigger: 'lookUp',
  chime: true,
  debug: false,
}

export const DEFAULT_SPEAKER: SpeakerDetails = { name: '', people: '', likes: '', phrases: '' }

const SETTINGS_KEY = 'planchette:settings:v1'
const SPEAKER_KEY = 'planchette:speaker:v1'

const MODES: GestureMode[] = ['dwell', 'longBlink', 'glance', 'switch']
const TRIGGERS: EmergencyTrigger[] = ['lookUp', 'eyesClosed', 'off']

function clamp(n: unknown, min: number, max: number, fallback: number): number {
  return typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}

function pick<T>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : ''
}

export function parseSettings(raw: unknown): Settings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const d = DEFAULT_SETTINGS
  return {
    mode: pick(r.mode, MODES, d.mode),
    dwellMs: clamp(r.dwellMs, MIN_DWELL_MS, MAX_DWELL_MS, d.dwellMs),
    scanMs: clamp(r.scanMs, MIN_SCAN_MS, MAX_SCAN_MS, d.scanMs),
    language: pick(r.language, ['en', 'hi'] as const, d.language),
    voiceURI: typeof r.voiceURI === 'string' ? r.voiceURI : null,
    speechRate: clamp(r.speechRate, 0.6, 1.4, d.speechRate),
    cloudSuggestions: bool(r.cloudSuggestions, d.cloudSuggestions),
    listening: bool(r.listening, d.listening),
    emergencyTrigger: pick(r.emergencyTrigger, TRIGGERS, d.emergencyTrigger),
    chime: bool(r.chime, d.chime),
    debug: bool(r.debug, d.debug),
  }
}

export function parseSpeaker(raw: unknown): SpeakerDetails {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return {
    name: text(r.name, 60),
    people: text(r.people, 400),
    likes: text(r.likes, 400),
    phrases: text(r.phrases, 2000),
  }
}

function read<T>(key: string, parse: (raw: unknown) => T): T {
  try {
    const stored = window.localStorage.getItem(key)
    return parse(stored ? JSON.parse(stored) : null)
  } catch {
    return parse(null)
  }
}

function write(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage blocked (private mode): settings still work for this session.
  }
}

function createStore<T>(key: string, parse: (raw: unknown) => T) {
  let value = read(key, parse)
  const listeners = new Set<() => void>()
  return {
    get: (): T => value,
    set(patch: Partial<T>): void {
      value = parse({ ...value, ...patch })
      write(key, value)
      for (const fn of listeners) fn()
    },
    subscribe(fn: () => void): () => void {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
  }
}

export const settingsStore = createStore(SETTINGS_KEY, parseSettings)
export const speakerStore = createStore(SPEAKER_KEY, parseSpeaker)

export function useSettings(): Settings {
  return useSyncExternalStore(settingsStore.subscribe, settingsStore.get, settingsStore.get)
}

export function useSpeaker(): SpeakerDetails {
  return useSyncExternalStore(speakerStore.subscribe, speakerStore.get, speakerStore.get)
}

/** Splits a comma or newline separated field into trimmed, non empty items. */
export function listOf(field: string): string[] {
  return field
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
}
