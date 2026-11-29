import { Component, type ErrorInfo, type ReactNode } from 'react'

interface State {
  failed: boolean
}

/**
 * A crash must never leave a blank screen in front of someone who cannot
 * reach a keyboard. This shows a large restart button instead; the alarm
 * module lives outside React, so an alarm already sounding keeps sounding.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { failed: false }

  static getDerivedStateFromError(): State {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[planchette] screen crashed', error, info.componentStack)
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children
    return (
      <div className="flex bg-ink h-dvh flex-col items-center justify-center gap-6 px-6 text-center">
        <p className="display text-5xl">Something went wrong.</p>
        <p className="max-w-md text-lg text-bone-2">The board needs a moment to restart. Your settings and calibration are saved.</p>
        <button type="button" onClick={() => window.location.reload()} className="min-h-[120px] min-w-[240px] rounded-2xl border bg-signal px-8 py-5 text-xl font-bold text-ink">
          Restart the board
        </button>
      </div>
    )
  }
}
