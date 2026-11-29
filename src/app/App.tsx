import { useEffect, useState } from 'react'
import Lenis from 'lenis'
import { Landing } from '@/landing/Landing.tsx'
import { Preloader } from '@/landing/Chrome.tsx'
import { Challenge } from '@/challenge/Challenge.tsx'
import { PhoneGate, isTouchOnly } from '@/challenge/PhoneGate.tsx'
import { unlockAudio } from '@/safety/alarm.ts'

type Route = 'landing' | 'challenge'

function routeFromHash(): Route {
  return window.location.hash.startsWith('#/challenge') ? 'challenge' : 'landing'
}

/** Smooth scrolling for the landing page only; the challenge must never scroll under the pointer. */
function useSmoothScroll(enabled: boolean): void {
  useEffect(() => {
    if (!enabled || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const lenis = new Lenis({ duration: 1.1, anchors: { offset: -40 } })
    let raf = 0
    const loop = (t: number): void => {
      lenis.raf(t)
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(raf)
      lenis.destroy()
    }
  }, [enabled])
}

export default function App() {
  const [route, setRoute] = useState<Route>(routeFromHash)

  useEffect(() => {
    const onHash = (): void => setRoute(routeFromHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  // The first click unlocks audio, so the selection chime can play later.
  useEffect(() => {
    const unlock = (): void => unlockAudio()
    window.addEventListener('pointerdown', unlock)
    return () => window.removeEventListener('pointerdown', unlock)
  }, [])

  useSmoothScroll(route === 'landing')

  const go = (next: Route): void => {
    window.location.hash = next === 'challenge' ? '#/challenge' : ''
    window.scrollTo(0, 0)
    setRoute(next)
  }

  return (
    <>
      <Preloader />
      {route === 'landing' ? (
        <Landing onStart={() => go('challenge')} />
      ) : isTouchOnly() ? (
        <PhoneGate onExit={() => go('landing')} />
      ) : (
        <Challenge onExit={() => go('landing')} />
      )}
    </>
  )
}
