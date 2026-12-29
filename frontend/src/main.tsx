import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// The global styles come first, so that the styles of each component can build on them.
import './styles/fonts.css'
import './styles/tokens.css'
import './styles/base.css'
import { wakeServer } from './api/client'
import { App } from './app/App'
import { ignoreDoublePresses } from './shared/doublePress'
import { addFullFonts } from './shared/fonts'
import { measure } from './shared/measure'

const root = document.getElementById('root')
if (!root) throw new Error('index.html has no #root element.')

ignoreDoublePresses()
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Both are needed soon, but not for the first screen.
window.addEventListener('load', () => {
  void addFullFonts()
  wakeServer()
  measure('visit', {})
})
