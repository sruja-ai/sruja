import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import { CrashBoundary } from './panels/CrashBoundary.tsx'
import { exposeStoresInDevelopment } from './state/devHandle.ts'

exposeStoresInDevelopment()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <CrashBoundary>
      <App />
    </CrashBoundary>
  </StrictMode>,
)
