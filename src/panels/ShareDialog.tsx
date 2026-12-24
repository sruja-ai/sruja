import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { askShareService, linkTo, listWatching, watchTeam, unwatchTeam, shareRefusalReason } from '../io/share.ts'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { shareOf } from '../io/shareRecords.ts'
import { copyText } from '../io/systemClipboard.ts'
import { hasPublishBase } from '../state/publishOffer.ts'
import { originOf, ownedRecordOf, restoredTeamState } from '../state/teamLinks.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'
import { lazyPart } from './lazyPart.ts'
import { PersonCheck } from './PersonCheck.tsx'
import { makeTeamLink } from './makeTeamLink.ts'
import { NOTHING_ASKED, type ShareActions, type ShareSheet as Sheet, type TeamHooks, type TeamPublish } from './share.ts'
import { COPIED_FOR, asksPerson, madeTeamSheet, oneAtATime, publishTeamUpdate, reloadLatestTeam, stopActiveShare, loadTeamHooks, activeUrlOf, emptyHooks, addChannel, removeChannel, testChannel, withAuth } from './shareFlows.ts'
import { ShareSheet } from './ShareSheet.tsx'
import { PublishSheet } from './PublishSheet.tsx'
import { withPublishAccess } from './publishAccess.ts'
import type { LinkAccessState } from './useLinkAccess.ts'
import { teamPublishPrefs, type TeamPublishPrefs } from './teamPublishPrefs.ts'
import { LinkSettings } from './LinkSettings.tsx'
const LinkAccess = lazyPart(() => import('./LinkAccessControl.tsx').then((module) => ({ default: module.LinkAccess })))

/** Opens Share, Publish or the settings of a link from the Library or Publish. */
export function ShareDialog() {
  const sharing = useUi((state) => state.sharing)
  const publishing = useUi((state) => state.publishing)
  const settingsFor = useUi((state) => state.linkSettings)
  const [person, setPerson] = useState(() => firebaseAuth().current()?.uid ?? null)
  useEffect(() => {
    if (sharing || publishing) return firebaseAuth().whenChanged((who) => setPerson(who?.uid ?? null))
  }, [sharing, publishing])
  if (settingsFor !== null) return <LinkSettings key={settingsFor.id} row={settingsFor} onClose={() => useUi.getState().setLinkSettings(null)} />
  if (!sharing && !publishing) return null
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
  // The name of this diagram's own team link, kept beside the sheet so a publish names it without reading it out of the link again.
  const [teamId, setTeamId] = useState<string | null>(null)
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
    return () => {
      mounted.current = false
    }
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
      const had = shareOf(diagram.current)
      const now = useDiagrams.getState().toShare()
      maxBytes.current = asked.value.maxBytes
      // A team link this browser published from this diagram is the sheet's own; a link it only opened is a copy, and stays out of it.
      const home = originOf(diagram.current)
      const own = home !== null ? ownedRecordOf(home.share) : null
      // The title stands where the last publish left it, or is the diagram's own name; the lifetime
      // is the service's to say, so the restored block carries none. A reopened sheet sends them again.
      const again = restoredTeamState(own)
      setTeamTitle(again.title !== '' ? again.title : useDiagrams.getState().name)
      setTeamDays(again.days)
      const restored: TeamPublish | null =
        home && own
          ? { url: linkTo(window.location.href, { id: home.share, key: null }), until: '', version: home.version, publishing: false, conflict: false, note: '', summary: null }
          : null
      if (restored && home) {
        setTeamId(home.share)
      }
      setSheet({
        check: asked.value.turnstile ?? 'none',
        link: had ? { url: linkTo(window.location.href, had), until: had.expiresAt, changed: had.of !== now.of } : null,
        tooLarge: now.size > asked.value.maxBytes,
        doing: 'nothing',
        ready: asked.value.turnstile === null,
        trouble: null,
        copying: 'idle',
        stopping: false,
        includeEvidence: false,
        canTeam: firebaseAuth().available,
        teamReady: Boolean(firebaseAuth().current()?.hd),
        mode: 'link',
        teamTitle: again.title !== '' ? again.title : useDiagrams.getState().name,
        teamDays: again.days,
        team: restored ?? undefined,
        // The channels block comes up beside the link, before anything is heard back: the field takes typing from
        // the first moment, and the fetch that follows only fills the list or says why it could not.
        hooks: restored ? emptyHooks() : undefined,
      })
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
          setSheet((sheet) => (sheet.copy?.share === home.share ? { ...sheet, copy: { ...sheet.copy, watching: mine } } : sheet))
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
    () =>
      firebaseAuth().whenChanged((who) => {
        setSheet((sheet) => withAuth(sheet, who, firebaseAuth().available))
      }),
    [],
  )

  const onProof = useCallback((proof: string | null) => setProof(proof), [])

  const make = async () => {
    setSheet((sheet) => ({ ...sheet, doing: 'sending', trouble: null }))
    const made = await useDiagrams.getState().share(proof, window.location.href, sheet.includeEvidence)
    // The proof was good for that ask. The check asks again wherever it is still on show.
    setProof(null)
    setAsks((asks) => asks + 1)
    if (made.ok && !made.remembered && !mounted.current) {
      const offer = (message: string) =>
        useUi.getState().toast('error', message, {
          stays: true,
          detail: made.link,
          action: {
            label: 'Copy link',
            // The message goes away when its button is pressed, so a copy that was refused brings the address back.
            run: () => void copyText(made.link).then((copied) => {
              if (!copied) offer('The browser would not let the link be copied. Select it here and copy it yourself.')
            }),
          },
        })
      offer('The link was made after Share closed, and this browser could not keep a note of it. Copy it now.')
    }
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

  const stop = () =>
    stopActiveShare({ mode, diagramId: diagram.current, teamId }, setSheet, () => {
      setTeamId(null)
    })

  const copy = async () => {
    const url = activeUrlOf({ mode, link: sheet.link, team: sheet.team })
    if (!url) return
    const ok = await copyText(url)
    setSheet((sheet) => ({ ...sheet, copying: ok ? 'copied' : 'refused' }))
  }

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
    // The same packing as an anonymous link: the open diagram and every diagram its blocks open.
    const { id: diagramId, toTeamJson } = useDiagrams.getState()
    const diagramJson = toTeamJson(sheet.includeEvidence)
    setSheet((sheet) => ({ ...sheet, doing: 'sending', trouble: null }))
    const made = await makeTeamLink({ diagramId, diagramJson, ...what })
    if (made.ok) {
      const { id, version } = made
      setTeamId(id)
      const own: TeamPublish = {
        url: linkTo(window.location.href, { id, key: null }),
        until: made.expiresAt,
        version, publishing: false, conflict: false, note: '', summary: null,
      }
      setSheet((sheet) => madeTeamSheet(sheet, own))
      // The channels block shows with the link: what channels it has is heard now, once.
      void loadTeamHooks(id, onHooks)
      return
    }
    setSheet((sheet) => ({ ...sheet, doing: 'nothing', trouble: made.trouble }))
  }

  // The flow says each step as it happens, and the sheet follows: trouble is replaced only where the flow says one.
  const onTeam = (next: TeamPublish, trouble?: string | null) => {
    setSheet((current) => ({ ...current, team: next, ...(trouble === undefined ? {} : { trouble }) }))
  }

  const publish = (note: string, prefs: TeamPublishPrefs = {}) => {
    const { team, includeEvidence } = sheet
    if (!team || teamId === null || !isStillOpen()) return
    runTeamRequest(() => publishTeamUpdate({ id: teamId, diagramId: diagram.current, title: prefs.title?.trim() ?? '', days: prefs.days, note, team, includeEvidence }, onTeam))
  }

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
          setSheet((current) => ({ ...current, link: null }))
        }
        onTeam(next, trouble)
      }).finally(() => setReloading(false))
    })
  }

  // The Watch under a copy's link: the label turns at once, the ask of the service follows, and where it is
  // refused, the label turns back and the reason is said where the row is.
  const toggleCopyWatch = () => {
    const copy = sheet.copy
    if (!copy) return
    const next = !copy.watching
    setSheet((sheet) => (sheet.copy ? { ...sheet, copy: { ...sheet.copy, watching: next, trouble: null } } : sheet))
    void (async () => {
      const token = await firebaseAuth().idToken()
      if (!token) {
        setSheet((sheet) => (sheet.copy ? { ...sheet, copy: { ...sheet.copy, watching: !next, trouble: 'Sign in to watch this team link.' } } : sheet))
        return
      }
      const back = next ? await watchTeam(copy.share, token) : await unwatchTeam(copy.share, token)
      if (!back.ok) {
        setSheet((sheet) => (sheet.copy ? { ...sheet, copy: { ...sheet.copy, watching: !next, trouble: shareRefusalReason(back.reason, 'open') } } : sheet))
      }
    })()
  }

  const actions: ShareActions = {
    make: () => void (mode === 'team' ? makeTeam({ title: teamTitle || 'Team link', days: teamDays }) : make()),
    makeTeam: (what) => void makeTeam(what),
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
      if (sheet.hooks && teamId !== null) void addChannel({ id: teamId, hooks: sheet.hooks }, onHooks)
    },
    removeHook: (n) => {
      if (sheet.hooks && teamId !== null) void removeChannel({ id: teamId, n, hooks: sheet.hooks }, onHooks)
    },
    testHook: (n) => {
      if (sheet.hooks && teamId !== null) void testChannel({ id: teamId, n, hooks: sheet.hooks }, onHooks)
    },
    copy: () => void copy(),
    setIncludeEvidence: (include) => {
      const now = useDiagrams.getState().toShare(include)
      const had = shareOf(diagram.current)
      setSheet((sheet) => ({
        ...sheet,
        includeEvidence: include,
        tooLarge: maxBytes.current !== null && now.size > maxBytes.current,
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
      setSheet((current) => ({ ...current, team: undefined, madeTeamHere: undefined }))
      useUi.getState().setPublishing(false)
      useUi.getState().setSharing(true)
    },
    close,
  }
  const renderSheet = (access?: LinkAccessState, controls?: ReactNode) => {
    const owner = access?.access?.part === 'owner'
    const prefs = access?.uid && owner && teamId ? teamPublishPrefs(teamId, access.uid) : {}
    if (publishing) {
      return (
        <PublishSheet
          owner={owner}
          lifetime={prefs.days}
          opener={opener}
          accessNotice={access === undefined ? controls : undefined}
          sheet={{ ...withPublishAccess(sheet, access, teamId !== null && ownedRecordOf(teamId) !== null), mode, teamTitle: prefs.title || (teamId && ownedRecordOf(teamId)?.title) || '', teamDays, teamReady: access !== undefined && sheet.teamReady, ready: sheet.check !== 'asking' && (asksPerson(sheet.check) ? proof !== null : true) }}
          actions={{ ...actions, publishTeam: (note) => publish(note, prefs) }}
        />
      )
    }
    return (
      <ShareSheet
        linkAccess={controls}
        opener={opener}
        sheet={{ ...sheet, mode, teamTitle, teamDays, ready: sheet.check !== 'asking' && (asksPerson(sheet.check) ? proof !== null : true) }}
        actions={actions}
      >
        {asksPerson(sheet.check) && <PersonCheck site={sheet.check} onProof={onProof} askAgain={asks} />}
      </ShareSheet>
    )
  }
  const id = sheet.copy?.share ?? (sheet.team ? teamId : null)
  return id ? (
    <Suspense fallback={renderSheet()}>
      <LinkAccess id={id} prepareOnRead={!publishing} onManage={actions.linkSettings} renderUnavailable={(notice) => renderSheet(undefined, notice)}>
        {renderSheet}
      </LinkAccess>
    </Suspense>
  ) : renderSheet()
}
