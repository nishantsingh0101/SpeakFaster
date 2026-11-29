import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './app/theme.css'
import App from './app/App.tsx'
import { ErrorBoundary } from './app/ErrorBoundary.tsx'

const rootEl = document.getElementById('root')
if (!rootEl) throw new Error('Root element not found')

createRoot(rootEl).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
