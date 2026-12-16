import { Bell, BellRing, Check, Copy, Download, Link } from 'lucide-react'
import type { ReactNode } from 'react'
import { linkTo } from '../io/share.ts'
import { copyText } from '../io/systemClipboard.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { MyLinks } from './MyLinks.tsx'
import { Dialog } from './Dialog.tsx'
import { worksUntil } from './share.ts'
import type { ShareActions, ShareSheet as Sheet } from './share.ts'
import { asksPerson } from './shareTeam.ts'
import { ShareForm } from './ShareForm.tsx'

/**
 * The sheet for giving the open diagram a link: one that anyone can open as a copy of their own. Nothing is sent
 * until a link is asked for, and what can be done with a link is said here, where the person is looking. The asks of
 * the share service and the state behind them live in shareTeam.ts and ShareForm.tsx; this file draws the sheet.
 */

export function ShareDialog() {
  const open = useUi((state) => state.sharing)
  // Each time it opens, it starts again from what is known now.
  if (!open) return null
  return <ShareForm />
}

/**
 * The sheet itself. Everything it shows is given to it, so it can be drawn in any state it can be in; the part that
 * asks the share service is above it. `children` is the check that a person is here, drawn where the service asks for it.
 */
export function ShareSheet({ sheet, actions, children }: { sheet: Sheet; actions: ShareActions; children?: ReactNode }) {
  const { link } = sheet
  const isTeam = sheet.mode === 'team'
  // The comments of the drawing go with the link, the file being what the link carries. A comment has a name in it,
  // which is worth knowing before the link is sent to anyone.
  const commentCount = useDiagram((state) => state.model.comments?.length ?? 0)
  const busy = sheet.doing !== 'nothing'
  // Nothing can be made where the diagram is too large or the service said nothing.
  const nothingToMake = sheet.tooLarge || sheet.check === 'no-answer'
  // A proof is wanted only for an anonymous link that is about to be made, or brought up to date.
  const upToDate = !isTeam && link !== null && !link.changed
  // The team link of this sheet's own, in team mode: there the next version is published from.
  const ownLink = isTeam ? (sheet.team ?? null) : null
  // The link the active mode acts on (Copy link, Stop sharing): never the public link while in team mode, or vice versa.
  const activeLink = isTeam ? ownLink : link
  const summaryLines = ownLink?.summary?.split('\n').filter((line) => line !== '') ?? []

  const title = ownLink ? (sheet.teamTitle?.trim() ? `Publish update to ${sheet.teamTitle.trim()}` : 'Publish update') : 'Share a link'

  return (
    <Dialog title={title} onClose={actions.close}>
      <div className="share">
        <MyLinks
          onOpen={(id) => {
            void copyText(linkTo(window.location.href, { id, key: null }))
          }}
        />
        {!nothingToMake && sheet.canTeam && (
          <div className="share__modes" role="radiogroup" aria-label="Who can open the link">
            <label className="share__mode">
              <input
                id="share-mode-link"
                type="radio"
                name="share-mode"
                checked={sheet.mode === 'link'}
                onChange={() => actions.setMode('link')}
              />
              <span className="share__mode-words">
                <strong>Anyone with the link</strong>
                <span>Encrypted before it leaves this browser. We cannot read it.</span>
              </span>
            </label>
            <label className="share__mode">
              <input
                id="share-mode-team"
                type="radio"
                name="share-mode"
                checked={sheet.mode === 'team'}
                disabled={!sheet.teamReady}
                onChange={() => actions.setMode('team')}
              />
              <span className="share__mode-words">
                <strong>Only my team</strong>
                <span>Stored so signed-in teammates can open it. We can read that one.</span>
                {!sheet.teamReady && sheet.workspaceUnsure && (
                  <span className="share__note">We signed you in, but could not confirm your Workspace just now, so team links stay off. Try signing in again above.</span>
                )}
                {!sheet.teamReady && !sheet.workspaceUnsure && (
                  <span className="share__note">Sign in with a Google Workspace account to make a team link. Personal accounts cannot.</span>
                )}
              </span>
            </label>
          </div>
        )}
        {!nothingToMake && sheet.canTeam && sheet.mode === 'team' && (
          <div className="share__team">
            <label className="field">
              <span className="field__label">Title</span>
              <input
                id="share-title"
                className="text-input"
                maxLength={200}
                value={sheet.teamTitle ?? ''}
                onChange={(event) => actions.setTeamTitle(event.target.value)}
              />
            </label>
            <label className="field">
              <span className="field__label">How long the link works</span>
              <select
                id="share-days"
                className="text-input"
                value={sheet.teamDays ?? 90}
                onChange={(event) => actions.setTeamDays(Number(event.target.value) as 30 | 90 | 365)}
              >
                <option value={30}>30 days</option>
                <option value={90}>90 days</option>
                <option value={365}>365 days</option>
              </select>
            </label>
            {ownLink && (
              <label className="field">
                <span className="field__label">The link</span>
                <input id="share-team-link" className="text-input share__link" readOnly value={ownLink.url} onFocus={(event) => event.currentTarget.select()} />
              </label>
            )}
            {ownLink ? (
              <>
                <label className="field">
                  <span className="field__label">What changed, in a line</span>
                  <input
                    id="share-note"
                    className="text-input"
                    maxLength={140}
                    placeholder="e.g. Payments now writes to the outbox."
                    value={ownLink.note}
                    onChange={(event) => actions.setTeamNote(event.target.value)}
                  />
                </label>
                <p className="share__note">
                  {(sheet.teamDays ?? 90) === 90
                    ? 'Team links last 90 days by default. Publishing restarts that.'
                    : `Works for ${sheet.teamDays} days. Publishing restarts that.`}
                </p>
                {summaryLines.length > 0 && (
                  <>
                    <p className="share__note">Watchers will be told:</p>
                    <ul className="share__summary">
                      {summaryLines.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  </>
                )}
                {ownLink.conflict && (
                  <div className="share__conflict">
                    <p className="share__note is-warning" role="status">
                      Someone published a newer version just now.
                    </p>
                    <button type="button" className="button" disabled={ownLink.publishing} onClick={actions.reloadLatest}>
                      Reload the latest
                    </button>
                  </div>
                )}
                {/* The channels a publish is told on (W.4). The owner sets them, on their own link only; the url of
                   a channel is a secret the service keeps, so a channel is named by its host and last four alone. */}
                <div className="share__hooks">
                  <p className="share__note">
                    <strong>Tell a channel</strong>
                  </p>
                  <label className="field">
                    <span className="field__label">Incoming webhook URL</span>
                    <input
                      id="share-hook-url"
                      className="text-input"
                      value={sheet.hooks?.url ?? ''}
                      onChange={(event) => actions.setHookUrl(event.target.value)}
                    />
                  </label>
                  <button type="button" className="button" disabled={sheet.hooks?.adding === true} onClick={actions.addHook}>
                    {sheet.hooks?.adding === true ? 'Adding…' : 'Add'}
                  </button>
                  {(sheet.hooks?.list ?? []).map((hook) => (
                    <div key={hook.n} className="share__hook">
                      <span className="share__hook-name">
                        {hook.host} ····{hook.last4}
                      </span>
                      <button type="button" className="button" onClick={() => actions.testHook(hook.n)}>
                        Send a test
                      </button>
                      <button type="button" className="button" onClick={() => actions.removeHook(hook.n)}>
                        Remove
                      </button>
                      {hook.disabled && <p className="share__note is-warning">A hook that misses three times in a row is switched off.</p>}
                    </div>
                  ))}
                  {sheet.hooks?.trouble != null && (
                    <p className="share__note is-warning" role="status">
                      {sheet.hooks.trouble}
                    </p>
                  )}
                </div>
              </>
            ) : sheet.copy ? (
              <>
                {/* A copy of someone else's link says where it came from, and the Watch stands under it. The owner
                   needs none here: they watch their own links from the start, and stop from the Watching list in My
                   links, where every watched row carries a Stop of its own. */}
                <label className="field">
                  <span className="field__label">The link this copy came from</span>
                  <input id="share-copy-link" className="text-input share__link" readOnly value={sheet.copy.url} onFocus={(event) => event.currentTarget.select()} />
                </label>
                <button
                  type="button"
                  className={sheet.copy.watching ? 'button is-on' : 'button'}
                  aria-pressed={sheet.copy.watching}
                  onClick={actions.toggleCopyWatch}
                >
                  {sheet.copy.watching ? <BellRing size={14} aria-hidden="true" /> : <Bell size={14} aria-hidden="true" />}
                  {sheet.copy.watching ? 'Watching' : 'Watch'}
                </button>
                {sheet.copy.trouble !== null && (
                  <p className="share__note is-warning" role="status">
                    {sheet.copy.trouble}
                  </p>
                )}
              </>
            ) : (
              <p className="share__note">Team links last 90 days by default. Your team is the Workspace you signed in to.</p>
            )}
          </div>
        )}
        {!nothingToMake && commentCount > 0 && (
          <p className="dialog__text">
            {commentCount} {commentCount === 1 ? 'comment goes' : 'comments go'} with the link. A comment carries the name of whoever wrote it.
          </p>
        )}

        {sheet.tooLarge ? (
          <p className="share__note is-warning" role="status">
            This diagram is larger than a link can hold. Download it and send the file instead.
          </p>
        ) : sheet.check === 'no-answer' ? (
          <p className="share__note is-warning" role="status">
            {sheet.trouble}
          </p>
        ) : (
          <>
            {!isTeam && link && (
              <label className="field">
                <span className="field__label">The link</span>
                {/* Selected as a whole on focus, so the usual keys copy it where the browser will not be asked to. */}
                <input id="share-link" className="text-input share__link" readOnly value={link.url} onFocus={(event) => event.currentTarget.select()} />
              </label>
            )}
            {sheet.stopping ? (
              <p className="share__note" role="status">
                {isTeam
                  ? 'Stop this team link? Teammates and watchers will no longer be able to open it.'
                  : 'Stop this link? Anyone who has it will no longer be able to open the diagram.'}
              </p>
            ) : (
              !isTeam && (
                <>
                  {link && <p className="share__note">{worksUntil(link.until)}</p>}
                  {/* Apart from when the link works until, and in the colour of something to see to. */}
                  {link?.changed && <p className="share__note is-warning">The diagram has changed since this link was made.</p>}
                  {asksPerson(sheet.check) && !upToDate && children}
                </>
              )
            )}
            {sheet.trouble && (
              <p className="share__note is-warning" role="status">
                {sheet.trouble}
              </p>
            )}
          </>
        )}

        <div className="dialog__actions">
          {sheet.stopping ? (
            <>
              <button type="button" className="button" onClick={actions.keep}>
                Keep it
              </button>
              <span className="dialog__spacer" />
              <button type="button" className="button button--danger" onClick={actions.stop}>
                Stop the link
              </button>
            </>
          ) : (
            <>
              {activeLink && (
                <button type="button" className="button" disabled={busy} onClick={actions.askToStop}>
                  Stop sharing
                </button>
              )}
              <span className="dialog__spacer" />
              {sheet.tooLarge && (
                <button type="button" className="button" onClick={actions.download}>
                  <Download size={14} aria-hidden="true" />
                  Download the file
                </button>
              )}
              {activeLink && (
                <button type="button" className="button" onClick={actions.copy}>
                  {sheet.copying === 'copied' ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                  {sheet.copying === 'copied' ? 'Copied' : 'Copy link'}
                </button>
              )}
              {sheet.doing === 'ending' ? (
                <button type="button" className="button button--primary" disabled>
                  Stopping…
                </button>
              ) : (
                <>
                  {/* How to leave: with nothing to make, "Close"; with an existing team link, "Close"; with an up-to-date public link, "Done"; with none in the active mode, "Cancel". */}
                  {nothingToMake ? (
                    <button type="button" className="button" onClick={actions.close}>
                      Close
                    </button>
                  ) : isTeam ? (
                    ownLink ? (
                      <button type="button" className="button" onClick={actions.close}>
                        Close
                      </button>
                    ) : (
                      <button type="button" className="button" disabled={busy} onClick={actions.close}>
                        Cancel
                      </button>
                    )
                  ) : link ? (
                    upToDate && (
                      <button type="button" className="button" onClick={actions.close}>
                        Done
                      </button>
                    )
                  ) : (
                    <button type="button" className="button" disabled={busy} onClick={actions.close}>
                      Cancel
                    </button>
                  )}
                  {!nothingToMake && !upToDate && !ownLink && (
                    <button type="button" className="button button--primary" disabled={busy || !(isTeam ? sheet.teamReady : sheet.ready)} onClick={actions.make}>
                      <Link size={14} aria-hidden="true" />
                      {sheet.doing === 'sending' ? 'Sending…' : !isTeam && link ? 'Update link' : 'Make a link'}
                    </button>
                  )}
                  {ownLink && (
                    <button
                      type="button"
                      className="button button--primary"
                      disabled={ownLink.publishing || !sheet.teamReady}
                      onClick={() => actions.publishTeam(ownLink.note)}
                    >
                      {ownLink.publishing ? 'Publishing…' : 'Publish update'}
                    </button>
                  )}
                </>
              )}
              {sheet.copying !== 'idle' && sheet.doing !== 'ending' && (
                // Read out as it changes, so the result of the copy is known without looking for it.
                <span className={sheet.copying === 'refused' ? 'share__note is-warning' : 'share__note'} role="status">
                  {sheet.copying === 'copied' && 'The link is on the clipboard. Paste it anywhere.'}
                  {sheet.copying === 'refused' && 'The browser would not let the link be copied. Select it in the box and copy it yourself.'}
                </span>
              )}
            </>
          )}
        </div>
      </div>
    </Dialog>
  )
}

