import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import type { ReactNode } from 'react'
import { App } from './App'
import { ConnectorViewAlone } from './components/ConnectorViewAlone'
import { ServerBar } from './components/Servers'
import { start, useStore, windowless } from './store'
import { viewAlone } from '../../shared/connector-views'
import { paintOmarchyEarly } from './omarchy'
import '@fontsource-variable/inter/opsz.css'
import '@fontsource-variable/nunito/wght.css' // the first run's headings
import '@fontsource-variable/bricolage-grotesque/opsz.css' // the Loja's cover titles
import './styles.css'
import './skins.css'
import './desktop.css'
import './docs.css'
import './leve.css'
import './leve-team.css'
import './leve-team-home.css'
import './leve-team-org.css'
import './leve-team-people.css'
import './leve-team-shared.css'
import './store.css'
import './completo.css'
import './work.css'

paintOmarchyEarly()
void start()
const alone = windowless() ? viewAlone(location.search) : undefined

// Switching the language draws everything again, in the new one.
function Root(): ReactNode {
  const language = useStore((s) => s.settings.language)
  if (alone) return <ConnectorViewAlone key={language} id={alone} />
  return (
    <>
      <App key={language} />
      <ServerBar key={`bar-${language}`} />
    </>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>
)
