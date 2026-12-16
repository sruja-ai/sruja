import { Bell, BellRing, Check, Copy, Download, Link } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { personCheck } from '../io/personCheck.ts'
import type { PersonCheck as CheckApi } from '../io/personCheck.ts'
import { askShareService, linkTo, newShareId, sendTeamShare, unwatchTeam, watchTeam, whyNot } from '../io/share.ts'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { shareOf } from '../io/shareRecords.ts'
import { copyText } from '../io/systemClipboard.ts'
import { restoredTeamState, setOrigin, setTeamLinkRecord, teamLinkRecordOf, originOf } from '../state/teamLinks.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { resolvedTheme, systemPrefersDark } from '../state/theme.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { MyLinks } from './MyLinks.tsx'
import { Dialog } from './Dialog.tsx'
import { NOTHING_ASKED, worksUntil } from './share.ts'
import type { ShareActions, ShareSheet as Sheet, TeamPublish } from './share.ts'
import { activeUrlOf, addChannel, emptyHooks, loadTeamHooks, madeTeamSheet, publishTeamUpdate, reloadLatestTeam, removeChannel, settleAdded, settleFetched, settleRemoved, settleTested, stopActiveShare, testChannel, watchingOf, withAuth, COPIED_FOR } from './shareTeam.ts'
import type { HooksOutcome, HooksSettle, TeamReport } from './shareTeam.ts'

/**
 * The sheet for giving the open diagram a link: one that anyone can open as a copy of their own. Nothing is sent
 * until a link is asked for, and what can be done with a link is said here, where the person is looking. The asks of
 * the share service live in shareTeam.ts; this file draws the sheet and turns each outcome into the next state.
 */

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

/** Asks the service what it wants, keeps the sheet up to date, and does what the sheet is asked to do. */
function ShareForm() {
  const empty = useDiagram((state) => state.model.nodes.length === 0)
  const [sheet, setSheet] = useState<Sheet>(NOTHING_ASKED)
  const [mode, setMode] = useState<'link' | 'team'>('link')
  const [teamTitle, setTeamTitle] = useState('')
  const [teamDays, setTeamDays] = useState<30 | 90 | 365>(90)
  // The name of this diagram's own team link, kept beside the sheet so a publish names it without reading it out of the link again.
  const teamId = useRef<string | null>(null)
  // The proof that a person is here, where the service asks for one. It is good for one ask of the service.
  const [proof, setProof] = useState<string | null>(null)
  // Goes up by one each time a proof was used, so that the check is made again.
  const [proofTurns, setProofTurns] = useState(0)
  // The asks about the channels are numbered as they begin, and only the newest one is followed: an answer that
  // arrives after a newer ask began is out of date, whatever it says.
  const hooksAsk = useRef(0)
  const close = () => useUi.getState().setSharing(false)
  const diagram = useRef(useDiagrams.getState().id)

  const followHooks = (ask: () => Promise<HooksOutcome>, settle: HooksSettle) => {
    const at = ++hooksAsk.current
    void ask().then((outcome) => {
      if (hooksAsk.current !== at) return
      setSheet((current) => (current.hooks ? { ...current, hooks: settle(current.hooks, outcome) } : current))
    })
  }

  useEffect(() => {
    let live = true
    void askShareService().then((service) => {
      if (!live) return
      if (!service.ok) {
        setSheet((sheet) => ({ ...sheet, check: 'no-answer', trouble: whyNot(service.reason, 'link') }))
        return
      }
      const record = shareOf(diagram.current)
      const now = useDiagrams.getState().toShare()
      // A team link this browser published from this diagram is the sheet's own; a link it only opened is a copy, and stays out of it.
      const origin = originOf(diagram.current)
      const linkRecord = origin !== null ? teamLinkRecordOf(origin.share) : null
      // The title and lifetime stand where the last publish left them, so a reopened sheet sends them again.
      const remembered = restoredTeamState(linkRecord)
      setTeamTitle(remembered.title)
      setTeamDays(remembered.days)
      const restoredTeam: TeamPublish | null =
        origin && linkRecord
          ? { url: linkTo(window.location.href, { id: origin.share, key: null }), until: linkRecord.publishedAt, version: linkRecord.version, publishing: false, conflict: false, note: '', summary: null }
          : null
      if (restoredTeam && origin) {
        teamId.current = origin.share
        setMode('team')
      }
      setSheet({
        check: service.value.turnstile ?? 'none',
        link: record ? { url: linkTo(window.location.href, record), until: record.expiresAt, changed: record.of !== now.of } : null,
        tooLarge: now.size > service.value.maxBytes,
        doing: 'nothing',
        ready: service.value.turnstile === null,
        trouble: null,
        copying: 'idle',
        stopping: false,
        canTeam: firebaseAuth().available,
        teamReady: Boolean(firebaseAuth().current()?.hd),
        mode: restoredTeam && origin ? 'team' : 'link',
        teamTitle: remembered.title,
        teamDays: remembered.days,
        team: restoredTeam ?? undefined,
        // The channels block comes up beside the link, before anything is heard back: the field takes typing from
        // the first moment, and the fetch that follows only fills the list or says why it could not.
        hooks: restoredTeam ? emptyHooks() : undefined,
      })
      // A copy of someone else's link says where it came from, with the Watch under it. Whether this person watches
      // is learned once, from the watching list, so it starts where they left it.
      if (origin && !linkRecord && firebaseAuth().available) {
        setSheet((sheet) => ({ ...sheet, copy: { share: origin.share, url: linkTo(window.location.href, { id: origin.share, key: null }), watching: false, trouble: null } }))
        void (async () => {
          const watched = await watchingOf(origin.share)
          if (!live) return
          setSheet((sheet) => (sheet.copy?.share === origin.share ? { ...sheet, copy: { ...sheet.copy, watching: watched } } : sheet))
        })()
      }
      // The owner's channels are brought once, where the owner's block is shown. A teammate's copy shows none, and
      // with no sign-in nothing is asked of the service.
      if (restoredTeam && origin && firebaseAuth().available) {
        followHooks(() => loadTeamHooks(origin.share), settleFetched)
      }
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
    const outcome = await useDiagrams.getState().share(proof, window.location.href)
    // The proof was good for that ask. The check asks again wherever it is still on show.
    setProof(null)
    setProofTurns((turns) => turns + 1)
    setSheet((sheet) =>
      outcome.ok
        ? {
            ...sheet,
            doing: 'nothing',
            link: { url: outcome.link, until: outcome.expiresAt, changed: false },
            // Without a note of it, this is the only time the link can be seen.
            trouble: outcome.remembered ? null : 'This browser could not keep a note of the link, so it cannot show it again. Copy it now.',
          }
        : { ...sheet, doing: 'nothing', trouble: whyNot(outcome.reason, 'link') },
    )
  }

  const stop = () =>
    stopActiveShare({ mode, diagramId: diagram.current, teamId: teamId.current }, setSheet, () => {
      teamId.current = null
    })

  const copy = async () => {
    const url = activeUrlOf({ mode, link: sheet.link, team: sheet.team })
    if (!url) return
    const ok = await copyText(url)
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

  const makeTeam = async (input: { title: string; days: 30 | 90 | 365 }) => {
    const token = await firebaseAuth().idToken(true)
    if (!token) {
      setSheet((sheet) => ({ ...sheet, trouble: 'Sign in with a Google Workspace account to make a team link.' }))
      return
    }
    setSheet((sheet) => ({ ...sheet, doing: 'sending', trouble: null }))
    // The same packing as an anonymous link: the open diagram and every diagram its blocks open.
    const teamJson = useDiagrams.getState().toTeamJson()
    const id = newShareId()
    // A first make has seen no version, so it names none, and carries no note yet.
    const created = await sendTeamShare(id, { title: input.title, days: input.days, diagram: JSON.parse(teamJson), note: '', summary: '', lastSeen: null }, token)
    if (created.ok) {
      // This browser's own team link: remembered with what went out, so the next change publishes as an update on it.
      const version = created.value.version ?? 1
      setTeamLinkRecord(id, { version, note: '', summary: '', diagramJson: teamJson, publishedAt: created.value.publishedAt ?? new Date().toISOString(), title: input.title, days: input.days })
      setOrigin(useDiagrams.getState().id, { share: id, version })
      teamId.current = id
      const published: TeamPublish = {
        url: linkTo(window.location.href, { id, key: null }),
        until: created.value.expiresAt,
        version,
        publishing: false,
        conflict: false,
        note: '',
        summary: null,
      }
      setSheet((sheet) => madeTeamSheet(sheet, published))
      // The channels block shows with the link: what channels it has is heard now, once.
      followHooks(() => loadTeamHooks(id), settleFetched)
      return
    }
    setSheet((sheet) => ({
      ...sheet,
      doing: 'nothing',
      trouble: created.reason === 'word' ? 'Your sign-in is too old for a team link. Sign in again, then try once more.' : whyNot(created.reason, 'link'),
    }))
  }

  // The publish flow says each step as it happens, and the sheet follows: only the fields it names change, so
  // typing that lands while a publish is on its way is not wound back by the answer.
  const onTeam: TeamReport = (change, trouble) => {
    setSheet((current) => (current.team ? { ...current, team: { ...current.team, ...change }, ...(trouble === undefined ? {} : { trouble }) } : current))
  }

  const publish = (note: string) => {
    if (!sheet.team || teamId.current === null) return
    void publishTeamUpdate(
      { id: teamId.current, diagramId: useDiagrams.getState().id, title: teamTitle || 'Team link', days: teamDays, note, team: sheet.team },
      onTeam,
    )
  }

  const reloadLatest = () => {
    if (!sheet.team || teamId.current === null) return
    void reloadLatestTeam({ id: teamId.current, team: sheet.team }, onTeam)
  }

  // The Watch under a copy's link: the label turns at once, the ask of the service follows, and where it is
  // refused, the label turns back and the reason is said where the row is.
  const toggleCopyWatch = () => {
    const watchedLink = sheet.copy
    if (!watchedLink) return
    const next = !watchedLink.watching
    setSheet((sheet) => (sheet.copy ? { ...sheet, copy: { ...sheet.copy, watching: next, trouble: null } } : sheet))
    void (async () => {
      const token = await firebaseAuth().idToken()
      if (!token) {
        setSheet((sheet) => (sheet.copy ? { ...sheet, copy: { ...sheet.copy, watching: !next, trouble: 'Sign in to watch this team link.' } } : sheet))
        return
      }
      const turned = next ? await watchTeam(watchedLink.share, token) : await unwatchTeam(watchedLink.share, token)
      if (!turned.ok) {
        setSheet((sheet) => (sheet.copy ? { ...sheet, copy: { ...sheet.copy, watching: !next, trouble: whyNot(turned.reason, 'open') } } : sheet))
      }
    })()
  }

  const actions: ShareActions = {
    make: () => void (mode === 'team' ? makeTeam({ title: teamTitle || 'Team link', days: teamDays }) : make()),
    makeTeam: (input) => void makeTeam(input),
    setMode: (next) => {
      setMode(next)
      setSheet((current) => ({ ...current, mode: next, stopping: false, copying: 'idle', trouble: null }))
    },
    setTeamTitle: (title) => setTeamTitle(title),
    setTeamDays: (days) => setTeamDays(days),
    setTeamNote: (note) =>
      setSheet((current) => (current.team ? { ...current, team: { ...current.team, note } } : current)),
    publishTeam: publish,
    reloadLatest,
    toggleCopyWatch: () => toggleCopyWatch(),
    setHookUrl: (url) => setSheet((current) => (current.hooks ? { ...current, hooks: { ...current.hooks, url } } : current)),
    addHook: () => {
      const id = teamId.current
      const hooks = sheet.hooks
      if (hooks && id !== null) {
        // The button is held and the last trouble cleared at once, so the press is felt while the ask is on its way.
        setSheet((current) => (current.hooks ? { ...current, hooks: { ...current.hooks, adding: true, trouble: null } } : current))
        followHooks(() => addChannel(id, hooks.url), settleAdded)
      }
    },
    removeHook: (n) => {
      const id = teamId.current
      if (sheet.hooks && id !== null) followHooks(() => removeChannel(id, n), settleRemoved)
    },
    testHook: (n) => {
      const id = teamId.current
      if (sheet.hooks && id !== null) followHooks(() => testChannel(id, n), settleTested)
    },
    copy: () => void copy(),
    askToStop: () => setSheet((sheet) => ({ ...sheet, stopping: true, trouble: null })),
    keep: () => setSheet((sheet) => ({ ...sheet, stopping: false })),
    stop: () => void stop(),
    download: () => useDiagrams.getState().saveAs(),
    close,
  }

  return (
    <ShareSheet
      sheet={{ ...sheet, mode, teamTitle, teamDays, ready: sheet.check !== 'asking' && (asksPerson(sheet.check) ? proof !== null : true) }}
      actions={actions}
    >
      {asksPerson(sheet.check) && <PersonCheck site={sheet.check} onProof={onProof} askAgain={proofTurns} />}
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
