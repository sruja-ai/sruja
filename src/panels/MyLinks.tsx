import { Suspense, useCallback, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import type { SignedIn } from '../io/firebaseAuth.ts'
import { endOwnedShare, endTeamShare, listMyShares, listWatching, unwatchTeam, shareRefusalReason } from '../io/share.ts'
import { lazyPart } from './lazyPart.ts'
import { openWatched } from './linkOpen.ts'
import type { MyShare, Watching } from '../io/share.ts'
import { useOwnLinks } from '../state/ownLinks.ts'
import { useUi } from '../state/ui.ts'

const AccessReview = lazyPart(() => import('./AccessReview.tsx').then(part => ({ default: part.AccessReview })))

/*
 * The list of shares this person made on any device, once they sign in. Anonymous notes kept only in this browser
 * stay under `sruja:shares` and are not listed here.
 */

/** Google's mark, in its four colours, as its sign-in branding asks. Nothing in the app reads it; it is a picture. */
function GoogleG() {
  return (
    <svg className="share__google-g" width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  )
}

/** What one link this person made reads as: its name, who may open it, until when, and the way to stop it. */
export function LinkRows({
  rows,
  onOpen,
  onSettings,
  onStop,
}: {
  rows: readonly MyShare[]
  onOpen?: (one: MyShare) => void
  onSettings?: (one: MyShare) => void
  onStop?: (one: MyShare) => void
}) {
  return (
    <ul className="share__list">
      {rows.map((one) => (
        <li key={one.id} className="share__row">
          <button type="button" className="text-button" onClick={() => onOpen?.(one)}>
            {one.title || one.id}
          </button>
          <span className={one.mode === 'team' ? 'share__badge share__badge--team' : 'share__badge share__badge--anyone'}>
            {one.mode === 'team' ? 'team' : 'anyone'}
          </span>
          {/* The date is the service's to give: none said, none shown, and no date of the page's own invention. */}
          {typeof one.expiresAt === 'string' && one.expiresAt !== '' && <span className="share__row-until">until {one.expiresAt.slice(0, 10)}</span>}
          <button type="button" className="text-button" onClick={() => onSettings?.(one)}>
            Link settings
          </button>
          <button type="button" className="text-button" onClick={() => onStop?.(one)}>
            Stop
          </button>
        </li>
      ))}
    </ul>
  )
}


/** What one watched link reads as: its name, how far the link has come, and, where that is past what this person has seen, a dot and the summary of what changed. Pressing the row opens the link; Stop ends the watching. */
export function WatchingRows({ rows, onOpen, onStop }: { rows: readonly Watching[]; onOpen?: (one: Watching) => void; onStop?: (one: Watching) => void }) {
  return (
    <ul className="share__list">
      {rows.map((one) => {
        const details = [one.note?.trim(), ...one.summary.split('\n').map((line) => line.trim())].filter((part): part is string => Boolean(part))
        return (
          <li key={one.id} className="share__row">
            <button type="button" className="text-button" onClick={() => onOpen?.(one)}>
              {one.title || one.id}
            </button>
            <span className="share__row-until">v{one.latestVersion}</span>
            {one.latestVersion > one.lastSeenVersion && (
              <>
                <span className="share__dot" role="img" aria-label="A version you have not seen" />
                {details.length > 0 && <span className="share__row-note">{details.join(' · ')}</span>}
              </>
            )}
            <button type="button" className="text-button" onClick={() => onStop?.(one)}>
              Stop
            </button>
          </li>
        )
      })}
    </ul>
  )
}

/**
 * The Watching section as it stands: the rows where there are any, with a reason said below them too — a stop the
 * service refused must not go unsaid just because other rows are still on the list — and where there are none, the
 * reason, or where to start.
 */
export function WatchingList({ rows, said, onOpen, onStop }: { rows: readonly Watching[]; said: string | null; onOpen?: (one: Watching) => void; onStop?: (one: Watching) => void }) {
  if (rows.length === 0) {
    return said !== null ? (
      <p className="share__note is-warning" role="status">
        {said}
      </p>
    ) : (
      <p className="share__note">Nothing watched yet. Watch a team link from its newer-version bar or from the Share sheet.</p>
    )
  }
  return (
    <>
      <WatchingRows rows={rows} onOpen={onOpen} onStop={onStop} />
      {said !== null && (
        <p className="share__note is-warning" role="status">
          {said}
        </p>
      )}
    </>
  )
}

/** The branded sign-in, for the sheet whose choice needs it: My links, and the team choice of Share. `quiet` sets it under
    the sheet's own primary action, where the choice it serves is not the one on offer; the colours stay the brand's own. */
export function SignInWithGoogle({ then, quiet = false }: { then?: () => void; quiet?: boolean } = {}): ReactNode {
  return (
    <button
      type="button"
      className={quiet ? 'share__google is-quiet' : 'share__google'}
      data-testid="sign-in"
      onClick={async () => {
        await firebaseAuth().signInWithGoogle()
        then?.()
      }}
    >
      <GoogleG />
      Sign in with Google
    </button>
  )
}

/** `watchingChanges` goes up when a watch changes elsewhere, and `onWatchingChanged` runs after one was ended here. */
export function MyLinks({ onOpen, watchingChanges = 0, onWatchingChanged }: { onOpen?: (one: MyShare) => void; watchingChanges?: number; onWatchingChanged?: () => void }) {
  const [who, setWho] = useState<SignedIn | null>(() => firebaseAuth().current())
  const [reviewing, setReviewing] = useState(false)
  const [rows, setRows] = useState<MyShare[]>([])
  // The team links this person watches, with why the list said nothing, where it said nothing.
  const [watching, setWatching] = useState<Watching[]>([])
  const [watchSaid, setWatchSaid] = useState<string | null>(null)
  const [said, setSaid] = useState<string | null>(null)
  // Whether a try of the sign-in stands: while it does, the press is held, so two tries are not asked of the popup at once.
  const [trying, setTrying] = useState(false)

  useEffect(
    () =>
      firebaseAuth().whenChanged((next) => {
        setWho(next)
        if (next?.uid !== who?.uid) {
          setReviewing(false)
          setSaid(null)
        }
        // A sign-out (including one from another tab) clears the lists, which belong to the signed-out session.
        if (next === null || next.uid !== who?.uid) {
          setRows([])
          setWatching([])
          setWatchSaid(null)
        }
      }),
    [who?.uid],
  )

  // Reads the links this person made and watches. The lists are cleared on sign-out, so a stale read is never shown.
  const readLinks = useCallback(async () => {
    const uid = firebaseAuth().current()?.uid ?? null
    const token = await firebaseAuth().idToken()
    if (!uid || uid !== firebaseAuth().current()?.uid) return null
    const mine = token ? await listMyShares(token) : null
    const watched = token ? await listWatching(token) : null
    return { uid, mine, watched }
  }, [])
  const showLinks = useCallback((read: Awaited<ReturnType<typeof readLinks>>) => {
    if (!read || read.uid !== firebaseAuth().current()?.uid) return
    setRows(read.mine?.ok ? read.mine.value : [])
    useOwnLinks.getState().keepOwnLinks(read.uid, read.mine?.ok ? read.mine.value : null)
    setWatching(read.watched?.ok ? read.watched.value : [])
    setWatchSaid(read.watched && !read.watched.ok ? shareRefusalReason(read.watched.reason, 'open') : null)
  }, [])

  useEffect(() => {
    if (!who) return
    let live = true
    void readLinks().then((read) => {
      if (live) showLinks(read)
    })
    return () => {
      live = false
    }
  }, [who, watchingChanges, readLinks, showLinks])

  if (!firebaseAuth().available) return null

  const settings = (one: MyShare) => useUi.getState().setLinkSettings({ id: one.id, mode: one.mode, title: one.title || one.id, expiresAt: one.expiresAt })
  const stop = async (one: MyShare) => {
    const token = await firebaseAuth().idToken()
    if (!token) return
    const ended = one.mode === 'team' ? await endTeamShare(one.id, token) : await endOwnedShare(one.id, token)
    setSaid(ended.ok ? 'Stopped.' : shareRefusalReason(ended.reason, 'stop'))
    if (ended.ok) showLinks(await readLinks())
  }

  // Ends the watching of one row, the owner's own link among them: the row is read back out of the list on the way,
  // and where the service said no, the reason stands where the Watching list is.
  const stopWatching = async (one: Watching) => {
    const token = await firebaseAuth().idToken()
    if (!token) return
    const stopped = await unwatchTeam(one.id, token)
    setWatchSaid(stopped.ok ? null : shareRefusalReason(stopped.reason, 'stop'))
    if (stopped.ok) {
      showLinks(await readLinks())
      onWatchingChanged?.()
    }
  }

  // The confirm of the Workspace did not go through at the last sign-in: sign in once more, and the links are read
  // back for whoever is in then. What is said of it is driven by who is in, so a try that works clears the saying —
  // and one that lands where the last did says so, where the press was made.
  const tryAgain = async () => {
    setTrying(true)
    try {
      const after = await firebaseAuth().signInWithGoogle()
      showLinks(await readLinks())
      setSaid(after?.sessionFailed ? 'We tried again, and the Workspace still could not be confirmed. You can try once more.' : null)
    } finally {
      setTrying(false)
    }
  }

  if (!who) {
    return (
      <div className="share__mine" data-testid="my-links-signed-out">
        <p className="dialog__text">Sign in to see the links you made on any device.</p>
        <button
          type="button"
          className="share__google"
          data-testid="sign-in"
          onClick={async () => {
            await firebaseAuth().signInWithGoogle()
            showLinks(await readLinks())
          }}
        >
          <GoogleG />
          Sign in with Google
        </button>
      </div>
    )
  }

  return (
    <div className="share__mine" data-testid="my-links">
      <div className="share__account">
        <span className="share__account-name">Signed in as {who.email ?? who.uid}</span>
        {who.hd && <span className="share__badge share__badge--team">Workspace {who.hd}</span>}
        <button
          type="button"
          className="text-button"
          onClick={async () => {
            await firebaseAuth().signOut()
            setRows([])
            setWatching([])
            setWatchSaid(null)
          }}
        >
          Sign out
        </button>
      </div>
      {/* Where the claims still know the Workspace, team links work with it: no doubt is said. */}
      {who.sessionFailed && !who.hd && (
        <p className="share__note is-warning" role="status">
          We signed you in, but could not confirm your Workspace just now, so team links stay off.{' '}
          <button type="button" className="text-button" disabled={trying} onClick={() => void tryAgain()}>
            {trying ? 'Trying…' : 'Try again'}
          </button>
        </p>
      )}
      <p className="share__note">
        Team links are stored so signed-in teammates can open them — we can read those. Anyone-with-the-link carries
        only what the diagram itself carries.
      </p>
      {who.hd && <>
        <button type="button" className="button" aria-expanded={reviewing} onClick={() => setReviewing(!reviewing)}>
          {reviewing ? 'Close access review' : 'Review teammate access'}
        </button>
        {reviewing && <Suspense fallback={<p role="status">Loading access review…</p>}>
          <AccessReview key={who.uid} uid={who.uid} settings={settings} />
        </Suspense>}
      </>}
      {rows.length === 0 ? (
        <p className="share__note">No links yet.</p>
      ) : (
        <LinkRows rows={rows} onOpen={onOpen} onSettings={settings} onStop={(one) => void stop(one)} />
      )}
      {/* The links this person watches. Opening one is the last thing the sheet does: the copy that opens remembers
         how far it had come, which is what takes the dot away. */}
      <h3 className="help__heading">Watching</h3>
      <WatchingList
        rows={watching}
        said={watchSaid}
        onOpen={(one) => {
          void openWatched(one)
        }}
        onStop={(one) => void stopWatching(one)}
      />
      {said && (
        <p className="share__note" role="status">
          {said}
        </p>
      )}
    </div>
  )
}
