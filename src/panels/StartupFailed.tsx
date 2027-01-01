import { useT } from '../i18n/useT.ts'

/**
 * Shown in place of the app when a file it needs to start did not load, or when another tab kept saving while it started.
 * Only a reload tries again.
 *
 * Its styles are in crash.css, which CrashBoundary loads for the whole page. Importing them here too would load them, and
 * the tokens they import, before the app's own styles and change which rules win.
 */
export function StartupFailed({ savesKeptChanging }: { savesKeptChanging: boolean }) {
  const t = useT()
  return (
    <div className="crash" role="alert">
      <div className="crash__card">
        <h1 className="crash__title">{t('startup.unloaded.title')}</h1>
        <p className="crash__text">
          {savesKeptChanging ? t('startup.unloaded.savesChanging') : t('startup.unloaded.notArrived')}
        </p>
        {!savesKeptChanging && (
          <a className="crash__text" href="https://sruja.ai/system-design-review-checklist/" target="_blank" rel="noreferrer">
            {t('startup.unloaded.checklist')}
          </a>
        )}
        <div className="crash__actions">
          <button type="button" className="button button--primary" onClick={() => window.location.reload()}>
            {t('startup.unloaded.reload')}
          </button>
        </div>
      </div>
    </div>
  )
}
