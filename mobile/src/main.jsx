import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@shared/styles/zoomable-image.css'
import './index.css'
import App from './App.jsx'
import { installBackButton } from './backButton.js'

// Pages manage their own scroll position (the reader restores the reading position).
window.history.scrollRestoration = 'manual'
installBackButton()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
