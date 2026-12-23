import { useDiagram } from '../state/store.ts'
import { Dialog } from './Dialog.tsx'
import { EvidenceOption } from './EvidenceOption.tsx'
import { ExternalLinksOmitted } from './ExternalLinksOmitted.tsx'
import type { ShareActions, ShareSheet as Sheet } from './share.ts'

/**
 * The sheet that sends the next version of this diagram's team link: what changed, in a line, what
 * the watchers will be told of it, and the warning where another publish got there first. It is
 * drawn only where the link is this person's own; a teammate's copy is Share's to offer. The settings
 * of the link — its title, its lifetime, its channels, its stopping — stand apart, in `LinkSettings`.
 */

export function PublishSheet({ sheet, actions }: { sheet: Sheet; actions: ShareActions }) {
  // The comments of the drawing go with the link, the file being what the link carries. A comment has a name in it,
  // which is worth knowing before the version goes out. Read before the guard: hooks do not wait.
  const commentCount = useDiagram((state) => state.model.comments?.length ?? 0)
  const own = sheet.team ?? null
  if (own === null) return null
  const lines = own.summary?.split('\n').filter((line) => line !== '') ?? []

  return (
    <Dialog title={sheet.teamTitle?.trim() ? `Publish update to ${sheet.teamTitle.trim()}` : 'Publish update'} onClose={actions.close}>
      <div className="share">
        {own.version !== null && (
          <p className="share__note">
            Version {own.version} is what your team opens. Publishing makes the next one.
          </p>
        )}
        <label className="field">
          <span className="field__label">What changed, in a line</span>
          <input
            id="share-note"
            className="text-input"
            maxLength={140}
            placeholder="e.g. Payments now writes to the outbox."
            value={own.note}
            onChange={(event) => actions.setTeamNote(event.target.value)}
          />
        </label>
        <p className="share__note">
          {(sheet.teamDays ?? 90) === 90
            ? 'Team links last 90 days by default. Publishing restarts that.'
            : `Works for ${sheet.teamDays} days. Publishing restarts that.`}
        </p>
        {lines.length > 0 && (
          <>
            <p className="share__note">Watchers will be told:</p>
            <ul className="share__summary">
              {lines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </>
        )}
        <EvidenceOption sheet={sheet} actions={actions} />
        <ExternalLinksOmitted />
        {commentCount > 0 && (
          <p className="dialog__text">
            {commentCount} {commentCount === 1 ? 'comment goes' : 'comments go'} with the link. A comment carries the name of whoever wrote it.
          </p>
        )}
        {own.conflict && (
          <div className="share__conflict">
            <p className="share__note is-warning" role="status">
              Someone published a newer version just now.
            </p>
            <button type="button" className="button" disabled={own.publishing} onClick={actions.reloadLatest}>
              Reload the latest
            </button>
          </div>
        )}
        {sheet.trouble && (
          <p className="share__note is-warning" role="status">
            {sheet.trouble}
          </p>
        )}

        <div className="dialog__actions">
          <button type="button" className="button" onClick={actions.linkSettings}>
            Link settings…
          </button>
          <button type="button" className="button" onClick={actions.shareCopy}>
            Share a copy…
          </button>
          <span className="dialog__spacer" />
          <button type="button" className="button" onClick={actions.close}>
            Close
          </button>
          <button
            type="button"
            className="button button--primary"
            disabled={own.publishing || !sheet.teamReady}
            onClick={() => actions.publishTeam(own.note)}
          >
            {own.publishing ? 'Publishing…' : 'Publish update'}
          </button>
        </div>
      </div>
    </Dialog>
  )
}
