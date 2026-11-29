import { useState } from 'react'

/** Touch only devices cannot "rest" a pointer, so they cannot take part fairly. */
export function isTouchOnly(): boolean {
  return window.matchMedia('(pointer: coarse)').matches && !window.matchMedia('(any-pointer: fine)').matches
}

/**
 * Shown instead of the challenge on phones and tablets. Nobody here is
 * enrolled in the experiment, so the data stays comparable.
 */
export function PhoneGate({ onExit }: { onExit: () => void }) {
  const [copied, setCopied] = useState(false)
  const url = window.location.origin

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className="grain flex min-h-dvh flex-col justify-between bg-ink px-6 py-10 text-bone">
      <button type="button" onClick={onExit} className="label self-start text-mute">
        Back
      </button>
      <div>
        <p className="label text-signal">One thing first</p>
        <h1 className="display mt-5 text-[clamp(3rem,14vw,6rem)]">
          Grab a <span className="accent text-signal">laptop.</span>
        </h1>
        <p className="mt-6 max-w-md text-xl leading-relaxed text-bone-2">
          The challenge is answered by resting a pointer, the way a head pointer works. A finger on a phone can't do that
          fairly, so phones sit this one out. It takes 90 seconds on any laptop or desktop.
        </p>
      </div>
      <div className="flex flex-col gap-3">
        <button type="button" onClick={() => void copy()} className="display rounded-full bg-signal px-7 py-4 text-2xl text-ink">
          {copied ? 'Link copied' : 'Copy the link for later'}
        </button>
        <p className="mono text-center text-sm text-mute">{url}</p>
      </div>
    </div>
  )
}
