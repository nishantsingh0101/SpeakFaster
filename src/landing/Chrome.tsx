import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'

const SEEN_KEY = 'speakfaster:intro:v1'
const COUNT_FROM = 8
const COUNT_TO = 150
const COUNT_MS = 1500

function introSeen(): boolean {
  try {
    return window.sessionStorage.getItem(SEEN_KEY) === '1'
  } catch {
    return true
  }
}

/**
 * The preloader counts from 8 (words a minute, typing with the eyes) to 150
 * (a normal conversation). Once per session; skipped with reduced motion.
 */
export function Preloader() {
  const [visible, setVisible] = useState(
    () => !introSeen() && !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  const [count, setCount] = useState(COUNT_FROM)

  useEffect(() => {
    if (!visible) return
    const start = performance.now()
    let raf = 0
    const tick = (now: number): void => {
      const t = Math.min(1, (now - start) / COUNT_MS)
      const eased = 1 - Math.pow(1 - t, 3)
      setCount(Math.round(COUNT_FROM + (COUNT_TO - COUNT_FROM) * eased))
      if (t < 1) raf = requestAnimationFrame(tick)
      else
        window.setTimeout(() => {
          try {
            window.sessionStorage.setItem(SEEN_KEY, '1')
          } catch {
            // Session storage blocked: the intro may show again, nothing breaks.
          }
          setVisible(false)
        }, 450)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [visible])

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="preloader"
          className="fixed inset-0 z-[100] flex flex-col justify-between bg-ink p-6 md:p-10"
          exit={{ clipPath: 'inset(0 0 100% 0)' }}
          transition={{ duration: 0.8, ease: [0.76, 0, 0.24, 1] }}
        >
          <div className="flex items-center justify-between">
            <span className="label text-mute">Speak Faster</span>
            <span className="label flex items-center gap-2 text-signal">
              <span className="size-2 rounded-full bg-signal blink" /> On air
            </span>
          </div>
          <div>
            <div className="display tnum text-[clamp(7rem,30vw,26rem)] text-bone">{count}</div>
            <div className="mt-4 flex items-end justify-between gap-6">
              <span className="accent text-[clamp(1.4rem,3vw,2.6rem)] text-bone-2">words a minute</span>
              <span className="label text-mute">{count < 40 ? 'Typing with your eyes' : count < 140 ? 'Getting there' : 'A normal conversation'}</span>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

interface HeaderProps {
  onStart: () => void
}

/** Fixed header that inverts over whatever is behind it. */
export function Header({ onStart }: HeaderProps) {
  const links: [string, string][] = [
    ['#question', 'The question'],
    ['#challenge', 'The challenge'],
    ['#results', 'Live results'],
    ['#evidence', 'The evidence'],
    ['#flagsmith', 'Under the hood'],
  ]
  return (
    <header className="fixed inset-x-0 top-0 z-50 flex items-center justify-between px-5 py-4 mix-blend-difference md:px-10 md:py-6">
      <a href="#top" className="display text-xl tracking-wide text-bone md:text-2xl">
        Speak<span className="accent ml-1 text-[1.15em] lowercase">faster</span>
      </a>
      <nav className="hidden items-center gap-8 lg:flex" aria-label="Sections">
        {links.map(([href, text]) => (
          <a key={href} href={href} className="label text-bone transition-opacity hover:opacity-60">
            {text}
          </a>
        ))}
      </nav>
      <button type="button" onClick={onStart} className="label rounded-full border border-bone px-5 py-2.5 text-bone transition-colors hover:bg-bone hover:text-ink">
        Take the challenge
      </button>
    </header>
  )
}

/** A full width band of things people need to say, endlessly scrolling. */
export function Marquee({ items, tone = 'signal' }: { items: string[]; tone?: 'signal' | 'bone' }) {
  const row = [...items, ...items]
  const colours = tone === 'signal' ? 'bg-signal text-ink' : 'bg-bone text-ink'
  return (
    <div className={`relative overflow-hidden border-y border-ink py-5 md:py-7 ${colours}`} aria-hidden>
      <div className="marquee-track flex w-max items-center gap-10 whitespace-nowrap md:gap-14">
        {row.map((t, i) => (
          <span key={i} className="flex items-center gap-10 md:gap-14">
            <span className="display text-[clamp(2.6rem,7vw,6.5rem)]">{t}</span>
            <Star />
          </span>
        ))}
      </div>
    </div>
  )
}

function Star() {
  return (
    <svg viewBox="0 0 40 40" className="size-8 md:size-12" aria-hidden>
      <path d="M20 0 L23.5 15 L40 20 L23.5 25 L20 40 L16.5 25 L0 20 L16.5 15 Z" fill="currentColor" />
    </svg>
  )
}
