import { useEffect, useRef, useState, type ReactNode } from 'react'
import { motion, useMotionValueEvent, useScroll, useTransform } from 'motion/react'
import { Header, Marquee } from './Chrome.tsx'
import { useLiveResults, MIN_PER_ARM, type ArmNumbers, type LiveResults } from './useLiveResults.ts'
import { formatChance } from '@/experiment/scoring.ts'
import { Evidence } from './Evidence.tsx'

interface LandingProps {
  onStart: () => void
}

export function Landing({ onStart }: LandingProps) {
  const live = useLiveResults()
  return (
    <div id="top" className="grain bg-ink text-bone">
      <Header onStart={onStart} />
      <Hero onStart={onStart} live={live} />
      <Marquee items={['Yes, please', "I'm cold", 'Call Asha', 'Not now', 'Turn it down', 'I love you', 'My back hurts']} />
      <Question />
      <Challenge onStart={onStart} />
      <Results live={live} />
      <Evidence />
      <UnderTheHood />
      <Footer onStart={onStart} />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Hero: scroll turns 8 words a minute into 150
// ---------------------------------------------------------------------------

function Hero({ onStart, live }: LandingProps & { live: LiveResults }) {
  const ref = useRef<HTMLElement>(null)
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end end'] })
  const wpm = useTransform(scrollYProgress, [0.1, 0.62], [8, 150], { clamp: true })
  const [count, setCount] = useState(8)
  useMotionValueEvent(wpm, 'change', (v) => setCount(Math.round(v)))

  const firstCaption = useTransform(scrollYProgress, [0.2, 0.36], [1, 0])
  const secondCaption = useTransform(scrollYProgress, [0.52, 0.66], [0, 1])
  const numberScale = useTransform(scrollYProgress, [0, 0.62], [1, 0.86])
  const people = live.state === 'live' ? live.arms.phrase_bank.people + live.arms.ai_replies.people : null
  const fast = count > 100

  return (
    <section ref={ref} className="relative h-[230vh]">
      <div className="sticky top-0 flex h-dvh flex-col justify-between overflow-hidden px-5 pb-8 pt-24 md:px-10 md:pb-10 md:pt-28">
        <div className="flex items-start justify-between gap-6">
          <p className="label max-w-[15rem] text-mute">A live experiment on Flagsmith, for people who cannot speak</p>
          <p className="label flex items-center gap-2 text-signal">
            <span className="size-2 rounded-full bg-signal onair" />
            {people === null ? 'Experiment open' : `${people} people so far`}
          </p>
        </div>

        <div className="relative">
          <motion.div style={{ opacity: firstCaption }} className="absolute right-0 top-[18%] hidden w-[min(34rem,40vw)] lg:block">
            <EyeTyping />
          </motion.div>
          <h1 className="display text-[clamp(2.6rem,7.4vw,7.6rem)] text-bone">
            Some people <span className="accent text-signal">speak</span> at
          </h1>
          <motion.div style={{ scale: numberScale }} className="origin-left">
            <span
              className={`display tnum block text-[clamp(9rem,28vw,25rem)] leading-[0.78] transition-colors duration-500 ${fast ? 'text-bone' : 'text-signal'}`}
              aria-label={`${count} words a minute`}
            >
              {count}
            </span>
          </motion.div>
          <div className="mt-2 flex flex-wrap items-end justify-between gap-6">
            <p className="display text-[clamp(2rem,5vw,4.6rem)]">Words a minute.</p>
            <div className="relative h-16 w-full max-w-md md:h-20">
              <motion.p style={{ opacity: firstCaption }} className="absolute inset-0 text-lg leading-snug text-bone-2 md:text-xl">
                With ALS, a stroke or cerebral palsy, many people answer by spelling with their eyes. Eight words a minute.
              </motion.p>
              <motion.p style={{ opacity: secondCaption }} className="absolute inset-0 text-lg leading-snug text-bone-2 md:text-xl">
                You speak at a hundred and fifty. The gap is where people stop being asked.
              </motion.p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <button type="button" onClick={onStart} className="group flex items-center gap-4 rounded-full bg-signal py-2 pl-7 pr-2 text-ink">
            <span className="display text-xl md:text-2xl">Take the challenge</span>
            <span className="grid size-11 place-items-center rounded-full bg-ink text-signal transition-transform group-hover:translate-x-1 md:size-12">
              <Arrow />
            </span>
          </button>
          <p className="label text-mute">Scroll to close the gap</p>
        </div>
      </div>
    </section>
  )
}

const EYE_MESSAGE = 'I AM COLD'
/** About 8 words a minute: 40 characters a minute, so one letter every 1.5 seconds. */
const EYE_LETTER_MS = 1500
const EYE_ROWS = ['ABCDEFG', 'HIJKLMN', 'OPQRSTU', 'VWXYZ_']

/**
 * What 8 words a minute looks like: an eye gaze keyboard spelling a short
 * sentence one letter at a time, with a gaze dot drifting to each key.
 */
function EyeTyping() {
  const [typed, setTyped] = useState(0)
  const [started] = useState(() => performance.now())
  const [now, setNow] = useState(() => performance.now())

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduced) {
      setTyped(EYE_MESSAGE.length)
      return
    }
    const t = window.setInterval(() => setTyped((n) => (n >= EYE_MESSAGE.length + 2 ? 0 : n + 1)), EYE_LETTER_MS)
    const c = window.setInterval(() => setNow(performance.now()), 100)
    return () => {
      window.clearInterval(t)
      window.clearInterval(c)
    }
  }, [])

  const target = EYE_MESSAGE[Math.min(typed, EYE_MESSAGE.length - 1)] ?? 'A'
  const key = target === ' ' ? '_' : target
  const elapsed = ((now - started) / 1000) % ((EYE_MESSAGE.length + 3) * (EYE_LETTER_MS / 1000))

  return (
    <div className="rounded-[26px] border border-bone/15 bg-ink-2/80 p-6 backdrop-blur-sm">
      <div className="flex items-center justify-between">
        <p className="label text-mute">Typing with the eyes</p>
        <p className="mono text-sm text-signal">{elapsed.toFixed(1)}s</p>
      </div>
      <p className="display mt-4 min-h-[3.2rem] text-5xl tracking-wide">
        {EYE_MESSAGE.slice(0, typed)}
        <span className="blink text-signal">|</span>
      </p>
      <div className="mt-5 space-y-2">
        {EYE_ROWS.map((row) => (
          <div key={row} className="flex gap-2">
            {row.split('').map((ch) => (
              <span
                key={ch}
                className={`grid size-10 place-items-center rounded-lg text-sm font-bold transition-colors duration-700 ${
                  ch === key && typed < EYE_MESSAGE.length ? 'bg-signal text-ink' : 'bg-ink-3 text-mute'
                }`}
              >
                {ch === '_' ? '␣' : ch}
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

function Arrow() {
  return (
    <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden>
      <path d="M4 12h15M13 5l7 7-7 7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

// ---------------------------------------------------------------------------
// The question
// ---------------------------------------------------------------------------

function Reveal({ children, className = '', delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 40 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.25 }}
      transition={{ duration: 0.8, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  )
}

function Question() {
  const arms = [
    {
      letter: 'A',
      key: 'phrase_bank',
      name: 'The phrase bank',
      tag: 'Control',
      points: ['Nothing leaves the device.', 'Zero wait. Ready instantly.', 'Ranked guesses, not written for you.'],
    },
    {
      letter: 'B',
      key: 'ai_replies',
      name: 'AI replies',
      tag: 'Variant',
      points: ['Written for the exact question.', 'About a second to arrive.', 'Sends the words (never video) to a model.'],
    },
  ]
  return (
    <section id="question" className="bg-bone px-5 py-24 text-ink md:px-10 md:py-36">
      <Reveal>
        <p className="label text-ink/60">The question</p>
        <h2 className="display mt-6 text-[clamp(3rem,8.4vw,9rem)]">
          Should a talking board
          <br />
          ask the <span className="accent text-signal">cloud?</span>
        </h2>
      </Reveal>

      <div className="mt-16 grid gap-px bg-ink/15 md:mt-24 md:grid-cols-2">
        {arms.map((arm, i) => (
          <Reveal key={arm.key} delay={i * 0.12} className="bg-bone">
            <div className="flex h-full flex-col gap-8 py-10 md:px-10 md:py-14">
              <div className="flex items-start justify-between">
                <span className="display stroke-ink text-[clamp(8rem,16vw,14rem)] leading-none">{arm.letter}</span>
                <span className="label rounded-full border border-ink/30 px-3 py-1.5">{arm.tag}</span>
              </div>
              <div>
                <p className="display text-[clamp(2rem,3.4vw,3.2rem)]">{arm.name}</p>
                <p className="mono mt-2 text-sm text-ink/55">reply_mode = {arm.key}</p>
              </div>
              <ul className="space-y-3 border-t border-ink/15 pt-6 text-lg">
                {arm.points.map((p) => (
                  <li key={p} className="flex gap-3">
                    <span className="mt-2.5 size-1.5 shrink-0 rounded-full bg-signal" />
                    {p}
                  </li>
                ))}
              </ul>
            </div>
          </Reveal>
        ))}
      </div>

      <Reveal className="mt-16 grid gap-10 md:mt-24 md:grid-cols-[1fr_1.2fr]">
        <p className="display text-[clamp(1.8rem,3vw,3rem)]">
          Nobody <span className="accent">knows.</span>
        </p>
        <p className="max-w-2xl text-xl leading-relaxed text-ink/80">
          Written-for-you replies should be more relevant. But they take a moment to arrive, and they send words to the
          cloud. For a person who cannot speak, which one lets them answer faster and still say what they mean? We are
          finding out with real people, and Flagsmith Experimentation decides.
        </p>
      </Reveal>
    </section>
  )
}

// ---------------------------------------------------------------------------
// The challenge
// ---------------------------------------------------------------------------

function Challenge({ onStart }: LandingProps) {
  const steps = [
    ['Become Ravi.', "He is 62 and has ALS. He can't speak, and he can't use his hands."],
    ['Hear the question.', 'Meera or Asha asks him something. You will see what he wants to say.'],
    ['Rest, don’t click.', 'Rest the pointer on a reply for a moment to choose it, the way a head pointer works. Or use your webcam and your head.'],
    ['Get your time.', 'Flagsmith quietly gives you one of two boards. At the end you see which, and how you did.'],
  ]
  return (
    <section id="challenge" className="bg-olive px-5 py-24 md:px-10 md:py-36">
      <Reveal className="flex flex-wrap items-end justify-between gap-8">
        <div>
          <p className="label text-mute">The challenge · 90 seconds</p>
          <h2 className="display mt-6 text-[clamp(3rem,8vw,8.6rem)]">
            Four answers.
            <br />
            <span className="accent text-signal">No hands.</span>
          </h2>
        </div>
        <button type="button" onClick={onStart} className="label rounded-full border border-bone px-7 py-4 text-sm transition-colors hover:bg-bone hover:text-ink">
          Start now
        </button>
      </Reveal>

      <ol className="mt-16 grid gap-px bg-bone/10 md:mt-24 md:grid-cols-2 xl:grid-cols-4">
        {steps.map(([title, body], i) => (
          <Reveal key={title} delay={i * 0.08} className="bg-olive">
            <li className="flex h-full flex-col justify-between gap-16 py-8 md:p-8">
              <span className="display tnum text-[5.5rem] leading-none text-signal">0{i + 1}</span>
              <div>
                <p className="display text-3xl">{title}</p>
                <p className="mt-3 text-lg leading-relaxed text-bone-2">{body}</p>
              </div>
            </li>
          </Reveal>
        ))}
      </ol>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Live results from Flagsmith
// ---------------------------------------------------------------------------

const NO_DATA = '…'
const EMPTY_ARM: ArmNumbers = { people: 0, secondsPerAnswer: null, meantRate: null, spelledRate: null }

function feedMessage(state: 'loading' | 'off' | 'error'): string {
  if (state === 'loading') return 'Asking Flagsmith for the latest numbers...'
  return 'Every answer is being recorded in Flagsmith. The scoreboard fills in as soon as the live feed connects.'
}

function fmtSeconds(v: number | null): string {
  return v === null ? NO_DATA : `${v.toFixed(1)}s`
}
function fmtPct(v: number | null): string {
  return v === null ? NO_DATA : `${Math.round(v * 100)}%`
}

function ArmColumn({ letter, name, n }: { letter: string; name: string; n: ArmNumbers }) {
  const rows: [string, string][] = [
    ['Seconds per answer', fmtSeconds(n.secondsPerAnswer)],
    ['Said what they meant', fmtPct(n.meantRate)],
    ['Gave up and spelled', fmtPct(n.spelledRate)],
  ]
  return (
    <div className="border-t border-bone/20 pt-8">
      <div className="flex items-baseline justify-between">
        <p className="display text-3xl md:text-4xl">
          <span className="text-signal">{letter}</span> · {name}
        </p>
        <p className="label text-mute">{n.people} people</p>
      </div>
      <div
        className="mt-4 h-1.5 overflow-hidden rounded-full bg-bone/10"
        role="progressbar"
        aria-label={`${name}: ${n.people} of the ${MIN_PER_ARM} people Flagsmith needs`}
        aria-valuemin={0}
        aria-valuemax={MIN_PER_ARM}
        aria-valuenow={Math.min(n.people, MIN_PER_ARM)}
      >
        <div className="h-full bg-signal transition-[width] duration-700" style={{ width: `${Math.min(100, (n.people / MIN_PER_ARM) * 100)}%` }} />
      </div>
      <p className="label mt-2 text-mute">{n.people >= MIN_PER_ARM ? 'Enough for Flagsmith to call it' : `${MIN_PER_ARM - n.people} to go before Flagsmith calls it`}</p>
      <dl className="mt-8 space-y-6">
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-end justify-between gap-6 border-b border-bone/10 pb-4">
            <dt className="text-lg text-bone-2">{k}</dt>
            <dd className="display tnum text-[clamp(2.6rem,5vw,4.6rem)] leading-none">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

function Verdict({ live }: { live: Extract<LiveResults, { state: 'live' }> }) {
  if (live.neededForVerdict > 0) {
    return (
      <p className="text-xl leading-relaxed text-bone-2">
        Flagsmith calls a winner once each board has {MIN_PER_ARM} people. It needs{' '}
        <span className="text-signal">{live.neededForVerdict} more</span> on the quieter board. One of them could be you.
      </p>
    )
  }
  if (live.speedProbability === null) return <p className="text-xl text-bone-2">Flagsmith is computing the result.</p>
  const p = Math.round(live.speedProbability * 100)
  return (
    <p className="text-xl leading-relaxed text-bone-2">
      Flagsmith puts the chance that AI replies are faster than the phrase bank at{' '}
      <span className="text-signal">{formatChance(live.speedProbability)}</span>.
      {p >= 95 ? ' That clears the 95% bar: AI replies win.' : p <= 5 ? ' The phrase bank wins.' : ' Not decided yet.'}
    </p>
  )
}

/** The fairness check the pre-registration asks for: is the split still close to 50/50? */
function SplitCheck({ live }: { live: Extract<LiveResults, { state: 'live' }> }) {
  const a = live.arms.phrase_bank.people
  const b = live.arms.ai_replies.people
  if (a + b === 0) return null
  const p = live.srmPValue
  const broken = p !== null && p < SRM_ALARM
  return (
    <p className="label mt-6 text-mute">
      Split check: {a} vs {b} people.{' '}
      {p === null ? 'Flagsmith runs its sample ratio test once enough people take part.' : broken ? (
        <span className="text-signal">Flagsmith's sample ratio test flags the split (p = {p.toFixed(3)}). Results are not trusted until it is explained.</span>
      ) : (
        `Flagsmith's sample ratio test finds no problem (p = ${p.toFixed(2)}).`
      )}
    </p>
  )
}

/** Below this, Flagsmith's sample ratio test says the split is broken. */
const SRM_ALARM = 0.01

function Results({ live }: { live: LiveResults }) {
  return (
    <section id="results" className="bg-ink px-5 py-24 md:px-10 md:py-36">
      <Reveal>
        <p className="label flex items-center gap-2 text-signal">
          <span className="size-2 rounded-full bg-signal onair" /> Live results
        </p>
        <h2 className="display mt-6 text-[clamp(3rem,8vw,8.6rem)]">
          Straight from <span className="accent text-signal">Flagsmith.</span>
        </h2>
      </Reveal>

      <div className="mt-16 md:mt-24">
        <div className="grid gap-14 md:grid-cols-2 md:gap-20">
          <ArmColumn letter="A" name="Phrase bank" n={live.state === 'live' ? live.arms.phrase_bank : EMPTY_ARM} />
          <ArmColumn letter="B" name="AI replies" n={live.state === 'live' ? live.arms.ai_replies : EMPTY_ARM} />
        </div>
        <div className="mt-14 max-w-3xl">
          {live.state === 'live' ? (
            <>
              <Verdict live={live} />
              <SplitCheck live={live} />
              <p className="label mt-4 text-mute">Updated {new Date(live.updatedAt).toLocaleTimeString()} · refreshes every minute</p>
            </>
          ) : (
            <p className="text-xl leading-relaxed text-bone-2">{feedMessage(live.state)}</p>
          )}
        </div>
      </div>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Under the hood
// ---------------------------------------------------------------------------

function UnderTheHood() {
  const parts: [string, string, string][] = [
    ['Flag', 'reply_mode', 'A multivariate flag. Control is the phrase bank; the variation ai_replies is the AI board. It decides which board you get.'],
    ['Exposure', 'getExperimentFlag()', 'Reading the flag records that you saw your board, under a stable anonymous id.'],
    ['Metrics', 'trackEvent()', 'answer_seconds (mean, lower wins) · meant_it (mean, higher wins) · spelled_instead (guardrail) · challenge_completed.'],
    ['Decision', 'Bayesian engine', 'Flagsmith compares the boards and calls a winner above a 95% chance to beat control.'],
    ['Ship', 'The same flag', 'When the experiment ends, the winning board rolls out to everyone through reply_mode. No redeploy.'],
    ['Privacy', 'Text only', 'Your camera never leaves your browser. Only the question text goes to the model on the AI board.'],
  ]
  return (
    <section id="flagsmith" className="bg-bone px-5 py-24 text-ink md:px-10 md:py-36">
      <Reveal>
        <p className="label text-ink/60">Under the hood</p>
        <h2 className="display mt-6 text-[clamp(3rem,8vw,8.6rem)]">
          One flag.
          <br />
          <span className="accent text-signal">One honest</span> answer.
        </h2>
      </Reveal>
      <div className="mt-16 grid gap-px bg-ink/15 md:mt-24 md:grid-cols-2 xl:grid-cols-3">
        {parts.map(([label, code, body], i) => (
          <Reveal key={label} delay={(i % 3) * 0.08} className="bg-bone">
            <div className="flex h-full flex-col gap-6 py-8 md:p-8">
              <p className="label text-signal">{label}</p>
              <p className="mono text-xl">{code}</p>
              <p className="text-lg leading-relaxed text-ink/75">{body}</p>
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  )
}

function Footer({ onStart }: LandingProps) {
  return (
    <footer className="relative overflow-hidden bg-ink px-5 pb-10 pt-28 md:px-10 md:pt-40">
      <Reveal>
        <p className="label text-mute">Ninety seconds. Four answers. One data point that matters.</p>
        <button type="button" onClick={onStart} className="group mt-8 block text-left">
          <span className="display block text-[clamp(4rem,15vw,15rem)] leading-[0.82] transition-colors group-hover:text-signal">
            Speak
          </span>
          <span className="display stroke-bone block text-[clamp(4rem,15vw,15rem)] leading-[0.82]">
            faster.
          </span>
        </button>
      </Reveal>
      <div className="mt-20 flex flex-wrap items-end justify-between gap-6 border-t border-bone/15 pt-6">
        <p className="label text-mute">Built on Flagsmith Experimentation · Toggle Wars, Track 01</p>
        <p className="label text-mute">A communication aid experiment, not a medical device</p>
      </div>
    </footer>
  )
}
