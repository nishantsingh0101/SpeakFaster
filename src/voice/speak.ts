/**
 * speak.ts
 * Thin wrapper over speechSynthesis (structure.md: components never touch the
 * browser API directly). It tracks whether Planchette is speaking so the
 * listener can pause and never transcribe its own voice (echo guard).
 */

import type { Language } from '@/settings/store.ts'

export interface SpeakOptions {
  language: Language
  voiceURI: string | null
  rate: number
}

const LANG_TAGS: Record<Language, string[]> = {
  en: ['en-IN', 'en-GB', 'en-US', 'en'],
  hi: ['hi-IN', 'hi'],
}

let speaking = false
const listeners = new Set<(speaking: boolean) => void>()

function setSpeaking(next: boolean): void {
  if (speaking === next) return
  speaking = next
  for (const fn of listeners) fn(next)
}

export function isSpeechSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window
}

export function isSpeaking(): boolean {
  return speaking
}

export function onSpeakingChange(fn: (speaking: boolean) => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function listVoices(): SpeechSynthesisVoice[] {
  return isSpeechSupported() ? window.speechSynthesis.getVoices() : []
}

/** The chosen voice if it still exists, else the best match for the language. */
export function pickVoice(voices: SpeechSynthesisVoice[], language: Language, voiceURI: string | null): SpeechSynthesisVoice | null {
  const chosen = voiceURI ? voices.find((v) => v.voiceURI === voiceURI) : undefined
  if (chosen && chosen.lang.toLowerCase().startsWith(language)) return chosen
  for (const tag of LANG_TAGS[language]) {
    const match = voices.find((v) => v.lang.toLowerCase().startsWith(tag.toLowerCase()))
    if (match) return match
  }
  return null
}

/** Speaks text and resolves when done (or immediately if speech is unavailable). */
export function speak(text: string, opts: SpeakOptions): Promise<void> {
  const clean = text.trim()
  if (!isSpeechSupported() || clean.length === 0) return Promise.resolve()

  const synth = window.speechSynthesis
  synth.cancel()

  return new Promise((resolve) => {
    const utterance = new SpeechSynthesisUtterance(clean)
    const voice = pickVoice(synth.getVoices(), opts.language, opts.voiceURI)
    if (voice) utterance.voice = voice
    utterance.lang = voice?.lang ?? LANG_TAGS[opts.language][0] ?? 'en-IN'
    utterance.rate = opts.rate

    const done = (): void => {
      setSpeaking(false)
      resolve()
    }
    utterance.onstart = () => setSpeaking(true)
    utterance.onend = done
    utterance.onerror = done
    // Mark as speaking right away so the listener pauses before the first sound.
    setSpeaking(true)
    synth.speak(utterance)
  })
}

export function stopSpeaking(): void {
  if (!isSpeechSupported()) return
  window.speechSynthesis.cancel()
  setSpeaking(false)
}
