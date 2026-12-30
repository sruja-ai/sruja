import type { Model } from './model/types.ts'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import { CrashBoundary } from './panels/CrashBoundary.tsx'
import { exposeStoresInDevelopment } from './state/devHandle.ts'
import { rememberBoot, resolveBoot } from './i18n/boot.ts'
import { loadCatalog } from './i18n/catalog.ts'
import { useLocale } from './i18n/localeStore.ts'
import { reportAppError, reportUncaughtErrors } from './io/errorReport.ts'
import { pageStorage } from './io/storage.ts'

const shell = window as Window & { __srujaMcp?: string | null; __srujaStartupFailed?: () => void }
const request = shell.__srujaMcp
delete shell.__srujaMcp

if (request !== undefined || new URLSearchParams(window.location.search).getAll('mcp').includes('1')) {
  document.title = 'MCP connections · Sruja'
  void import('./mcp/McpAccess.tsx').then(({ McpAccess }) => {
    const root = createRoot(document.getElementById('root')!)
    root.render(<McpAccess request={request ?? null} open={draft => {
      window.history.replaceState(null, '', window.location.pathname)
      document.title = 'Sruja'
      startEditor(root, draft)
    }} />)
  }).catch(() => shell.__srujaStartupFailed?.())
} else {
  startEditor()
}

function startEditor(root = createRoot(document.getElementById('root')!), draft?: { title: string; model: Model }) {
  reportUncaughtErrors(window)
  exposeStoresInDevelopment()

  // Resolve and load the active catalog before React mounts, so the static shell holds until the first
  // paint and a Spanish first load never flashes English. A Spanish catalog that does not arrive keeps
  // the static card on show in Spanish instead of mounting a half-translated app.
  const boot = resolveBoot(window.location.search, pageStorage())
  rememberBoot(boot)
  useLocale.setState({ locale: boot.locale })

  void loadCatalog(boot.locale).then(
    () => {
      root.render(
        <StrictMode>
          <CrashBoundary>
            <App draft={draft} />
          </CrashBoundary>
        </StrictMode>,
      )
    },
    (error: unknown) => {
      reportAppError('startup-stopped', error)
      const reveal = (window as Window & { __srujaStartupFailed?: () => void }).__srujaStartupFailed
      if (typeof reveal === 'function') reveal()
    },
  )
}
