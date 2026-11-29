import { useEffect, useRef } from 'react'
import { engine } from '@/input/inputEngine.ts'

const SIZE = 64
const R = 26
const C = 2 * Math.PI * R

/**
 * The pointer during the challenge: a dot with a ring that fills while you
 * rest. Moved by writing a transform every frame, never through React state.
 */
export function PointerRing() {
  const ref = useRef<HTMLDivElement>(null)
  const ringRef = useRef<SVGCircleElement>(null)

  useEffect(
    () =>
      engine.onFrame((f) => {
        const el = ref.current
        if (!el) return
        el.style.transform = `translate3d(${f.px - SIZE / 2}px, ${f.py - SIZE / 2}px, 0)`
        el.style.opacity = f.frozen ? '0.35' : '1'
        ringRef.current?.setAttribute('stroke-dashoffset', String(C * (1 - f.progress)))
      }),
    [],
  )

  return (
    <div ref={ref} aria-hidden className="pointer-events-none fixed left-0 top-0 z-[70] will-change-transform" style={{ width: SIZE, height: SIZE }}>
      <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`}>
        <circle cx={SIZE / 2} cy={SIZE / 2} r={R} fill="none" stroke="rgb(236 233 223 / 0.25)" strokeWidth="2" />
        <circle
          ref={ringRef}
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={R}
          fill="none"
          stroke="#ff5a2c"
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={C}
          strokeDashoffset={C}
          transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
        />
        <circle cx={SIZE / 2} cy={SIZE / 2} r="5" fill="#ff5a2c" />
      </svg>
    </div>
  )
}
