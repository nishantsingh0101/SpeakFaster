import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { engine } from '@/input/inputEngine.ts'
import { useEngineSnapshot } from '@/input/useEngine.ts'

export type DwellTone = 'reply' | 'quiet' | 'signal' | 'key'

interface DwellTileProps {
  id: string
  onSelect: () => void
  children: ReactNode
  tone?: DwellTone
  className?: string
  label?: string
  /** Called when someone clicks instead of resting, to remind them how it works. */
  onClickInstead?: () => void
}

const TONES: Record<DwellTone, string> = {
  reply: 'bg-ink-2 text-bone border-bone/15',
  quiet: 'bg-transparent text-bone-2 border-bone/20',
  signal: 'bg-signal text-ink border-signal',
  key: 'bg-ink-2 text-bone border-bone/10',
}

/**
 * A tile chosen by resting the pointer on it (or the head pointer), never by
 * clicking: that is the whole point of the challenge. The keyboard still works
 * (Enter or Space on a focused tile) so nobody is locked out.
 */
export function DwellTile({ id, onSelect, children, tone = 'reply', className = '', label, onClickInstead }: DwellTileProps) {
  const snap = useEngineSnapshot()
  const [hits, setHits] = useState(0)
  const onSelectRef = useRef(onSelect)

  useEffect(() => {
    onSelectRef.current = onSelect
  }, [onSelect])

  useEffect(
    () =>
      engine.onSelect((tileId) => {
        if (tileId !== id) return
        setHits((n) => n + 1)
        onSelectRef.current()
      }),
    [id],
  )

  const hovered = snap.hoveredTileId === id
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      engine.select(id, 'key')
    }
  }

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={label}
      data-tile-id={id}
      onKeyDown={onKeyDown}
      onClick={onClickInstead}
      className={[
        'relative isolate flex select-none items-center overflow-hidden rounded-[22px] border px-6 py-5 text-left outline-none transition-[transform,border-color,background-color] duration-200',
        TONES[tone],
        hovered ? 'border-signal! scale-[1.015]' : '',
        className,
      ].join(' ')}
    >
      {/* Dwell progress fills from the left, written by the engine as --dwell. */}
      <span
        aria-hidden
        className={`pointer-events-none absolute inset-0 -z-10 origin-left ${tone === 'signal' ? 'bg-ink/20' : 'bg-signal/20'}`}
        style={{ transform: 'scaleX(var(--dwell, 0))' }}
      />
      {hits > 0 && <span key={hits} aria-hidden className="pop pointer-events-none absolute inset-0 rounded-[22px] ring-4 ring-signal" />}
      <span className="relative w-full">{children}</span>
    </div>
  )
}
