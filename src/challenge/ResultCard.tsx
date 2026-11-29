import { useState } from 'react'
import { motion } from 'motion/react'
import type { Assignment } from '@/experiment/flagsmith.ts'
import { SCENARIOS } from '@/experiment/scenarios.ts'
import type { Answer, Summary } from '@/experiment/scoring.ts'
import { useLiveResults } from '@/landing/useLiveResults.ts'

interface ResultCardProps {
  summary: Summary
  assignment: Assignment
  answers: Answer[]
  onExit: () => void
}

const BOARD = {
  phrase_bank: { letter: 'A', name: 'the phrase bank', note: 'Private and instant, ranked from a fixed bank of phrases.' },
  ai_replies: { letter: 'B', name: 'AI replies', note: 'Written for each question by a language model.' },
} as const

const SHARE_TEXT = 'I tried to answer four questions without speaking or using my hands. Can you beat my time?'

export function ResultCard({ summary, assignment, answers, onExit }: ResultCardProps) {
  const live = useLiveResults()
  const [copied, setCopied] = useState(false)
  const board = BOARD[assignment.arm]
  const url = window.location.origin
  const other = assignment.arm === 'phrase_bank' ? 'ai_replies' : 'phrase_bank'
  const othersAvg = live.state === 'live' ? live.arms[other].secondsPerAnswer : null

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(`${SHARE_TEXT} ${url}`)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  const stats: [string, string][] = [
    ['Seconds per answer', summary.averageSeconds.toFixed(1)],
    ['Words a minute', Math.round(summary.wordsPerMinute).toString()],
    ['Said what you meant', `${Math.round(summary.meantRate * 100)}%`],
  ]

  return (
    <div className="grain min-h-dvh px-6 py-10 md:px-12 md:py-14">
      <div className="flex items-center justify-between">
        <p className="label text-signal">Challenge complete</p>
        <button type="button" onClick={onExit} className="label text-mute hover:text-bone">
          Back to the experiment
        </button>
      </div>

      <motion.h1
        initial={{ opacity: 0, y: 30 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
        className="display mt-10 text-[clamp(3.4rem,9vw,9rem)]"
      >
        You spoke at <span className="text-signal">{Math.round(summary.wordsPerMinute)}</span>
        <br />
        <span className="accent">words a minute.</span>
      </motion.h1>

      <div className="mt-14 grid gap-px bg-bone/15 md:grid-cols-3">
        {stats.map(([k, v], i) => (
          <motion.div
            key={k}
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.25 + i * 0.1 }}
            className="bg-ink py-6 md:px-8"
          >
            <p className="label text-mute">{k}</p>
            <p className="display tnum mt-3 text-7xl">{v}</p>
          </motion.div>
        ))}
      </div>

      <div className="mt-14 grid gap-10 lg:grid-cols-2">
        <div className="rounded-[28px] bg-bone p-8 text-ink">
          <p className="label opacity-60">Your board, chosen by Flagsmith</p>
          <p className="display mt-4 text-5xl">
            <span className="text-signal">{board.letter}</span> · {board.name}
          </p>
          <p className="mt-3 text-lg opacity-75">{board.note}</p>
          <p className="mt-6 border-t border-ink/15 pt-5 text-lg">
            {assignment.source === 'practice'
              ? 'This run was practice, so it was not counted.'
              : othersAvg !== null
                ? `People on the other board are averaging ${othersAvg.toFixed(1)} seconds per answer.`
                : 'Your answers are now part of the experiment. Thank you.'}
          </p>
        </div>

        <ol className="space-y-4">
          {answers.map((a) => {
            const s = SCENARIOS.find((x) => x.id === a.scenarioId)
            return (
              <li key={a.scenarioId} className="border-b border-bone/10 pb-4">
                <div className="flex items-baseline justify-between gap-6">
                  <p className="text-bone-2">{s?.question}</p>
                  <p className="display tnum text-2xl text-signal">{a.seconds.toFixed(1)}s</p>
                </div>
                <p className="accent mt-1 text-2xl">
                  “{a.text}” {a.via === 'spelled' && <span className="label ml-2 not-italic text-mute">spelled</span>}
                </p>
              </li>
            )
          })}
        </ol>
      </div>

      <div className="mt-16 border-t border-bone/15 pt-10">
        <p className="display text-[clamp(2rem,4vw,3.6rem)]">
          Flagsmith needs <span className="accent text-signal">100 people.</span> Send it to three.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <button type="button" onClick={() => void copy()} className="label rounded-full bg-signal px-6 py-3.5 text-ink">
            {copied ? 'Link copied' : 'Copy the link'}
          </button>
          <a
            className="label rounded-full border border-bone/30 px-6 py-3.5 hover:border-bone"
            href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(SHARE_TEXT)}&url=${encodeURIComponent(url)}`}
            target="_blank"
            rel="noreferrer"
          >
            Share on X
          </a>
          <a
            className="label rounded-full border border-bone/30 px-6 py-3.5 hover:border-bone"
            href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`}
            target="_blank"
            rel="noreferrer"
          >
            Share on LinkedIn
          </a>
        </div>
      </div>
    </div>
  )
}
