import { useState } from 'react'
import { requestCamera } from '@/input/camera.ts'
import type { CameraErrorKind } from '@/input/camera.ts'

interface Props {
  onGranted: (stream: MediaStream) => void
}

interface ErrorInfo {
  heading: string
  body: string
  steps?: string[]
}

function errorInfo(kind: CameraErrorKind): ErrorInfo {
  switch (kind) {
    case 'PermissionDenied':
      return {
        heading: 'Camera access was blocked',
        body: 'Planchette needs your camera to track head movements. No video ever leaves this device.',
        steps: [
          'Look for a camera icon in your browser address bar and click it.',
          'Choose "Allow" for camera access, then click the button below.',
        ],
      }
    case 'NoCameraFound':
      return {
        heading: 'No camera found',
        body: 'Planchette could not find a camera on this device. Please connect a webcam and try again.',
      }
    case 'CameraInUse':
      return {
        heading: 'Camera is in use by another app',
        body: 'Another application is using the camera. Please close video calling apps, other browser tabs using the camera, or any other camera software, then try again.',
      }
    case 'Unknown':
      return {
        heading: 'Could not start the camera',
        body: 'Something unexpected went wrong. Please try again, or reload the page.',
      }
  }
}

export default function CameraPermission({ onGranted }: Props): React.JSX.Element {
  const [errorKind, setErrorKind] = useState<CameraErrorKind | null>(null)
  const [busy, setBusy] = useState(false)

  async function handleRequest(): Promise<void> {
    setBusy(true)
    setErrorKind(null)
    const result = await requestCamera()
    setBusy(false)
    if (result.ok) {
      onGranted(result.stream)
    } else {
      setErrorKind(result.error.kind)
    }
  }

  const info = errorKind ? errorInfo(errorKind) : null

  return (
    <div
      className="wood text-parchment min-h-screen flex flex-col items-center justify-center gap-8 px-6 py-12"
    >
      <h1 className="engraved text-3xl md:text-4xl">
        Planchette needs your camera
      </h1>

      {!info && (
        <p className="max-w-md text-center text-lg">
          Your camera lets Planchette track small head movements so you can
          control the board. No video ever leaves this device.
        </p>
      )}

      {info && (
        <div
          role="alert"
          className="max-w-md w-full rounded-lg p-6 flex flex-col gap-4"
          style={{ background: 'var(--color-surface)', borderLeft: '4px solid var(--color-warning)' }}
        >
          <h2 className="text-xl font-semibold" style={{ color: 'var(--color-warning)' }}>
            {info.heading}
          </h2>
          <p>{info.body}</p>
          {info.steps && (
            <ol className="list-decimal list-inside flex flex-col gap-2">
              {info.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          )}
        </div>
      )}

      <button
        type="button"
        onClick={() => void handleRequest()}
        disabled={busy}
        className="px-8 py-4 rounded-lg text-lg font-semibold disabled:opacity-50"
        style={{
          background: 'var(--color-brass)',
          color: 'var(--color-wood)',
          minWidth: '120px',
          minHeight: '120px',
        }}
      >
        {busy ? 'Starting camera...' : errorKind ? 'Try again' : 'Allow camera'}
      </button>
    </div>
  )
}
