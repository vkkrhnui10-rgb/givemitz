import './lib/polyfills' // first: browser functions newer than iOS 16.4 / Firefox 114 (AbortSignal.any)
import './features/a11y/prefs' // before anything is drawn: what this visitor chose in the accessibility menu
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/tokens.css'
import './styles/base.css'
import './styles/fonts.css'
import './styles/system.css'
import App from './App'
import { watchLinks } from './lib/prefetch'
import { watchBlocked } from './lib/blocked'
import { registerShell } from './features/participant/pwa' // ws-participant: PWA app shell

// frameElement is only readable when the page around us is ours; anywhere else the scrollbar stays.
try { if (window.frameElement) document.documentElement.classList.add('in-phone') } catch { /* someone else's page */ }

watchBlocked()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
registerShell()
watchLinks()
