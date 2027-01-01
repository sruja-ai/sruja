import type { EditorDraft } from './mcp/draftView.ts'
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
import { watchProgress } from './io/watchProgress.ts'
import { resolvedTheme, storedTheme } from './state/theme.ts'

const shell = window as Window & { __srujaMcp?: string | null; __srujaStartupFailed?: () => void }
const request = shell.__srujaMcp
delete shell.__srujaMcp

if (request !== undefined || new URLSearchParams(window.location.search).getAll('mcp').includes('1')) {
  void import('./mcp/startMcp.tsx').then(({ startMcp }) => startMcp(request ?? null, startEditor)).catch(() => shell.__srujaStartupFailed?.())
} else if (/^#restricted=[A-Za-z0-9_-]{16}$/.test(location.hash)) {
  const id = location.hash.slice('#restricted='.length)
  void import('./RestrictedViewer.tsx').then(({ RestrictedViewer }) => {
    createRoot(document.getElementById('root')!).render(<RestrictedViewer id={id} />)
  }).catch(() => shell.__srujaStartupFailed?.())
} else if (location.search === '?check=1' && !location.hash) {
  // The check page mounts no app, so nothing would set the theme: it takes the one the editor would show — the
  // choice kept in the browser, else the computer's — so going from the editor to the check is not a change of colour.
  document.documentElement.dataset.theme = resolvedTheme(storedTheme(pageStorage()) ?? 'system')
  const root = createRoot(document.getElementById('root')!)
  void import('./check/ArchitectureCheck.tsx').then(({ ArchitectureCheck }) => {
    root.render(<ArchitectureCheck explore={draft => {
      history.replaceState(null, '', location.pathname)
      startEditor(root, draft)
    }} />)
  }).catch(() => shell.__srujaStartupFailed?.())
} else {
  startEditor()
}

function startEditor(root = createRoot(document.getElementById('root')!), draft?: EditorDraft) {
  reportUncaughtErrors(window)
  exposeStoresInDevelopment()
  watchProgress()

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
