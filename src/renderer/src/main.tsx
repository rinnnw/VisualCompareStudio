import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { useStore } from './store'
import { exactRegistry, mediaRegistry, proxyRegistry } from './core/media'
import './styles.css'

// Opt-in hook for automated tests / debugging: open the app with `?debug`.
if (new URLSearchParams(location.search).has('debug')) {
  ;(window as unknown as Record<string, unknown>).__vcs = { useStore, mediaRegistry, exactRegistry, proxyRegistry }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
