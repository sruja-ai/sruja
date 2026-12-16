import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { askShareService, linkTo, newShareId, sendTeamShare, unwatchTeam, watchTeam, shareRefusalReason } from '../io/share.ts'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { shareOf } from '../io/shareRecords.ts'
import { copyText } from '../io/systemClipboard.ts'
import { restoredTeamState, setOrigin, setTeamLinkRecord, teamLinkRecordOf, originOf } from '../state/teamLinks.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'
import { ShareSheet } from './ShareDialog.tsx'
import { NOTHING_ASKED } from './share.ts'
import type { ShareActions, ShareSheet as Sheet, TeamPublish } from './share.ts'
import { activeUrlOf, addChannel, emptyHooks, hooksFlow, loadTeamHooks, madeTeamSheet, publishTeamUpdate, reloadLatestTeam, removeChannel, stopActiveShare, testChannel, watchingOf, withAuth, asksPerson, COPIED_FOR } from './shareTeam.ts'
import type { HooksOutcome, HooksOp, TeamReport } from './shareTeam.ts'
import { PersonCheck } from './PersonCheck.tsx'

/**
 * The form behind the share sheet: it asks the share service what it wants, keeps the sheet's state,
 * and turns each outcome into the next state. What the sheet draws is ShareSheet, above it.
 */

/** Asks the service what it wants, keeps the sheet up to date, and does what the sheet is asked to do. */
export function ShareForm() {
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
  // The channels policy: mutations apply whenever their answer lands, so a slow success is never lost;
  // loads are numbered and a superseded load is dropped, since the list it read predates those mutations.
  const hooks = useMemo(() => hooksFlow(), [])
  const close = useCallback(() => useUi.getState().setSharing(false), [])
  const diagram = useRef(useDiagrams.getState().id)

  const followHooks = useCallback(
    (op: HooksOp, ask: () => Promise<HooksOutcome>, n?: number) => {
      const at = op === 'load' ? hooks.beginLoad() : undefined
      void ask().then((outcome) => {
        if (at !== undefined && !hooks.loadIsCurrent(at)) return
        setSheet((current) => (current.hooks ? { ...current, hooks: hooks.settle(current.hooks, op, outcome, n) } : current))
      })
    },
    [hooks],
  )

  useEffect(() => {
    let live = true
    void askShareService().then((service) => {
      if (!live) return
      if (!service.ok) {
        setSheet((sheet) => ({ ...sheet, check: 'no-answer', trouble: shareRefusalReason(service.reason, 'link') }))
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
        followHooks('load', () => loadTeamHooks(origin.share))
      }
    })
    return () => {
      live = false
    }
  }, [followHooks])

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
        : { ...sheet, doing: 'nothing', trouble: shareRefusalReason(outcome.reason, 'link') },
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
      followHooks('load', () => loadTeamHooks(id))
      return
    }
    setSheet((sheet) => ({
      ...sheet,
      doing: 'nothing',
      trouble: created.reason === 'word' ? 'Your sign-in is too old for a team link. Sign in again, then try once more.' : shareRefusalReason(created.reason, 'link'),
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
        setSheet((sheet) => (sheet.copy ? { ...sheet, copy: { ...sheet.copy, watching: !next, trouble: shareRefusalReason(turned.reason, 'open') } } : sheet))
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
        followHooks('add', () => addChannel(id, hooks.url))
      }
    },
    removeHook: (n) => {
      const id = teamId.current
      if (sheet.hooks && id !== null) followHooks('remove', () => removeChannel(id, n), n)
    },
    testHook: (n) => {
      const id = teamId.current
      if (sheet.hooks && id !== null) followHooks('test', () => testChannel(id, n), n)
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

