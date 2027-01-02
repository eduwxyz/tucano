// The bar of Tucano na tela (src/main/screen-ask.ts), in its own window over any app.
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter/opsz.css'
import '../styles.css'
import './ask.css'
import { Ask } from './Ask'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Ask />
  </StrictMode>
)
