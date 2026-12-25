import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { useDiagram } from '../state/store.ts'
import { Dialog, type DialogOpener } from './Dialog.tsx'
import { EvidenceOption } from './EvidenceOption.tsx'
import { ExternalLinksOmitted } from './ExternalLinksOmitted.tsx'
import { LinkedSystemsShared } from './LinkedSystemsShared.tsx'
import { SharedNames } from './SharedNames.tsx'
import { PUBLISH_ACCESS_LOST, whoCanOpen } from './share.ts'
import type { LinkAccessState } from './useLinkAccess.ts'
import type { ShareActions, ShareSheet as Sheet } from './share.ts'

/**
 * The sheet that sends the next version of this diagram's team link: what changed, in a line, what
 * the watchers will be told of it, and the warning where another publish got there first. It is
 * drawn only where the link is this person's own; a teammate's copy is Share's to offer. The settings
 * of the link — its title, its lifetime, its channels, its stopping — stand apart, in `LinkSettings`.
 */

export function PublishSheet({ sheet, actions, owner = true, lifetime, access, accessNotice, opener }: {
  sheet: Sheet; actions: ShareActions; owner?: boolean; lifetime?: 30 | 90 | 365; access?: LinkAccessState
  accessNotice?: ReactNode; opener?: DialogOpener
}) {
  // The comments of the drawing go with the link, the file being what the link carries. A comment has a name in it,
  // which is worth knowing before the version goes out. Read before the guard: hooks do not wait.
  const commentCount = useDiagram((state) => state.model.comments?.length ?? 0)
  const own = sheet.team ?? null
  const readOnly = access?.access?.part === 'reader' || access?.access?.part === 'invited'
  const denied = access?.denied || own?.accessLost || readOnly
  const audience = access?.access?.owned?.audience ?? access?.access?.audience
  const checking = !access || access.busy
  const canPublish = !checking && !access.trouble && !access.audienceUnconfirmed && sheet.teamReady && !own?.publishing && !own?.reloading
  const close = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (denied && document.activeElement === document.body) close.current?.focus()
  }, [denied])
  if (own === null) return null
  const lines = own.summary?.split('\n').filter((line) => line !== '') ?? []

  return (
    <Dialog title={!denied && sheet.teamTitle?.trim() ? `Publish update to ${sheet.teamTitle.trim()}` : 'Publish update'} onClose={actions.close} opener={opener}>
      <div className="share">
        {accessNotice}
        {!denied && !accessNotice && <p className="share__note" role="status">{checking ? 'Checking who can open this link…' : whoCanOpen(audience)}</p>}
        {!sheet.trouble && (access?.denied || readOnly) && <p className="share__note" role="status">{PUBLISH_ACCESS_LOST}</p>}
        {access?.trouble && (
          <p className="share__note is-warning" role="status">
            {access.trouble}{' '}
            {access.retryable && <button type="button" className="text-button" onClick={() => {
              close.current?.focus()
              access.retry()
            }}>Try again</button>}
          </p>
        )}
        {!denied && own.version !== null && (
          <p className="share__note">
            This copy is based on version {own.version}.
          </p>
        )}
        {/* What was typed stays, to be copied, when the right to publish ends. */}
        {(!denied || own.note !== '') && (
          <label className="field">
            <span className="field__label">What changed, in a line</span>
            <input
              id="share-note"
              className="text-input"
              maxLength={140}
              placeholder="e.g. Payments now writes to the outbox."
              value={own.note}
              readOnly={Boolean(denied)}
              onChange={(event) => actions.setTeamNote(event.target.value)}
            />
          </label>
        )}
        {owner && !denied && (
          <p className="share__note">{lifetime ? `Publishing renews this link for ${lifetime} days.` : 'Publishing renews the current lifetime.'}</p>
        )}
        {!denied && lines.length > 0 && (
          <>
            <p className="share__note">Watchers will be told:</p>
            <ul className="share__summary">
              {lines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </>
        )}
        {!denied && <EvidenceOption sheet={sheet} actions={actions} />}
        {!denied && <ExternalLinksOmitted />}
        {!denied && <LinkedSystemsShared />}
        {!denied && commentCount > 0 && (
          <p className="dialog__text">
            {commentCount} {commentCount === 1 ? 'comment goes' : 'comments go'} with the link. A comment carries the name of whoever wrote it.
          </p>
        )}
        {!denied && <SharedNames includeEvidence={sheet.includeEvidence} />}
        {!denied && own.conflict && (
          <div className="share__conflict">
            <p className="share__note is-warning" role="status">
              Someone published a newer version just now.
            </p>
            <button type="button" className="button" aria-disabled={own.publishing || own.reloading} onClick={() => { if (!own.publishing && !own.reloading) actions.reloadLatest() }}>
              {own.reloading ? 'Opening the latest…' : 'Reload the latest'}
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
          <button ref={close} type="button" className="button" onClick={actions.close}>
            Close
          </button>
          {!denied && (
            <button
              type="button"
              className="button button--primary"
              aria-disabled={!canPublish}
              onClick={() => { if (canPublish) actions.publishTeam(own.note, audience) }}
            >
              {own.publishing ? 'Publishing…' : 'Publish update'}
            </button>
          )}
        </div>
      </div>
    </Dialog>
  )
}
