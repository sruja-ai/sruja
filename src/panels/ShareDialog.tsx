import { Check, Copy, Download, Link } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { personCheck } from '../io/personCheck.ts'
import type { PersonCheck as CheckApi } from '../io/personCheck.ts'
import { askShareService, linkTo, newShareId, sendTeamShare, whyNot } from '../io/share.ts'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import type { SignedIn } from '../io/firebaseAuth.ts'
import { MyLinks } from './MyLinks.tsx'
import { shareOf } from '../io/shareRecords.ts'
import { copyText } from '../io/systemClipboard.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { resolvedTheme, systemPrefersDark } from '../state/theme.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'
import { NOTHING_ASKED, worksUntil } from './share.ts'
import type { ShareActions, ShareSheet as Sheet } from './share.ts'

/**
 * The sheet for giving the open diagram a link: one that anyone can open as a copy of their own. What is said about
 * a link, and what can be done with it, is said here, where the person is looking, and not in a message behind the
 * sheet. Nothing is sent until a link is asked for.
 */

/** How long the Copy button says it has copied. */
const COPIED_FOR = 2000

/**
 * What the sheet knows of the sign-in, brought up to date with who is in now. A Workspace account (it has an `hd`)
 * unlocks team links; a personal one, or no one, does not. A sign-in whose confirm left the Workspace untrusted is
 * said differently under the choice: not as if the account were personal. The sheet is followed like this wherever
 * the sign-in changes under it — the person may sign in from inside this very sheet, in My links.
 */
export function withAuth(sheet: Sheet, who: Pick<SignedIn, 'hd' | 'sessionFailed'> | null, available: boolean): Sheet {
  return { ...sheet, canTeam: available, teamReady: Boolean(who?.hd), workspaceUnsure: who?.sessionFailed === true && !who.hd }
}

/** Whether the service asks for the proof of a person before it keeps a share. */
const asksPerson = (check: Sheet['check']): check is string => check !== 'asking' && check !== 'none' && check !== 'no-answer'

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
  // The comments of the drawing go with the link, the file being what the link carries. A comment has a name in it,
  // which is worth knowing before the link is sent to anyone.
  const commentCount = useDiagram((state) => state.model.comments?.length ?? 0)
  const busy = sheet.doing !== 'nothing'
  // Nothing can be made where the diagram is too large or the service said nothing.
  const nothingToMake = sheet.tooLarge || sheet.check === 'no-answer'
  // A proof is wanted only for a link that is about to be made, or brought up to date.
  const upToDate = link !== null && !link.changed

  return (
    <Dialog title="Share a link" onClose={actions.close}>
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
            <p className="share__note">
              Team links last 90 days by default. Your team is the Workspace you signed in to.
            </p>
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
            {link && (
              <label className="field">
                <span className="field__label">The link</span>
                {/* Selected as a whole on focus, so the usual keys copy it where the browser will not be asked to. */}
                <input id="share-link" className="text-input share__link" readOnly value={link.url} onFocus={(event) => event.currentTarget.select()} />
              </label>
            )}
            {sheet.stopping ? (
              <p className="share__note" role="status">
                Stop this link? Anyone who has it will no longer be able to open the diagram.
              </p>
            ) : (
              <>
                {link && <p className="share__note">{worksUntil(link.until)}</p>}
                {/* Apart from when the link works until, and in the colour of something to see to. */}
                {link?.changed && <p className="share__note is-warning">The diagram has changed since this link was made.</p>}
                {asksPerson(sheet.check) && !upToDate && children}
              </>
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
              {link && (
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
              {link && (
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
                  {/* How to leave: with nothing to make, "Close"; with a link that is up to date, "Done"; with none yet, "Cancel". */}
                  {nothingToMake ? (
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
                  {!nothingToMake && !upToDate && (
                    <button type="button" className="button button--primary" disabled={busy || !sheet.ready} onClick={actions.make}>
                      <Link size={14} aria-hidden="true" />
                      {sheet.doing === 'sending' ? 'Sending…' : link ? 'Update link' : 'Make a link'}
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
      </div>
    </Dialog>
  )
}

/** Asks the service what it wants, keeps the sheet up to date, and does what the sheet is asked to do. */
function ShareForm() {
  const empty = useDiagram((state) => state.model.nodes.length === 0)
  const [sheet, setSheet] = useState<Sheet>(NOTHING_ASKED)
  const [mode, setMode] = useState<'link' | 'team'>('link')
  const [teamTitle, setTeamTitle] = useState('')
  const [teamDays, setTeamDays] = useState<30 | 90 | 365>(90)
  // The proof that a person is here, where the service asks for one. It is good for one ask of the service.
  const [proof, setProof] = useState<string | null>(null)
  // Goes up by one each time a proof was used, so that the check is made again.
  const [asks, setAsks] = useState(0)
  const close = () => useUi.getState().setSharing(false)
  const diagram = useRef(useDiagrams.getState().id)

  useEffect(() => {
    let live = true
    void askShareService().then((asked) => {
      if (!live) return
      if (!asked.ok) {
        setSheet((sheet) => ({ ...sheet, check: 'no-answer', trouble: whyNot(asked.reason, 'link') }))
        return
      }
      const had = shareOf(diagram.current)
      const now = useDiagrams.getState().toShare()
      setSheet({
        check: asked.value.turnstile ?? 'none',
        link: had ? { url: linkTo(window.location.href, had), until: had.expiresAt, changed: had.of !== now.of } : null,
        tooLarge: now.size > asked.value.maxBytes,
        doing: 'nothing',
        ready: asked.value.turnstile === null,
        trouble: null,
        copying: 'idle',
        stopping: false,
        canTeam: firebaseAuth().available,
        teamReady: Boolean(firebaseAuth().current()?.hd),
        mode,
        teamTitle,
        teamDays,
      })
    })
    return () => {
      live = false
    }
  }, [])

  useEffect(() => {
    if (sheet.copying !== 'copied') return
    const timer = setTimeout(() => setSheet((sheet) => ({ ...sheet, copying: 'idle' })), COPIED_FOR)
    return () => clearTimeout(timer)
  }, [sheet.copying])

  // The person may sign in from My links while this sheet is open: team links follow, the moment the sign-in is known.
  useEffect(
    () =>
      firebaseAuth().whenChanged((who) => {
        setSheet((sheet) => withAuth(sheet, who, firebaseAuth().available))
      }),
    [],
  )

  const onProof = useCallback((proof: string | null) => setProof(proof), [])

  const make = async () => {
    setSheet((sheet) => ({ ...sheet, doing: 'sending', trouble: null }))
    const made = await useDiagrams.getState().share(proof, window.location.href)
    // The proof was good for that ask. The check asks again wherever it is still on show.
    setProof(null)
    setAsks((asks) => asks + 1)
    setSheet((sheet) =>
      made.ok
        ? {
            ...sheet,
            doing: 'nothing',
            link: { url: made.link, until: made.expiresAt, changed: false },
            // Without a note of it, this is the only time the link can be seen.
            trouble: made.remembered ? null : 'This browser could not keep a note of the link, so it cannot show it again. Copy it now.',
          }
        : { ...sheet, doing: 'nothing', trouble: whyNot(made.reason, 'link') },
    )
  }

  const stop = async () => {
    setSheet((sheet) => ({ ...sheet, doing: 'ending', stopping: false, trouble: null }))
    const ended = await useDiagrams.getState().stopSharing()
    setSheet((sheet) =>
      ended.ok ? { ...sheet, doing: 'nothing', link: null, copying: 'idle' } : { ...sheet, doing: 'nothing', trouble: whyNot(ended.reason, 'stop') },
    )
  }

  const copy = async () => {
    if (!sheet.link) return
    const ok = await copyText(sheet.link.url)
    setSheet((sheet) => ({ ...sheet, copying: ok ? 'copied' : 'refused' }))
  }

  if (empty) {
    return (
      <Dialog title="Share a link" onClose={close}>
        <p className="panel-hint">There is nothing to share yet. Add a block first.</p>
        <div className="dialog__actions">
          <span className="dialog__spacer" />
          <button type="button" className="button" onClick={close}>
            Close
          </button>
        </div>
      </Dialog>
    )
  }

  const makeTeam = async (what: { title: string; days: 30 | 90 | 365 }) => {
    const token = await firebaseAuth().idToken(true)
    if (!token) {
      setSheet((sheet) => ({ ...sheet, trouble: 'Sign in with a Google Workspace account to make a team link.' }))
      return
    }
    setSheet((sheet) => ({ ...sheet, doing: 'sending', trouble: null }))
    // The same packing as an anonymous link: the open diagram and every diagram its blocks open.
    const packed = JSON.parse(useDiagrams.getState().toTeamJson()) as unknown
    const id = newShareId()
    // A first make has seen no version and carries no note yet; the publish-update sheet replaces this call.
    const made = await sendTeamShare(id, { title: what.title, days: what.days, diagram: packed, note: '', summary: '', lastSeen: null }, token)
    setSheet((sheet) =>
      made.ok
        ? {
            ...sheet,
            doing: 'nothing',
            // A team link has no key after `#`.
            link: { url: linkTo(window.location.href, { id, key: null }), until: made.value.expiresAt, changed: false },
            trouble: null,
          }
        : {
            ...sheet,
            doing: 'nothing',
            trouble:
              made.reason === 'word'
                ? 'Your sign-in is too old for a team link. Sign in again, then try once more.'
                : whyNot(made.reason, 'link'),
          },
    )
  }

  const actions: ShareActions = {
    make: () => void (mode === 'team' ? makeTeam({ title: teamTitle || 'Team link', days: teamDays }) : make()),
    makeTeam: (what) => void makeTeam(what),
    setMode,
    setTeamTitle: (title) => setTeamTitle(title),
    setTeamDays: (days) => setTeamDays(days),
    copy: () => void copy(),
    askToStop: () => setSheet((sheet) => ({ ...sheet, stopping: true, trouble: null })),
    keep: () => setSheet((sheet) => ({ ...sheet, stopping: false })),
    stop: () => void stop(),
    download: () => useDiagrams.getState().saveAs(),
    close,
  }

  return (
    <ShareSheet
      sheet={{ ...sheet, ready: sheet.check !== 'asking' && (asksPerson(sheet.check) ? proof !== null : true) }}
      actions={actions}
    >
      {asksPerson(sheet.check) && <PersonCheck site={sheet.check} onProof={onProof} askAgain={asks} />}
    </ShareSheet>
  )
}

/** Cloudflare's check that a person is here, drawn where the share service asks for it. */
function PersonCheck({ site, onProof, askAgain }: { site: string; onProof: (proof: string | null) => void; askAgain: number }) {
  const holder = useRef<HTMLDivElement>(null)
  const loaded = useRef<CheckApi | null>(null)
  const widget = useRef<string | null>(null)
  const [couldNotLoad, setCouldNotLoad] = useState(false)

  useEffect(() => {
    const at = holder.current
    if (!at) return
    let live = true
    const theme = resolvedTheme(useUi.getState().theme, systemPrefersDark()) === 'dark' ? 'dark' : 'light'
    void personCheck()
      .then((check) => {
        if (!live) return
        loaded.current = check
        // With nothing to show for a while, or when the check itself goes wrong, there is no proof to send.
        widget.current = check.render(at, { sitekey: site, theme, callback: onProof, 'expired-callback': () => onProof(null), 'error-callback': () => onProof(null) })
      })
      .catch(() => {
        if (live) setCouldNotLoad(true)
      })
    return () => {
      live = false
      if (loaded.current && widget.current !== null) loaded.current.remove(widget.current)
    }
  }, [site, onProof])

  // A proof was used: the check is made again, and says so when there is another.
  useEffect(() => {
    if (askAgain > 0 && loaded.current && widget.current !== null) loaded.current.reset(widget.current)
  }, [askAgain])

  return couldNotLoad ? (
    <p className="share__note is-warning" role="status">
      The check that a person is here could not be loaded. Check the connection, then close this sheet and open it again.
    </p>
  ) : (
    <div className="share__check" ref={holder} />
  )
}
