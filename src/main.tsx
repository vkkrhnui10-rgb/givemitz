import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/tokens.css'
import './styles/base.css'
import './styles/fonts.css'
import './styles/system.css'
import App from './App'
import { registerShell } from './features/participant/pwa' // ws-participant: PWA app shell

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
registerShell()
