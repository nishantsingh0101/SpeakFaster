import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { engine } from '@/input/inputEngine.ts'
import { useEngineSnapshot } from '@/input/useEngine.ts'
import { loadCalibration } from '@/profile/profile.ts'
import { speak, stopSpeaking } from '@/voice/speak.ts'
import { completeWord, predictWords } from '@/suggest/predict.ts'
import type { Suggestion } from '@/suggest/ranking.ts'
import CameraPermission from '@/onboarding/CameraPermission.tsx'
import CalibrationFlow, { type PoseSource } from '@/onboarding/CalibrationFlow.tsx'
import { EVENTS, assignArm, flush, participantId, prepareFlagsmith, track, type Assignment } from '@/experiment/flagsmith.ts'
import { PERSONA, pickScenarios, type Scenario } from '@/experiment/scenarios.ts'
import { repliesFor } from '@/experiment/replies.ts'
import { summarise, type Answer } from '@/experiment/scoring.ts'
import { DwellTile } from './DwellTile.tsx'
import { PointerRing } from './PointerRing.tsx'
import { ResultCard } from './ResultCard.tsx'

type Phase = 'brief' | 'camera' | 'loading' | 'calibrate' | 'warmup' | 'round' | 'spell' | 'confirm' | 'done'

const DWELL_MS = 900
const DONE_KEY = 'speakfaster:done:v1'
const CLICK_HINT_MS = 1800

function alreadyTookPart(): boolean {
  try {
    return window.localStorage.getItem(DONE_KEY) === '1'
  } catch {
    return false
  }
}

function markTookPart(): void {
  try {
    window.localStorage.setItem(DONE_KEY, '1')
  } catch {
    // Storage blocked: they could be counted twice, which Flagsmith's identity still limits.
  }
}

interface ChallengeProps {
  onExit: () => void
}

export function Challenge({ onExit }: ChallengeProps) {
  const id = useMemo(() => participantId(), [])
  const rounds = useMemo(() => pickScenarios(id), [id])
  const repeat = useMemo(() => alreadyTookPart(), [])
  const snap = useEngineSnapshot()

  const [phase, setPhase] = useState<Phase>('brief')
  const [assignment, setAssignment] = useState<Assignment | null>(null)
  const [roundIndex, setRoundIndex] = useState(0)
  const [replies, setReplies] = useState<Suggestion[] | null>(null)
  const [answers, setAnswers] = useState<Answer[]>([])
  const [pending, setPending] = useState<Omit<Answer, 'meant'> | null>(null)
  const [clickHint, setClickHint] = useState(false)
  const roundStart = useRef(0)

  const scenario: Scenario | undefined = rounds[roundIndex]

  // Connect to Flagsmith while they read the briefing, so starting is instant.
  useEffect(() => {
    void prepareFlagsmith(id)
  }, [id])

  useEffect(() => {
    engine.configure({ mode: 'dwell', dwellMs: DWELL_MS, scanMs: 1500, emergencyTrigger: 'off', chime: true })
    engine.setEmergencyArmed(false)
    return () => {
      engine.stop()
      stopSpeaking()
    }
  }, [])

  // Head path: once tracking runs, reuse a saved calibration or calibrate.
  useEffect(() => {
    if (phase !== 'loading' || snap.status !== 'running') return
    let cancelled = false
    void loadCalibration()
      .catch(() => null)
      .then((saved) => {
        if (cancelled) return
        if (saved) {
          engine.setCalibration(saved)
          setPhase('warmup')
        } else {
          setPhase('calibrate')
        }
      })
    return () => {
      cancelled = true
    }
  }, [phase, snap.status])

  // Each round starts exactly once: clock, the question out loud, replies for this board.
  // Going to the spelling board and back does not restart it.
  const roundToken = useRef(0)
  const startRound = useCallback(
    (index: number, a: Assignment) => {
      const s = rounds[index]
      if (!s) return
      const token = ++roundToken.current
      roundStart.current = performance.now()
      setRoundIndex(index)
      setReplies(null)
      setPhase('round')
      void speak(s.question, { language: 'en', voiceURI: null, rate: 1 })
      void repliesFor(a.arm, s).then((out) => {
        if (token !== roundToken.current) return
        if (out.aiFallback && a.source === 'flagsmith') track('ai_fallback', 1)
        setReplies(out.replies)
      })
    },
    [rounds],
  )

  const showClickHint = useCallback(() => {
    setClickHint(true)
    window.setTimeout(() => setClickHint(false), CLICK_HINT_MS)
  }, [])

  const startMouse = (): void => {
    engine.startMouse()
    setPhase('warmup')
  }

  const begin = useCallback(async () => {
    const a = await assignArm(id)
    // Someone who already finished plays again as practice, so nobody is counted twice.
    const final: Assignment = repeat ? { ...a, source: 'practice' } : a
    setAssignment(final)
    if (final.source === 'flagsmith') track(EVENTS.headPointer, snap.source === 'camera' ? 1 : 0)
    setAnswers([])
    startRound(0, final)
  }, [id, repeat, startRound, snap.source])

  const answer = useCallback(
    (text: string, via: Answer['via']) => {
      if (!scenario) return
      const seconds = (performance.now() - roundStart.current) / 1000
      void speak(text, { language: 'en', voiceURI: null, rate: 1 })
      setPending({ scenarioId: scenario.id, seconds, via, text })
      setPhase('confirm')
    },
    [scenario],
  )

  const confirm = useCallback(
    (meant: boolean) => {
      if (!pending) return
      const done: Answer = { ...pending, meant }
      const counted = assignment?.source === 'flagsmith'
      if (counted) {
        track(EVENTS.answerSeconds, Number(done.seconds.toFixed(2)))
        track(EVENTS.meantIt, meant ? 1 : 0)
        track(EVENTS.spelled, done.via === 'spelled' ? 1 : 0)
      }
      const next = [...answers, done]
      setAnswers(next)
      setPending(null)
      if (roundIndex + 1 < rounds.length && assignment) {
        startRound(roundIndex + 1, assignment)
      } else {
        if (counted) {
          track(EVENTS.completed)
          markTookPart()
        }
        void flush()
        engine.stop()
        setPhase('done')
      }
    },
    [pending, assignment, answers, roundIndex, rounds.length, startRound],
  )

  const poseSource = useMemo<PoseSource>(
    () => ({
      getPose: () => {
        const raw = engine.getRawFrame()
        return raw ? { yaw: raw.yaw, pitch: raw.pitch, faceLost: raw.faceLost } : { yaw: 0, pitch: 0, faceLost: true }
      },
      getBlinks: () => {
        const raw = engine.getRawFrame()
        return { blinkLeft: raw?.blinkLeft ?? 0, blinkRight: raw?.blinkRight ?? 0 }
      },
      videoEl: phase === 'calibrate' ? engine.getVideoElement() : null,
      getFaceInfo: () => ({ faceLost: engine.getRawFrame()?.faceLost ?? true, faceWidthFraction: engine.getFaceWidthFraction() }),
    }),
    [phase],
  )

  const pointerOn = ['warmup', 'round', 'spell', 'confirm'].includes(phase)

  return (
    <div className={`min-h-dvh bg-ink text-bone ${pointerOn && snap.source === 'mouse' ? 'cursor-none' : ''}`}>
      {phase === 'brief' && <Brief repeat={repeat} onMouse={startMouse} onHead={() => setPhase('camera')} onExit={onExit} />}

      {phase === 'camera' && (
        <>
          <CameraPermission
            onGranted={(stream) => {
              void engine.startCamera(stream)
              setPhase('loading')
            }}
          />
          <div className="fixed inset-x-0 bottom-6 flex justify-center gap-3">
            <button type="button" onClick={() => setPhase('brief')} className="label rounded-full border border-bone/30 px-5 py-3">
              Back
            </button>
            <button type="button" onClick={startMouse} className="label rounded-full border border-signal px-5 py-3 text-signal">
              Use the mouse instead
            </button>
          </div>
        </>
      )}

      {phase === 'loading' && (
        <Centered>
          {snap.status === 'error' ? (
            <>
              <p className="display text-4xl">Head tracking could not start here.</p>
              <button type="button" onClick={startMouse} className="label mt-8 rounded-full bg-signal px-7 py-4 text-ink">
                Use the mouse instead
              </button>
            </>
          ) : (
            <p className="display text-4xl">
              Waking the <span className="accent text-signal">camera</span>...
            </p>
          )}
        </Centered>
      )}

      {phase === 'calibrate' && (
        <CalibrationFlow
          poseSource={poseSource}
          onComplete={(data) => {
            engine.setCalibration(data)
            setPhase('warmup')
          }}
          onSkip={() => setPhase('warmup')}
        />
      )}

      {phase === 'warmup' && <Warmup onBegin={begin} onClickInstead={showClickHint} />}

      {(phase === 'round' || phase === 'spell') && scenario && (
        <RoundScreen
          index={roundIndex}
          total={rounds.length}
          scenario={scenario}
          start={roundStart}
          replies={replies}
          spelling={phase === 'spell'}
          onReply={(text) => answer(text, 'reply')}
          onSpell={() => setPhase('spell')}
          onBackToReplies={() => setPhase('round')}
          onSpoken={(text) => answer(text, 'spelled')}
          onClickInstead={showClickHint}
        />
      )}

      {phase === 'confirm' && pending && <Confirm text={pending.text} seconds={pending.seconds} onAnswer={confirm} onClickInstead={showClickHint} />}

      {phase === 'done' && assignment && <ResultCard summary={summarise(answers)} assignment={assignment} answers={answers} onExit={onExit} />}

      {pointerOn && snap.source === 'mouse' && <PointerRing />}
      <AnimatePresence>
        {clickHint && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            className="fixed inset-x-0 bottom-8 z-[75] flex justify-center"
            role="status"
          >
            <p className="display rounded-full bg-bone px-7 py-3 text-xl text-ink">
              Rest, <span className="accent">don't</span> click. Ravi can't.
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Screens
// ---------------------------------------------------------------------------

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-dvh flex-col items-center justify-center px-6 text-center">{children}</div>
}

function Brief({ repeat, onMouse, onHead, onExit }: { repeat: boolean; onMouse: () => void; onHead: () => void; onExit: () => void }) {
  const rules = [
    'Someone asks Ravi a question. You will see what he wants to say.',
    'Say it with the board. Rest the pointer on a reply to choose it.',
    'Never click. If no reply fits, spell it.',
  ]
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.15fr_1fr]">
      <div className="flex flex-col justify-between gap-12 p-6 md:p-12">
        <button type="button" onClick={onExit} className="label self-start text-mute hover:text-bone">
          Back to the experiment
        </button>
        <div>
          <p className="label text-signal">Your role</p>
          <h1 className="display mt-5 text-[clamp(3.6rem,9vw,9rem)]">
            You are <span className="accent text-signal">Ravi.</span>
          </h1>
          <p className="mt-6 max-w-xl text-xl leading-relaxed text-bone-2">
            {PERSONA.age}, with ALS. You understand everything, but you can't speak and you can't use your hands. Your wife Meera
            and your daughter Asha are with you. You love cricket and masala chai.
          </p>
        </div>
        <ol className="space-y-4 border-t border-bone/15 pt-8">
          {rules.map((r, i) => (
            <li key={r} className="flex gap-5 text-lg">
              <span className="display tnum text-2xl text-signal">0{i + 1}</span>
              <span className="text-bone-2">{r}</span>
            </li>
          ))}
        </ol>
      </div>

      <div className="flex flex-col justify-center gap-4 bg-ink-2 p-6 md:p-12">
        {repeat && (
          <p className="mb-2 rounded-2xl border border-signal/40 p-4 text-bone-2">
            You already took part, thank you. This run is practice and won't be counted.
          </p>
        )}
        <p className="label text-mute">How will you point?</p>
        <button type="button" onClick={onMouse} className="group rounded-[28px] bg-signal p-8 text-left text-ink">
          <span className="label opacity-70">Recommended · 90 seconds</span>
          <span className="display mt-3 block text-5xl">With the mouse</span>
          <span className="mt-3 block text-lg">The mouse stands in for a head pointer. You choose by resting, never by clicking.</span>
        </button>
        <button type="button" onClick={onHead} className="rounded-[28px] border border-bone/20 p-8 text-left transition-colors hover:border-bone">
          <span className="label text-mute">Harder · uses your webcam</span>
          <span className="display mt-3 block text-5xl">With your head</span>
          <span className="mt-3 block text-lg text-bone-2">Turn your head to move the pointer, the way Ravi would. Video never leaves your browser.</span>
        </button>
        <p className="mt-4 text-sm leading-relaxed text-mute">
          Flagsmith gives you one of two boards at random. Answers are timed and recorded anonymously, and only text ever leaves
          your device.
        </p>
      </div>
    </div>
  )
}

function Warmup({ onBegin, onClickInstead }: { onBegin: () => Promise<void>; onClickInstead: () => void }) {
  const [starting, setStarting] = useState(false)
  return (
    <Centered>
      <p className="label text-signal">Practice the one move you have</p>
      <h2 className="display mt-6 max-w-4xl text-[clamp(2.8rem,6.5vw,6.5rem)]">
        Rest on the tile.
        <br />
        <span className="accent text-signal">Keep still.</span>
      </h2>
      <p className="mt-6 max-w-xl text-lg text-bone-2">The ring around the pointer fills, and the tile is chosen. That is how every answer works.</p>
      <div className="mt-12 w-full max-w-xl">
        {starting ? (
          <p className="display text-3xl text-bone-2">Getting your board...</p>
        ) : (
          <DwellTile
            id="warmup-begin"
            tone="signal"
            className="min-h-[180px] justify-center"
            onClickInstead={onClickInstead}
            onSelect={() => {
              setStarting(true)
              void onBegin()
            }}
          >
            <span className="display block text-center text-5xl">Begin</span>
          </DwellTile>
        )}
      </div>
    </Centered>
  )
}

function Stopwatch({ start }: { start: React.RefObject<number> }) {
  const [now, setNow] = useState(() => performance.now())
  useEffect(() => {
    const t = window.setInterval(() => setNow(performance.now()), 100)
    return () => window.clearInterval(t)
  }, [])
  const s = Math.max(0, (now - start.current) / 1000)
  return (
    <span className="display tnum text-5xl md:text-6xl">
      {Math.floor(s / 60)
        .toString()
        .padStart(2, '0')}
      :{(s % 60).toFixed(1).padStart(4, '0')}
    </span>
  )
}

interface RoundProps {
  index: number
  total: number
  scenario: Scenario
  start: React.RefObject<number>
  replies: Suggestion[] | null
  spelling: boolean
  onReply: (text: string) => void
  onSpell: () => void
  onBackToReplies: () => void
  onSpoken: (text: string) => void
  onClickInstead: () => void
}

function RoundScreen(p: RoundProps) {
  return (
    <div className="flex min-h-dvh flex-col">
      <div className="flex items-center justify-between border-b border-bone/10 px-6 py-4 md:px-10">
        <p className="label text-mute">
          Round <span className="text-bone">{p.index + 1}</span> / {p.total}
        </p>
        <Stopwatch start={p.start} />
        <p className="label flex items-center gap-2 text-signal">
          <span className="size-2 rounded-full bg-signal onair" /> Timing
        </p>
      </div>

      <div className="grid flex-1 gap-6 p-6 md:p-10 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,2fr)]">
        <aside className="flex flex-col gap-6">
          <div className="rounded-[26px] bg-bone p-7 text-ink">
            <p className="label opacity-60">{p.scenario.speaker} asks</p>
            <p className="display mt-4 text-[clamp(2rem,3.2vw,3.2rem)] leading-[0.95]">{p.scenario.question}</p>
          </div>
          <div className="rounded-[26px] border-2 border-dashed border-signal/70 p-7">
            <p className="label text-signal">What Ravi wants to say</p>
            <p className="accent mt-3 text-[clamp(1.8rem,2.6vw,2.6rem)] leading-tight">{p.scenario.intention}</p>
          </div>
        </aside>

        <section className="flex min-h-0 flex-col gap-4">
          {p.spelling ? (
            <SpellBoard onSpoken={p.onSpoken} onBack={p.onBackToReplies} onClickInstead={p.onClickInstead} />
          ) : (
            <>
              <div className="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-2">
                {p.replies
                  ? p.replies.map((r, i) => (
                      <DwellTile key={`${p.index}-${r.id}`} id={`reply-${i}`} onSelect={() => p.onReply(r.text)} onClickInstead={p.onClickInstead} className="min-h-[150px]">
                        <span className="block text-[clamp(1.4rem,2.2vw,2.1rem)] font-bold leading-snug">{r.text}</span>
                      </DwellTile>
                    ))
                  : [0, 1, 2, 3].map((i) => (
                      <div key={i} className="flex min-h-[150px] items-center rounded-[22px] border border-dashed border-bone/15 px-6">
                        <span className="label text-mute">{i === 0 ? 'Writing replies...' : ''}</span>
                      </div>
                    ))}
              </div>
              <DwellTile id="spell" tone="quiet" onSelect={p.onSpell} onClickInstead={p.onClickInstead} className="min-h-[96px] justify-center">
                <span className="display block text-center text-3xl">None of these · spell it</span>
              </DwellTile>
            </>
          )}
        </section>
      </div>
    </div>
  )
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')

function SpellBoard({ onSpoken, onBack, onClickInstead }: { onSpoken: (text: string) => void; onBack: () => void; onClickInstead: () => void }) {
  const [message, setMessage] = useState('')
  const personal = [...PERSONA.people, ...PERSONA.likes].flatMap((w) => w.split(/[\s()]+/)).filter((w) => w.length > 2)
  const predictions = predictWords(message, personal)
  const keys: { id: string; label: string; act: () => void; wide?: boolean; tone?: 'signal' | 'quiet' }[] = [
    ...LETTERS.map((l) => ({ id: `key-${l}`, label: l, act: () => setMessage((m) => m + l.toLowerCase()) })),
    { id: 'key-space', label: 'Space', act: () => setMessage((m) => (m.endsWith(' ') || !m ? m : `${m} `)), tone: 'quiet' as const },
    { id: 'key-del', label: 'Delete', act: () => setMessage((m) => m.slice(0, -1)), tone: 'quiet' as const },
    { id: 'key-back', label: 'Replies', act: onBack, tone: 'quiet' as const },
    { id: 'key-speak', label: 'Speak', act: () => message.trim() && onSpoken(message.trim()), tone: 'signal' as const },
  ]
  return (
    <div className="flex flex-1 flex-col gap-3">
      <div className="flex min-h-[76px] items-center rounded-[22px] bg-bone px-6 text-[clamp(1.6rem,2.6vw,2.4rem)] font-bold text-ink" aria-live="polite">
        {message || <span className="opacity-40">Spell it, letter by letter</span>}
        <span className="blink ml-1 inline-block h-[1.1em] w-[3px] bg-signal" aria-hidden />
      </div>
      <div className="grid grid-cols-4 gap-3">
        {[0, 1, 2, 3].map((i) => {
          const w = predictions[i]
          return w ? (
            <DwellTile key={`p-${w}`} id={`predict-${i}`} tone="quiet" onSelect={() => setMessage((m) => completeWord(m, w))} onClickInstead={onClickInstead} className="min-h-[64px] justify-center">
              <span className="block text-center text-xl font-bold">{w}</span>
            </DwellTile>
          ) : (
            <div key={`e-${i}`} className="min-h-[64px] rounded-[22px] border border-dashed border-bone/10" />
          )
        })}
      </div>
      <div className="grid flex-1 grid-cols-6 gap-2.5 md:grid-cols-10">
        {keys.map((k) => (
          <DwellTile key={k.id} id={k.id} tone={k.tone ?? 'key'} onSelect={k.act} onClickInstead={onClickInstead} className="min-h-[64px] justify-center px-2! py-2!">
            <span className={`block text-center ${k.label.length === 1 ? 'display text-3xl' : 'label text-sm'}`}>{k.label}</span>
          </DwellTile>
        ))}
      </div>
    </div>
  )
}

function Confirm({ text, seconds, onAnswer, onClickInstead }: { text: string; seconds: number; onAnswer: (meant: boolean) => void; onClickInstead: () => void }) {
  return (
    <Centered>
      <p className="label text-mute">Ravi said, after {seconds.toFixed(1)} seconds</p>
      <p className="accent mt-6 max-w-4xl text-[clamp(2.4rem,5vw,4.6rem)] leading-tight">“{text}”</p>
      <h2 className="display mt-12 text-[clamp(2rem,4vw,3.6rem)]">Did that say what he meant?</h2>
      <div className="mt-10 grid w-full max-w-3xl grid-cols-2 gap-4">
        <DwellTile id="meant-yes" tone="signal" onSelect={() => onAnswer(true)} onClickInstead={onClickInstead} className="min-h-[150px] justify-center">
          <span className="display block text-center text-5xl">Yes</span>
        </DwellTile>
        <DwellTile id="meant-no" tone="quiet" onSelect={() => onAnswer(false)} onClickInstead={onClickInstead} className="min-h-[150px] justify-center">
          <span className="display block text-center text-5xl">Not quite</span>
        </DwellTile>
      </div>
    </Centered>
  )
}
