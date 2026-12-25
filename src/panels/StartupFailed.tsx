/**
 * Shown in place of the app when a file it needs to start did not load, or when another tab kept saving while it started.
 * Only a reload tries again.
 *
 * Its styles are in crash.css, which CrashBoundary loads for the whole page. Importing them here too would load them, and
 * the tokens they import, before the app's own styles and change which rules win.
 */
export function StartupFailed({ savesKeptChanging }: { savesKeptChanging: boolean }) {
  return (
    <div className="crash" role="alert">
      <div className="crash__card">
        <h1 className="crash__title">Sruja could not finish loading</h1>
        <p className="crash__text">
          {savesKeptChanging
            ? 'Your diagrams were being saved in another tab while this one opened. Wait a moment, then reload. The diagrams saved in this browser are still here.'
            : 'Part of the app did not arrive. Check your connection, then reload. The diagrams saved in this browser are still here.'}
        </p>
        <div className="crash__actions">
          <button type="button" className="button button--primary" onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      </div>
    </div>
  )
}
