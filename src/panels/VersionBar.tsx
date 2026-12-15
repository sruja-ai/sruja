import { Bell, BellRing, History } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Landing } from '../io/compare.ts'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { fetchTeamHead, fetchTeamVersion, fetchTeamVersions, listWatching, unwatchTeam, watchTeam, whyNot } from '../io/share.ts'
import type { TeamHead, TeamVersionInfo } from '../io/share.ts'
import { landAt } from '../io/startup.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { originOf } from '../state/teamLinks.ts'
import type { Origin } from '../state/teamLinks.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'
import { headCheckDue } from './versionCheck.ts'

/*
 * The strip a copy of a team link stands under, and the list of the link's versions. A copy remembers the link it was
 * opened from (that is `state/teamLinks.ts`); this asks that link how far it has come now and then, and says so where
 * the copy is behind. Everything the bar says it is given; what it is given is worked out in `VersionBarFor`, its
 * parent, which App puts above the line of status.
 */

/** The day a version went out, as this page's own words give it: "14 Dec". */
function publishedDay(at: string): string {
  const day = Date.parse(at)
  return Number.isNaN(day) ? '' : new Date(day).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

/** The lines a summary was said in, the empty ones left out. */
const lines = (summary: string): string[] => summary.split('\n').filter((line) => line !== '')

export type VersionBarProps = {
  /** How far the link has come, as the last ask of its head said. Null where it has not been asked yet. */
  head: TeamHead | null
  /** The team link this diagram was opened from, or null where it came from none. */
  origin: Origin | null
  /** Whether this person is watching the link. */
  watching: boolean
  /** The versions of the link, while the history is on show. Null while it is put away. */
  versions: TeamVersionInfo[] | null
  openLatest: () => void
  showHistory: () => void
  toggleWatch: () => void
  openVersion: (n: number) => void
  closeHistory: () => void
}

/**
 * The bar itself: quiet where this diagram came from no team link, where the link has not been asked yet, and where
 * the copy is the latest. Behind, it says so and offers the latest beside this one, a Watch of the link, and the
 * link's history — which, once open, stays open while the copy itself is caught up.
 */
export function VersionBar({ head, origin, watching, versions, openLatest, showHistory, toggleWatch, openVersion, closeHistory }: VersionBarProps) {
  const behind = origin !== null && head !== null && head.version > origin.version
  if (!behind && versions === null) return null
  return (
    <>
      {behind && head !== null && origin !== null && (
        <div className="versionbar" role="region" aria-label="Newer version">
          {/* Read out as it arrives, so the news is heard without being looked for. */}
          <p className="versionbar__words" role="status">
            A newer version, {head.version}, was published on {publishedDay(head.publishedAt)}
            {head.note === '' ? '' : `: ${head.note}`}
          </p>
          <span className="versionbar__actions">
            <button type="button" className="button button--primary" onClick={openLatest}>
              Open it beside this one
            </button>
            <button type="button" className={watching ? 'button is-on' : 'button'} aria-pressed={watching} onClick={toggleWatch}>
              {watching ? <BellRing size={14} aria-hidden="true" /> : <Bell size={14} aria-hidden="true" />}
              {watching ? 'Watching' : 'Watch'}
            </button>
            <button type="button" className="button" onClick={showHistory}>
              <History size={14} aria-hidden="true" />
              History
            </button>
          </span>
        </div>
      )}
      {versions !== null && (
        <Dialog title="Version history" onClose={closeHistory}>
          {versions.length === 0 ? (
            <p className="panel-hint">No versions of this link yet. The first publish makes one.</p>
          ) : (
            <VersionRows versions={versions} onOpen={openVersion} />
          )}
          <div className="dialog__actions">
            <button type="button" className={watching ? 'button is-on' : 'button'} aria-pressed={watching} onClick={toggleWatch}>
              {watching ? 'Watching' : 'Watch'}
            </button>
            <span className="dialog__spacer" />
            <button type="button" className="button button--primary" onClick={closeHistory}>
              Close
            </button>
          </div>
        </Dialog>
      )}
    </>
  )
}

/** One version of a team link, as a row: its number, its day, who published it, what changed, and the change in full. Pressing the row opens the version beside what is here. */
export function VersionRows({ versions, onOpen }: { versions: readonly TeamVersionInfo[]; onOpen: (n: number) => void }) {
  if (versions.length === 0) return null
  return (
    <ul className="versionlist">
      {versions.map((version) => (
        <li key={version.n}>
          <button type="button" className="versionlist__row" onClick={() => onOpen(version.n)}>
            <span className="versionlist__about">
              <strong className="versionlist__n">Version {version.n}</strong>
              <span className="versionlist__when">{publishedDay(version.publishedAt)}</span>
              <span className="versionlist__who">{version.publishedBy}</span>
            </span>
            {version.note !== '' && <span className="versionlist__note">{version.note}</span>}
            {lines(version.summary).length > 0 && (
              <ul className="versionlist__summary">
                {lines(version.summary).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            )}
          </button>
        </li>
      ))}
    </ul>
  )
}

/**
 * Opens one version of a team link beside what is on screen and, when the version (or its head/history
 * row) names a landing, goes to the changed diagram and selects the changed block.
 */
export async function openVersionAt(share: string, n: number, fallbackLanding?: Landing): Promise<void> {
  const token = await firebaseAuth().idToken()
  if (!token) {
    useUi.getState().toast('error', 'Sign in to open a version of this team link.')
    return
  }
  const fetched = await fetchTeamVersion(share, n, token)
  if (!fetched.ok) {
    useUi.getState().toast('error', whyNot(fetched.reason, 'open'))
    return
  }
  const opened = await useDiagrams.getState().openTeamVersion(share, n, JSON.stringify(fetched.value.diagram))
  const landing = fetched.value.landing ?? fallbackLanding
  if (opened && landing) await landAt(landing)
}

/**
 * The bar's parent: it follows the open diagram, reads the link the diagram came from, and asks that link how far it
 * has come — once as the diagram arrives, and again whenever the page comes back, a minute at least between asks, and
 * only where someone is signed in, since a head ask wants a token. Its controls open the latest beside the copy,
 * open the version a row names, put the history up and down, and follow the person's Watch. App mounts it under the
 * id of the open diagram, so another diagram starts it afresh, with nothing known of the last one's link.
 */
export function VersionBarFor() {
  const openId = useDiagrams((state) => state.id)
  // The Share sheet moves a copy's origin where it publishes from it; its going and coming is heard only so that the
  // read below happens again, and the bar is not left saying a newer version the sheet has just caught up with.
  const sharing = useUi((state) => state.sharing)
  // The link this copy came from, read where it is kept each time this draws, so what it says is never a step behind.
  const origin = originOf(openId)
  const [head, setHead] = useState<TeamHead | null>(null)
  const [versions, setVersions] = useState<TeamVersionInfo[] | null>(null)
  const [watching, setWatching] = useState(false)
  // When the head was last asked, so the asks stay at most one to a minute.
  const lastCheck = useRef<number | null>(null)
  // The link whose watching was last asked, so the ask is made once for each link the bar stands under.
  const askedWatching = useRef<string | null>(null)

  useEffect(() => {
    const check = async () => {
      const fresh = originOf(openId)
      if (fresh === null || !headCheckDue(lastCheck.current, Date.now())) return
      // Where nobody is signed in, an ask would wake Firebase for nothing: the head wants a token.
      if (firebaseAuth().current() === null) return
      lastCheck.current = Date.now()
      const token = await firebaseAuth().idToken()
      if (!token) return
      const asked = await fetchTeamHead(fresh.share, token)
      // A link that says nothing any more (it may have run out) is taken as no news, not as an old one held on to.
      setHead(asked.ok ? asked.value : null)
    }
    void check()
    const onWake = () => {
      if (document.visibilityState === 'visible') void check()
    }
    document.addEventListener('visibilitychange', onWake)
    window.addEventListener('focus', onWake)
    return () => {
      document.removeEventListener('visibilitychange', onWake)
      window.removeEventListener('focus', onWake)
    }
  }, [openId, sharing])

  // Whether this person watches the link is asked once for each link the bar stands under, so the Watch starts
  // where they left it. Where nobody is signed in, the ask waits: it, too, would wake Firebase for nothing — and
  // the sheet's opening and closing is heard below, so a sign-in made there asks once the sheet is gone.
  useEffect(() => {
    const share = originOf(openId)?.share
    if (share === undefined || askedWatching.current === share) return
    if (firebaseAuth().current() === null) return
    askedWatching.current = share
    let live = true
    void (async () => {
      const token = await firebaseAuth().idToken()
      if (!token || !live) return
      const heard = await listWatching(token)
      if (!live) return
      setWatching(heard.ok ? heard.value.some((one) => one.id === share) : false)
    })()
    return () => {
      live = false
    }
  }, [openId, sharing])

  // The latest and any one version go the same way: fetched, then opened as new diagrams by the store, the way a
  // shared link opens — nothing this browser has changed is written over, and the copy remembers the version it holds.
  const openAt = (n: number, fallbackLanding?: Landing) => {
    if (origin === null) return
    void openVersionAt(origin.share, n, fallbackLanding)
  }

  const showHistory = () => {
    if (origin === null) return
    void (async () => {
      const token = await firebaseAuth().idToken()
      if (!token) {
        useUi.getState().toast('error', 'Sign in to see the versions of this team link.')
        return
      }
      const asked = await fetchTeamVersions(origin.share, token)
      if (!asked.ok) {
        useUi.getState().toast('error', whyNot(asked.reason, 'open'))
        return
      }
      setVersions(asked.value)
    })()
  }

  // The Watch of the bar and of the history: the label turns at once, and the ask of the service follows. Where
  // the service refuses, the label turns back and what went wrong is said, the way the bar's other asks say theirs.
  const toggleWatch = () => {
    if (origin === null) return
    const next = !watching
    setWatching(next)
    void (async () => {
      const token = await firebaseAuth().idToken()
      if (!token) {
        setWatching(!next)
        useUi.getState().toast('error', 'Sign in to watch this team link.')
        return
      }
      const back = next ? await watchTeam(origin.share, token) : await unwatchTeam(origin.share, token)
      if (!back.ok) {
        setWatching(!next)
        useUi.getState().toast('error', whyNot(back.reason, 'open'))
      }
    })()
  }

  return (
    <VersionBar
      head={head}
      origin={origin}
      watching={watching}
      versions={versions}
      openLatest={() => {
        if (head !== null) openAt(head.version, head.landing)
      }}
      showHistory={showHistory}
      toggleWatch={toggleWatch}
      openVersion={(n) => openAt(n, versions?.find((one) => one.n === n)?.landing)}
      closeHistory={() => setVersions(null)}
    />
  )
}
