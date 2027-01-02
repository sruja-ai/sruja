import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Audience } from '../io/linkAccess.ts'
import { githubSignInIs } from '../io/githubSignIn.ts'
import { askShareService, linkTo, listWatching, watchTeam, unwatchTeam, shareRefusalReason } from '../io/share.ts'
import { withToken } from '../io/withToken.ts'
import { firebaseAuth, ownerOf, sealsWithSignIn } from '../io/firebaseAuth.ts'
import { shareOf } from '../io/shareRecords.ts'
import { copyText } from '../io/systemClipboard.ts'
import { hasPublishBase } from '../state/publishOffer.ts'
import { publicLinkCopyOf } from '../state/publicLinkCopy.ts'
import { originOf, ownedRecordOf, restoredTeamState } from '../state/teamLinks.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'
import { offerUnkeptLink } from './offerUnkeptLink.ts'
import { PersonCheck } from './PersonCheck.tsx'
import { makeTeamLink } from './makeTeamLink.ts'
import { oneAtATime } from './oneAtATime.ts'
import { idleTeamPublish, NOTHING_ASKED, pendingReaderDraft, shareCopyUrl, type ShareActions, type ShareSheet as Sheet, type TeamHooks, type TeamPublish } from './share.ts'
import { COPIED_FOR, asksPerson, madeTeamSheet, publishTeamUpdate, reloadLatestTeam, stopActiveShare, loadTeamHooks, emptyHooks, addChannel, removeChannel, testChannel, withAuth } from './shareFlows.ts'
import { ShareSheet } from './ShareSheet.tsx'
import type { LinkAccessState } from './useLinkAccess.ts'
import { teamPublishPrefs, type TeamPublishPrefs } from './teamPublishPrefs.ts'
import { ShareLinkAccess, PublishDialogPart, LinkSettingsPart } from './ShareDialogParts.tsx'

export function ShareDialog() {
  const activeDiagram = useDiagrams((state) => state.id)
  const sharing = useUi((state) => state.sharing)
  const publishing = useUi((state) => state.publishing)
  const settingsFor = useUi((state) => state.linkSettings)
  const [person, setPerson] = useState(() => ownerOf(firebaseAuth().current()))
  useEffect(() => {
    if (sharing || publishing) return firebaseAuth().whenChanged((who) => setPerson(ownerOf(who)))
  }, [sharing, publishing])
  if (settingsFor !== null) return (
    <Suspense fallback={null}>
      <LinkSettingsPart key={JSON.stringify([activeDiagram, settingsFor.id])} row={settingsFor} onClose={() => useUi.getState().setLinkSettings(null)} />
    </Suspense>
  )
  if (!sharing && !publishing) return null
  // Not keyed by the diagram: Reload the latest opens another one under the open sheet. Any other move closes the sheet.
  return <ShareForm key={person} />
}

/** Asks the service what it wants, keeps the sheet up to date, and does what the sheet is asked to do. */
function ShareForm() {
  const empty = useDiagram((state) => state.model.nodes.length === 0)
  // The dialog shown while link access loads and its replacement share an opener.
  const originalOpener = useRef<HTMLElement | null | undefined>(undefined)
  const opener = useCallback((focused: HTMLElement | null) => {
    if (originalOpener.current === undefined) originalOpener.current = focused
    return originalOpener.current
  }, [])
  const [sheet, setSheet] = useState<Sheet>(NOTHING_ASKED)
  const [mode, setMode] = useState<'link' | 'team'>('link')
  const [teamTitle, setTeamTitle] = useState('')
  const [teamDays, setTeamDays] = useState<30 | 90 | 365>(90)
  const [teamId, setTeamId] = useState<string | null>(null)
  const previousShare = useRef<string | null>(null)
  const [runTeamRequest] = useState(oneAtATime)
  // The proof that a person is here, where the service asks for one. It is good for one ask of the service.
  const [proof, setProof] = useState<string | null>(null)
  // What the service said a link may hold, kept so that a choice made after it was heard (evidence in or out) is weighed against it too.
  const maxBytes = useRef<number | null>(null)
  // Goes up by one each time a proof was used, so that the check is made again.
  const [asks, setAsks] = useState(0)
  const close = () => {
    const ui = useUi.getState()
    if (ui.publishing) ui.setPublishing(false)
    else ui.setSharing(false)
  }
  const diagram = useRef(useDiagrams.getState().id)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  // An answer can arrive after this sheet has closed, when another diagram, or another sheet, may be open.
  const isStillOpen = () => mounted.current && useDiagrams.getState().id === diagram.current
  // How the channels block hears of each step: the block is replaced by what the flow last said of it.
  const onHooks = (hooks: TeamHooks) => setSheet((current) => ({ ...current, hooks }))

  useEffect(() => {
    let live = true
    const ui = useUi.getState()
    // Another account, or nobody, may be signed in since Publish was opened. Publish would then draw nothing and keep
    // Share from opening.
    if (ui.publishing && !hasPublishBase(diagram.current)) ui.setPublishing(false)
    void askShareService().then((asked) => {
      if (!live) return
      if (!asked.ok) {
        // Publish has nothing to show without the service, so Share says why.
        if (useUi.getState().publishing) {
          ui.setPublishing(false)
          ui.setSharing(true)
        }
        setSheet((sheet) => ({ ...sheet, check: 'no-answer', trouble: shareRefusalReason(asked.reason, 'link') }))
        return
      }
      githubSignInIs(asked.value.githubSignIn === true)
      const had = shareOf(diagram.current)
      const holds = had && publicLinkCopyOf(had)
      // Share opens as the link was last sent. Publish goes to other people, so it never takes this choice from the link.
      const includeEvidence = holds === 'with-evidence' && !useUi.getState().publishing
      // The service takes a Google sign-in as it stands and a GitHub one it has confirmed; anyone else keeps the guest's check.
      const guest = !sealsWithSignIn(firebaseAuth().current())
      maxBytes.current = asked.value.maxBytes
      // A team link this browser published from this diagram is the sheet's own; a link it only opened is a copy, and stays out of it.
      const home = originOf(diagram.current)
      previousShare.current = home?.share ?? null
      const own = home !== null ? ownedRecordOf(home.share) : null
      // The title stands where the last publish left it, or is the diagram's own name; the lifetime
      // is the service's to say, so the restored block carries none. A reopened sheet sends them again.
      const again = restoredTeamState(own)
      setTeamTitle(again.title !== '' ? again.title : useDiagrams.getState().name)
      setTeamDays(again.days)
      const restored = home && own ? idleTeamPublish(linkTo(window.location.href, { id: home.share, key: null }), '', home.version) : null
      if (restored && home) setTeamId(home.share)
      setSheet(withAuth({
        restrictedEnabled: asked.value.restrictedLinks,
        personalEnabled: asked.value.personalTeams === true,
        check: guest ? (asked.value.turnstile ?? 'none') : 'none',
        link: had ? { url: linkTo(window.location.href, had), until: had.expiresAt, changed: holds === 'out-of-date' } : null,
        tooLarge: useDiagrams.getState().toShare(includeEvidence).size > asked.value.maxBytes,
        doing: 'nothing',
        ready: !guest || asked.value.turnstile === null,
        trouble: null,
        copying: 'idle',
        stopping: false,
        includeEvidence,
        canTeam: firebaseAuth().available,
        teamReady: Boolean(firebaseAuth().current()?.hd),
        mode: 'link',
        teamTitle: again.title !== '' ? again.title : useDiagrams.getState().name,
        teamDays: again.days,
        team: restored ?? undefined,
        // The channels block comes up beside the link, before anything is heard back: the field takes typing from
        // the first moment, and the fetch that follows only fills the list or says why it could not.
        hooks: restored ? emptyHooks() : undefined,
      }, firebaseAuth().current(), firebaseAuth().available))
      // A copy of someone else's link says where it came from, with the Watch under it. Whether this person watches
      // is learned once, from the watching list, so it starts where they left it.
      if (home && !own && firebaseAuth().available) {
        setSheet((sheet) => ({ ...sheet, copy: { share: home.share, url: linkTo(window.location.href, { id: home.share, key: null }), watching: false, trouble: null } }))
        void (async () => {
          const token = await firebaseAuth().idToken()
          if (!token || !live) return
          const heard = await listWatching(token)
          if (!live) return
          const mine = heard.ok ? heard.value.some((one) => one.id === home.share) : false
          setSheet((sheet) => (sheet.copy?.share === home.share && sheet.copy.saving === undefined ? { ...sheet, copy: { ...sheet.copy, watching: mine } } : sheet))
        })()
      }
      // The owner's channels are brought once, where the owner's block is shown. A teammate's copy shows none, and
      // with no sign-in nothing is asked of the service.
      if (restored && home && firebaseAuth().available) {
        void loadTeamHooks(home.share, (hooks) => {
          if (live) onHooks(hooks)
        })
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
    () => firebaseAuth().whenChanged((who) => setSheet((sheet) => withAuth(sheet, who, firebaseAuth().available))),
    [],
  )

  const onProof = useCallback((proof: string | null) => setProof(proof), [])

  const make = async () => {
    if (sheet.check === 'asking') return
    setSheet((sheet) => ({ ...sheet, doing: 'sending', trouble: null }))
    // A send that cannot finish (a sign-in that would not refresh, a dead line) stands the sheet back up instead of leaving it busy.
    const made = await useDiagrams.getState().share(proof, window.location.href, sheet.includeEvidence).catch(() => ({ ok: false as const, reason: 'no-answer' as const }))
    // The proof was good for that ask. The check asks again wherever it is still on show.
    setProof(null)
    setAsks((asks) => asks + 1)
    if (made.ok && !made.remembered && !mounted.current) offerUnkeptLink(made.link)
    setSheet((sheet) =>
      made.ok
        ? {
            ...sheet,
            doing: 'nothing',
            link: { url: made.link, until: made.expiresAt, changed: false },
            // Without a note of it, this is the only time the link can be seen.
            trouble: made.remembered ? null : 'This browser could not keep a note of the link, so it cannot show it again. Copy it now.',
          }
        : { ...sheet, doing: 'nothing', trouble: shareRefusalReason(made.reason, 'link') },
    )
  }

  const stop = () => stopActiveShare({ mode, diagramId: diagram.current, teamId }, setSheet, () => {
    setTeamId(null)
    setSheet((current) => ({ ...current, readerEmails: undefined }))
  })

  const publishing = useUi((state) => state.publishing)

  // A link made before the diagram was emptied can still be stopped.
  if (empty && sheet.link === null) {
    return (
      <Dialog title="Share a link" onClose={close} opener={opener}>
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
    if (sheet.check === 'asking') return
    // The same packing as an anonymous link: the open diagram and every diagram its blocks open.
    const { id: diagramId, toTeamJson } = useDiagrams.getState()
    const diagramJson = toTeamJson(sheet.includeEvidence)
    setSheet((sheet) => ({ ...sheet, doing: 'sending', trouble: null }))
    const owner = ownerOf(firebaseAuth().current())
    const isCurrent = () => owner === ownerOf(firebaseAuth().current()) && diagramId === useDiagrams.getState().id
    const made = await makeTeamLink({ diagramId, diagramJson, includesEvidence: sheet.includeEvidence, audience: sheet.personalTeam ? 'personal' : sheet.teamAudience ?? 'workspace', previousShare: previousShare.current, ...what })
    if (!isCurrent()) return
    if (made.ok) {
      const { id, version } = made
      setTeamId(id)
      const own = idleTeamPublish(linkTo(window.location.href, { id, key: null }), made.expiresAt, version)
      setSheet((sheet) => madeTeamSheet(sheet, own))
      // The channels block shows with the link: what channels it has is heard now, once.
      void loadTeamHooks(id, onHooks)
      return
    }
    setSheet((sheet) => ({ ...sheet, doing: 'nothing', trouble: made.trouble }))
  }

  const onTeam = (next: TeamPublish, trouble?: string | null) => {
    setSheet((current) => ({ ...current, team: next, ...(trouble === undefined ? {} : { trouble }) }))
  }

  const publish = (note: string, prefs: TeamPublishPrefs = {}, expectedAudience?: Audience, recheckAccess?: LinkAccessState['retry']) => {
    const { team, includeEvidence } = sheet
    if (!team || teamId === null || !isStillOpen()) return
    const update = { id: teamId, diagramId: diagram.current, title: prefs.title?.trim() ?? '', days: prefs.days, note, team, includeEvidence, expectedAudience, recheckAccess }
    runTeamRequest(() => publishTeamUpdate(update, onTeam))
  }

  const isTooLarge = (size: number) => maxBytes.current !== null && size > maxBytes.current

  const reloadLatest = () => {
    const { team } = sheet
    if (!team || teamId === null) return
    const setReloading = (reloading: boolean) => setSheet((current) => (current.team ? { ...current, team: { ...current.team, reloading } } : current))
    runTeamRequest(async () => {
      setReloading(true)
      await reloadLatestTeam({ id: teamId, team, isWanted: () => isStillOpen() && useUi.getState().publishing }, (next, trouble) => {
        // The latest is open now, and the next publish is of that copy. The anonymous link shown was the other diagram's.
        if (mounted.current && !isStillOpen()) {
          diagram.current = useDiagrams.getState().id
          const { toShare } = useDiagrams.getState()
          setSheet((current) => ({ ...current, link: null, tooLarge: isTooLarge(toShare(current.includeEvidence).size) }))
        }
        onTeam(next, trouble)
      }).finally(() => setReloading(false))
    })
  }

  const toggleCopyWatch = (onDenied?: () => void) => {
    const copy = sheet.copy
    if (!copy || copy.saving) return
    const next = !copy.watching
    setSheet((sheet) => (sheet.copy ? { ...sheet, copy: { ...sheet.copy, saving: true, trouble: null } } : sheet))
    const owner = ownerOf(firebaseAuth().current())
    const current = () => owner === ownerOf(firebaseAuth().current()) && isStillOpen()
    void withToken(async (token) => {
      if (!current()) return { ok: false, reason: 'no-answer' }
      return next ? await watchTeam(copy.share, token) : await unwatchTeam(copy.share, token)
    }).then((back) => {
      if (!current()) return
      const denied = back && !back.ok && back.reason === 'restricted' && onDenied
      if (denied) denied()
      const trouble = !back ? 'Sign in to watch this team link.' : back.ok || denied ? null : shareRefusalReason(back.reason, 'open')
      setSheet((sheet) => sheet.copy ? { ...sheet, copy: {
        ...sheet.copy, saving: false, watching: back?.ok ? next : copy.watching, trouble,
      } } : sheet)
    })
  }

  const actions: ShareActions = {
    make: () => void (mode === 'team' ? makeTeam({ title: teamTitle || 'Team link', days: teamDays }) : make()),
    makeTeam: (what) => void makeTeam(what),
    setMode: (next) => {
      setMode(next)
      setSheet((current) => ({ ...current, mode: next, stopping: false, copying: 'idle', trouble: null }))
    },
    setReaderEmails: (readerEmails) => setSheet((current) => ({ ...current, readerEmails })),
    setTeamAudience: (teamAudience) => setSheet((current) => ({ ...current, teamAudience })),
    setTeamTitle: (title) => setTeamTitle(title),
    setTeamDays: (days) => setTeamDays(days),
    setTeamNote: (note) =>
      setSheet((current) => (current.team ? { ...current, team: { ...current.team, note } } : current)),
    publishTeam: (note, shown) => publish(note, {}, shown),
    reloadLatest,
    toggleCopyWatch: () => toggleCopyWatch(),
    setHookUrl: (url) => setSheet((current) => (current.hooks ? { ...current, hooks: { ...current.hooks, url } } : current)),
    addHook: () => {
      if (sheet.hooks && teamId !== null) void addChannel({ id: teamId, hooks: sheet.hooks }, onHooks)
    },
    removeHook: (n) => {
      if (sheet.hooks && teamId !== null) void removeChannel({ id: teamId, n, hooks: sheet.hooks }, onHooks)
    },
    testHook: (n) => {
      if (sheet.hooks && teamId !== null) void testChannel({ id: teamId, n, hooks: sheet.hooks }, onHooks)
    },
    copy: () => {
      const url = shareCopyUrl({ mode, link: sheet.link, team: sheet.team })
      if (url) void copyText(url).then((ok) => setSheet((current) => ({ ...current, copying: ok ? 'copied' : 'refused' })))
    },
    setIncludeEvidence: (include) => {
      const now = useDiagrams.getState().toShare(include)
      const had = shareOf(diagram.current)
      setSheet((sheet) => ({
        ...sheet,
        includeEvidence: include,
        tooLarge: isTooLarge(now.size),
        link: sheet.link === null || had === null ? sheet.link : { ...sheet.link, changed: had.of !== now.of },
      }))
    },
    askToStop: () => setSheet((sheet) => ({ ...sheet, stopping: true, trouble: null })),
    keep: () => setSheet((sheet) => ({ ...sheet, stopping: false })),
    stop: () => void stop(),
    // The file offered here stands in for the link: it follows the same choice about evidence.
    download: () => useDiagrams.getState().downloadShared(sheet.includeEvidence),
    linkSettings: () => {
      const id = teamId ?? sheet.copy?.share
      if (!id) return
      const ui = useUi.getState()
      ui.setPublishing(false)
      ui.setSharing(false)
      ui.setLinkSettings({ id, mode: 'team', title: teamTitle || 'Team link', expiresAt: sheet.team?.until ?? '' })
    },
    shareCopy: () => {
      // The sheet that asks who a link is for cannot ask while the owner's link stands on it.
      setSheet((current) => ({ ...current, team: undefined, madeTeamHere: undefined, readerEmails: undefined }))
      previousShare.current = originOf(diagram.current)?.share ?? null
      // The link's own title may be one this person can no longer see. A new link is named after the diagram.
      setTeamTitle(useDiagrams.getState().name)
      useUi.getState().setPublishing(false)
      useUi.getState().setSharing(true)
    },
    close,
  }
  const renderSheet = (access?: LinkAccessState, controls?: ReactNode) => {
    const owner = access?.access?.part === 'owner'
    const prefs = access?.uid && owner && teamId ? teamPublishPrefs(teamId, access.uid) : {}
    if (publishing && sheet.check === 'asking') return null
    if (publishing && sheet.team) {
      return (
        <Suspense fallback={null}>
          <PublishDialogPart
            access={access}
            owner={owner}
            lifetime={prefs.days}
            opener={opener}
            accessNotice={access === undefined ? controls : undefined}
            sheet={{ ...sheet, mode, teamTitle: access?.access ? prefs.title || (teamId && ownedRecordOf(teamId)?.title) || '' : '', teamDays }}
            actions={{ ...actions, publishTeam: (note, shown) => publish(note, prefs, shown, access?.retry) }}
          />
        </Suspense>
      )
    }
    return (
      <ShareSheet
        denied={access?.denied}
        linkAccess={controls}
        opener={opener}
        sheet={{ ...sheet, mode, teamTitle, teamDays, restrictedEnabled: sheet.restrictedEnabled && ((!sheet.copy && !sheet.team) || owner), personalTeam: access?.access?.owned?.personalTeam ?? sheet.personalTeam, ready: sheet.check !== 'asking' && (asksPerson(sheet.check) ? proof !== null : true) }}
        actions={{ ...actions, toggleCopyWatch: () => toggleCopyWatch(access && (() => access.retry('access-lost'))) }}
      >
        {asksPerson(sheet.check) && <PersonCheck site={sheet.check} onProof={onProof} askAgain={asks} />}
      </ShareSheet>
    )
  }
  const id = sheet.copy?.share ?? (sheet.team ? teamId : null)
  return id ? (
    <Suspense fallback={renderSheet()}>
      <ShareLinkAccess id={id} readerEmails={pendingReaderDraft(sheet)} prepareOnRead={!publishing} onManage={actions.linkSettings} renderUnavailable={(notice) => renderSheet(undefined, notice)}>
        {renderSheet}
      </ShareLinkAccess>
    </Suspense>
  ) : renderSheet()
}
