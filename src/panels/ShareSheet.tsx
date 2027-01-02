import { useUi } from '../state/ui.ts'
import { Bell, BellRing, Check, Copy, Link } from 'lucide-react'
import { embedCode } from '../io/embed.ts'
import { EmbedCode } from '../player/EmbedCode.tsx'
import { RestrictedShare } from './RestrictedShare.tsx'
import { useState, type ReactNode } from 'react'
import { useDiagrams } from '../state/diagrams.ts'
import { Dialog, type DialogOpener } from './Dialog.tsx'
import { DirectoryListingControl } from './DirectoryListingControl.tsx'
import { isGithubSignInOn } from '../io/githubSignIn.ts'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { sharedLinkIn } from '../io/share.ts'
import { makeLinkWaitReason, teamBlockerNote, worksUntil } from './share.ts'
import type { ShareActions, ShareSheet as Sheet } from './share.ts'
import { asksPerson } from './shareFlows.ts'
import { SignInButtons } from './SignInButtons.tsx'
import { EvidenceOption } from './EvidenceOption.tsx'
import { ExternalLinksOmitted } from './ExternalLinksOmitted.tsx'
import { LinkedSystemsShared } from './LinkedSystemsShared.tsx'
import { previewReaders } from './readerPreview.ts'
import { READER_LIMIT } from '../io/shareProtocol.ts'
import { SharedNames } from './SharedNames.tsx'
import './share-people.css'

/**
 * The sheet that asks one thing: who is a new link for? Anyone with the link gets an encrypted copy
 * this page cannot read; the team gets a link teammates open in their Workspace, whose next versions
 * go out by Publish. A link already made is managed where it stands: brought up to date, copied,
 * stopped. Everything it shows is given to it, so it can be drawn in any state it can be in; the
 * part that asks the service is in `ShareDialog.tsx` and `shareFlows.ts`. `children` is the check
 * that a person is here, drawn where the service asks for it.
 */

export function ShareSheet({ sheet, actions, linkAccess, children, denied, opener }: {
  sheet: Sheet; actions: ShareActions; linkAccess?: ReactNode; children?: ReactNode; denied?: boolean; opener?: DialogOpener
}) {
  const { link } = sheet
  const name = useDiagrams((state) => state.name)
  const busy = sheet.doing !== 'nothing'
  // Nothing can be made where the diagram is too large or the service said nothing.
  const nothingToMake = sheet.tooLarge || sheet.check === 'no-answer'
  // A proof is wanted only for an anonymous link that is about to be made, or brought up to date.
  const upToDate = link !== null && !link.changed
  // The team link this sheet made here, or the one this diagram already has: shown with its Copy link.
  const teamLink = sheet.team ?? null
  // An owner who opened their own link in another browser has it as a copy. The service says whose it is.
  const teamLinkId = teamLink ? sharedLinkIn(new URL(teamLink.url).hash)?.id : sheet.copy?.share
  // The team link this diagram already has: the choice is not asked again where it stands.
  const hasTeam = sheet.team !== undefined
  // The choice is offered while there is nothing of this sheet's own to manage: a link asked for
  // already answers the question, and a copy someone else shared is not this person's to choose for.
  const choose = !nothingToMake && sheet.canTeam && link === null && !sheet.copy && !hasTeam

  const teamNote = teamBlockerNote(sheet)
  const canMake = !nothingToMake && link === null && !hasTeam
  const canUpdate = !nothingToMake && link !== null && !upToDate
  const waitReason = makeLinkWaitReason(sheet)
  const memberText = sheet.readerEmails ?? ''
  // The preview refuses the same entries the link's readers form refuses — the owner's own, and, on a Workspace
  // link, addresses outside its domain — so a list the form will send back never stands there as if it were ready.
  const who = firebaseAuth().current()
  const memberPreview = sheet.teamAudience === 'named' && memberText.trim() ? previewReaders(memberText, [], who?.email, sheet.personalTeam ? null : who?.hd) : null
  // An empty list is fine: the field is optional, and the link starts with the owner alone. A list that holds a refused
  // entry, or more than a link takes, holds the make back until it is put right, the note beside the field saying why.
  const membersHold = memberPreview !== null && (memberPreview.invalid.length > 0 || memberPreview.overflow)
  const disabledReasonId = waitReason !== null ? 'share-wait-reason' : sheet.mode === 'team' && teamNote !== null ? 'share-team-note' : membersHold ? 'share-members-note' : undefined
  const personalGithub = sheet.personalTeam && isGithubSignInOn()

  const [selected, setSelected] = useState<boolean>()
  const offerRestricted = sheet.restrictedEnabled && who?.hd && !who.provider && !who.sessionFailed && !sheet.personalTeam && !denied
  const restricted = offerRestricted && (selected ?? choose)

  return (
    <Dialog title={denied ? 'Share a copy' : `Share “${name}”`} onClose={actions.close} opener={opener}>
      <div className="share">
        {!nothingToMake && sheet.canTeam && choose && (
          <div className="share__modes" role="radiogroup" aria-label="Who can open the link">
            {offerRestricted && <label className="share__mode">
              <input type="radio" name="share-mode" checked={!!restricted} onChange={() => setSelected(true)} disabled={busy} />
              <span className="share__mode-words">
                <strong>Restricted</strong>
                <span>Invite people inside or outside your Workspace by Google email.</span>
              </span>
            </label>}
            <label className="share__mode">
              <input
                id="share-mode-link"
                type="radio"
                name="share-mode"
                checked={!restricted && sheet.mode === 'link'}
                onChange={() => { setSelected(false); actions.setMode('link') }}
              />
              <span className="share__mode-words">
                <strong>Anyone with the link</strong>
                <span>A copy for whoever has it. Encrypted before it leaves this browser. We cannot read it. It does not follow your changes until you update it.</span>
              </span>
            </label>
            <label className="share__mode">
              <input
                id="share-mode-team"
                type="radio"
                name="share-mode"
                checked={!restricted && sheet.mode === 'team'}
                onChange={() => { setSelected(false); actions.setMode('team') }}
                disabled={!sheet.teamReady || sheet.check === 'asking'}
                aria-describedby={teamNote !== null ? 'share-team-note' : undefined}
              />
              <span className="share__mode-words">
                <strong>{offerRestricted ? 'Workspace' : 'My team'}</strong>
                <span>{sheet.personalTeam ? isGithubSignInOn() ? 'Choose people by the email address they sign in with.' : 'Choose people by their Google account email.' : sheet.teamReady ? 'Choose who in your Workspace can open it.' : 'Choose who can open it.'} Teammates can watch for new versions. We can read it.</span>
              </span>
            </label>
            {/* Outside the label: a press on the sign-in must not count as a press on the choice, and the choice is read
                out by its own words. */}
            {teamNote !== null && (
              <div className="share__mode-sign-in">
                <p id="share-team-note" className="share__note">{teamNote}</p>
                {/* A service that takes no personal accounts has nothing for a GitHub account here. */}
                <SignInButtons quiet={sheet.mode !== 'team'} googleOnly={sheet.teamBlocker === 'workspace-required'} />
              </div>
            )}
          </div>
        )}
        {offerRestricted && !choose && (
          <button type="button" className="button" disabled={busy} onClick={() => setSelected(!restricted)}>
            {restricted ? 'Back to sharing options' : 'Share a restricted link'}
          </button>
        )}
        {restricted ? <>
          <RestrictedShare />
          <div className="dialog__actions"><button className="button" type="button" onClick={actions.close}>Done</button></div>
        </> : <>
        {!nothingToMake && sheet.canTeam && choose && sheet.check !== 'asking' && sheet.mode === 'team' && (
          <div className="share__team">
            <div className="field share__full" role="radiogroup" aria-labelledby="share-access-label">
              <span id="share-access-label" className="field__label">Who can open it</span>
              <div className="share__access-options">
                {!sheet.personalTeam && (
                  <div className="share__access-choice">
                    <label className="share__option">
                      <input type="radio" name="share-access" value="workspace" disabled={busy}
                        checked={sheet.teamAudience !== 'named'} onChange={() => actions.setTeamAudience('workspace')} />
                      Everyone in my Workspace
                    </label>
                    <p className="share__note share__option-note">Anyone signed in to your Workspace can open this link.</p>
                  </div>
                )}
                <div className="share__access-choice">
                  <label className="share__option">
                    <input type="radio" name="share-access" value="named" disabled={busy}
                      checked={sheet.teamAudience === 'named'} onChange={() => actions.setTeamAudience('named')} />
                    Only people I name
                  </label>
                  <p className="share__note share__option-note">Starts with you alone. Add people by email, then confirm who gets access.</p>
                </div>
              </div>
            </div>
            {sheet.teamAudience === 'named' ? (
              <div className="field share__full">
                <label className="field__label" htmlFor="share-members">Add members by email (optional)</label>
                <textarea id="share-members" className="text-input share__members" rows={2} maxLength={32_000} disabled={busy}
                  placeholder={sheet.personalTeam ? personalGithub ? 'Sign-in emails, separated by commas' : 'Google account emails, separated by commas' : 'Workspace emails, separated by commas'}
                  value={memberText} onChange={(event) => actions.setReaderEmails(event.target.value)} />
                <p className="share__note" role="status" id="share-members-note">
                  {memberPreview?.invalid.length
                    ? `Check these addresses · ${memberPreview.invalid.join(', ')}. The link still starts with you alone.`
                    : memberPreview?.overflow
                      ? `A link can have up to ${READER_LIMIT} readers. Remove some addresses.`
                      : memberPreview && memberPreview.emails.length > 0
                        ? `${memberPreview.emails.length} ${memberPreview.emails.length === 1 ? 'address' : 'addresses'} ready to confirm after you make the link${memberPreview.skipped > 0 ? ` · ${memberPreview.skipped} repeated` : ''}. No email is sent.`
                        : 'Only you can open it at first. Make the link, then confirm who to add as readers. No email is sent — send them the link yourself.'}
                </p>
              </div>
            ) : (
              <p className="share__note share__full">To add individual members by email, choose “Only people I name”.</p>
            )}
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
            <p className="share__note share__full">Team links last 90 days by default.{!sheet.personalTeam && ' Your team is the Workspace you signed in to.'}</p>
          </div>
        )}
        {/* The team link, once made here or already this diagram's own: it is copied from here, and the
           next versions go out by Publish, on the bar. */}
        {!nothingToMake && sheet.canTeam && teamLink !== null && (
          <div className="share__team">
            <label className="field">
              <span className="field__label">The team link</span>
              <input data-first={sheet.madeTeamHere || undefined} id="share-team-link" className="text-input share__link" readOnly value={teamLink.url} onFocus={(event) => event.currentTarget.select()} />
            </label>
            <p className="share__note">
              {sheet.madeTeamHere
                ? 'The link is ready. Use Publish to send an update.'
                : 'Use Publish to send an update to this link.'}
            </p>
          </div>
        )}
        {!nothingToMake && sheet.canTeam && sheet.copy !== undefined && (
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
              aria-disabled={sheet.copy.saving || denied}
              aria-pressed={sheet.copy.watching}
              onClick={() => { if (!denied) actions.toggleCopyWatch() }}
            >
              {sheet.copy.watching ? <BellRing size={14} aria-hidden="true" /> : <Bell size={14} aria-hidden="true" />}
              {sheet.copy.watching ? 'Watching' : 'Watch'}
            </button>
            {!denied && sheet.copy.trouble !== null && (
              <p className="share__note is-warning" role="status">
                {sheet.copy.trouble}
              </p>
            )}
          </>
        )}
        {linkAccess}
        {!sheet.personalTeam && !denied && !nothingToMake && sheet.canTeam && teamLinkId && <DirectoryListingControl id={teamLinkId} />}
        <EvidenceOption sheet={sheet} actions={actions} />
        <ExternalLinksOmitted />
        <LinkedSystemsShared />
        {!nothingToMake && <SharedNames includeEvidence={sheet.includeEvidence} />}

        {sheet.tooLarge ? (
          <p className="share__note is-warning" role="status">
            This diagram is larger than a link can hold. Download it and send the file instead.
          </p>
        ) : link !== null ? (
          <>
            <label className="field">
              <span className="field__label">The link</span>
              {/* Selected as a whole on focus, so the usual keys copy it where the browser will not be asked to. */}
              <input id="share-link" className="text-input share__link" readOnly value={link.url} onFocus={(event) => event.currentTarget.select()} />
            </label>
            {!sheet.stopping && !hasTeam && !sheet.copy && <EmbedPlayer key={link.url} url={link.url} />}
            {sheet.stopping ? (
              <p className="share__note" role="status">
                Stop this link? Anyone who has it will no longer be able to open the diagram.
              </p>
            ) : (
              <>
                <p className="share__note">{worksUntil(link.until)}</p>
                {/* Apart from when the link works until, and in the colour of something to see to. */}
                {link.changed && <p className="share__note is-warning">The diagram has changed since this link was made.</p>}
                {asksPerson(sheet.check) && !upToDate && children}
              </>
            )}
          </>
        ) : (
          // Before a first link, where the service asks for it, the check stands under the choice.
          asksPerson(sheet.check) && children
        )}
        {/* Always on the page, so a screen reader announces the text when it appears. */}
        <div className="share__trouble" role="status">
          {sheet.trouble && <p className="share__note is-warning">{sheet.trouble}</p>}
        </div>
        {/* Keeps its line when empty, so the buttons do not move as they become ready. */}
        {(canMake || canUpdate) && !sheet.stopping && (
          <p id="share-wait-reason" className="share__note share__wait" role="status">{waitReason}</p>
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
              {link !== null && (
                <button type="button" className="button" disabled={busy} onClick={actions.askToStop}>
                  Stop sharing
                </button>
              )}
              <span className="dialog__spacer" />
              {sheet.tooLarge && (
                <button type="button" className="button" onClick={actions.download}>
                  <Copy size={14} aria-hidden="true" />
                  Download the file
                </button>
              )}
              {import.meta.env.VITE_VERSION_REVIEW === '1' && teamLink && !denied && !busy && (
                <button type="button" className="button" onClick={() => { actions.close(); useUi.getState().setVersionReview(true) }}>Version review</button>
              )}
              {(link !== null || (teamLink !== null && !nothingToMake && sheet.canTeam)) && (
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
                  {/* How to leave: with an up-to-date link, or a team link of one's own, "Close" or "Done";
                      with nothing of the sort, "Cancel". */}
                  {nothingToMake ? (
                    <button type="button" className="button" onClick={actions.close}>
                      Close
                    </button>
                  ) : teamLink !== null ? (
                    <button type="button" className="button" onClick={actions.close}>
                      Close
                    </button>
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
                  {canUpdate && (
                    <button type="button" className="button button--primary" disabled={busy || !sheet.ready} aria-describedby={disabledReasonId} onClick={actions.make}>
                      <Link size={14} aria-hidden="true" />
                      {sheet.doing === 'sending' ? 'Sending…' : 'Update link'}
                    </button>
                  )}
                  {canMake && (
                    <button type="button" className="button button--primary" disabled={busy || (sheet.mode === 'team' ? (!sheet.teamReady || membersHold || sheet.check === 'asking') : !sheet.ready)} aria-describedby={disabledReasonId} onClick={actions.make}>
                      <Link size={14} aria-hidden="true" />
                      {sheet.doing === 'sending' ? 'Sending…' : sheet.mode === 'team' ? 'Make the link' : 'Make a link'}
                    </button>
                  )}
                </>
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
        </div>
        </>}
      </div>
    </Dialog>
  )
}

function EmbedPlayer({ url }: { url: string }) {
  const code = embedCode(url)
  if (!code) return null
  return <details>
    <summary>Embed player</summary>
    <p className="share__note">Only embed drawings you can make public. Anyone with the page source gets the key and the entire shared copy. The player follows updates to this link and stops loading when the link ends.</p>
    <EmbedCode code={code} />
  </details>
}
