/**
 * alarm.ts
 * A loud two tone alarm made with the Web Audio API. No audio file, no
 * network: it works offline and cannot fail to load.
 *
 * Browsers only allow audio after a user gesture, so unlockAudio() is called
 * on the first click anywhere (the caregiver always clicks during setup).
 */

const TONES_HZ = [880, 660] as const
const TONE_MS = 450
const VOLUME = 0.35

let ctx: AudioContext | null = null
let timer: number | null = null
let osc: OscillatorNode | null = null
let gain: GainNode | null = null

function getContext(): AudioContext | null {
  if (ctx) return ctx
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  try {
    ctx = new Ctor()
  } catch {
    ctx = null
  }
  return ctx
}

/** Call from any user gesture so the alarm can sound later without one. */
export function unlockAudio(): void {
  const c = getContext()
  if (c && c.state === 'suspended') void c.resume().catch(() => undefined)
}

export function isAlarmPlaying(): boolean {
  return timer !== null
}

export function startAlarm(): void {
  if (timer !== null) return
  const c = getContext()
  if (!c) return
  void c.resume().catch(() => undefined)

  gain = c.createGain()
  gain.gain.value = VOLUME
  gain.connect(c.destination)
  osc = c.createOscillator()
  osc.type = 'square'
  osc.frequency.value = TONES_HZ[0]
  osc.connect(gain)
  osc.start()

  let step = 0
  timer = window.setInterval(() => {
    step += 1
    if (osc) osc.frequency.setValueAtTime(TONES_HZ[step % TONES_HZ.length] ?? 880, c.currentTime)
  }, TONE_MS)
}

/** A short, soft confirmation chime for selections (R6.6). */
export function playSelectChime(): void {
  const c = getContext()
  if (!c || c.state !== 'running') return
  const g = c.createGain()
  g.gain.setValueAtTime(0.0001, c.currentTime)
  g.gain.exponentialRampToValueAtTime(0.12, c.currentTime + 0.01)
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.25)
  g.connect(c.destination)
  const o = c.createOscillator()
  o.type = 'sine'
  o.frequency.value = 740
  o.connect(g)
  o.start()
  o.stop(c.currentTime + 0.26)
}

export function stopAlarm(): void {
  if (timer !== null) window.clearInterval(timer)
  timer = null
  try {
    osc?.stop()
  } catch {
    // already stopped
  }
  osc?.disconnect()
  gain?.disconnect()
  osc = null
  gain = null
}
