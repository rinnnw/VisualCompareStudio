import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { useStore } from './store'
import { mediaRegistry } from './core/media'
import './styles.css'

// Opt-in hook for automated tests / debugging: open the app with `?debug`.
if (new URLSearchParams(location.search).has('debug')) {
  ;(window as unknown as Record<string, unknown>).__vcs = { useStore, mediaRegistry }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
