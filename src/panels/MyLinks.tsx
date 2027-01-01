import { endOwnedShare, endTeamShare, listMyShares } from '../io/ownedShares.ts'
import { Suspense, useCallback, useEffect, useState } from 'react'
import { firebaseAuth, ownerOf } from '../io/firebaseAuth.ts'
import type { SignedIn } from '../io/firebaseAuth.ts'
import { signInErrorMessage } from '../io/signInError.ts'
import { listWatching, unwatchTeam, shareRefusalReason } from '../io/share.ts'
import { keepDialogFocus } from './keepDialogFocus.ts'
import { lazyPart } from './lazyPart.ts'
import { openWatched } from './linkOpen.ts'
import { scrollMessageIntoView } from './scrollMessageIntoView.ts'
import { SignInButtons } from './SignInButtons.tsx'
import { keepSignInRefusal } from './signInRefusal.ts'
import { useSignOut } from './useSignOut.ts'
import type { MyShare, Refusal, Watching } from '../io/share.ts'
import { useOwnLinks } from '../state/ownLinks.ts'
import { RestrictedList } from './RestrictedShare.tsx'
import { useUi } from '../state/ui.ts'

const AccessReview = lazyPart(() => import('./AccessReview.tsx').then(part => ({ default: part.AccessReview })))

/*
 * The list of shares this person made on any device, once they sign in. Anonymous notes kept only in this browser
 * stay under `sruja:shares` and are not listed here.
 */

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

/** `watchingChanges` goes up when a watch changes elsewhere, and `onWatchingChanged` runs after one was ended here. */
export function MyLinks({ onOpen, watchingChanges = 0, onWatchingChanged }: { onOpen?: (one: MyShare) => void; watchingChanges?: number; onWatchingChanged?: () => void }) {
  const [who, setWho] = useState<SignedIn | null>(() => firebaseAuth().current())
  const [reviewing, setReviewing] = useState(false)
  const [rows, setRows] = useState<MyShare[]>([])
  // Why the links could not be read. An empty list alone would say that nobody can open anything.
  const [linksRefusal, setLinksRefusal] = useState<Refusal | null>(null)
  // The team links this person watches, with why the list said nothing, where it said nothing.
  const [watching, setWatching] = useState<Watching[]>([])
  const [watchSaid, setWatchSaid] = useState<string | null>(null)
  const [said, setSaid] = useState<string | null>(null)
  // Whether a try of the sign-in stands: while it does, the press is held, so two tries are not asked of the popup at once.
  const [trying, setTrying] = useState(false)
  // Why the last sign-out or repeated sign-in did not go through.
  const [accountTrouble, setAccountTrouble] = useState<string | null>(null)
  const { signingOut, signOut } = useSignOut(setAccountTrouble)

  const owner = ownerOf(who)
  useEffect(
    () =>
      firebaseAuth().whenChanged((next) => {
        setWho(next)
        if (ownerOf(next) !== owner) {
          setReviewing(false)
          setSaid(null)
          setAccountTrouble(null)
          // The lists belong to the sign-in that ended, here or in another tab.
          setRows([])
          setLinksRefusal(null)
          setWatching([])
          setWatchSaid(null)
        }
      }),
    [owner],
  )

  // Reads the links this person made and watches. The lists are cleared on sign-out, so a stale read is never shown.
  const readLinks = useCallback(async () => {
    const owner = ownerOf(firebaseAuth().current())
    // A sign-in that cannot be refreshed, as when offline, asks nothing of the service. It is not an empty list.
    const token = await firebaseAuth().idToken().catch(() => null)
    if (owner === null || owner !== ownerOf(firebaseAuth().current())) return null
    const unanswered = { ok: false, reason: 'no-answer' } as const
    return { owner, mine: token ? await listMyShares(token) : unanswered, watched: token ? await listWatching(token) : unanswered }
  }, [])
  const showLinks = useCallback((read: Awaited<ReturnType<typeof readLinks>>) => {
    if (!read || read.owner !== ownerOf(firebaseAuth().current())) return
    setRows(read.mine.ok ? read.mine.value : [])
    setLinksRefusal(read.mine.ok ? null : read.mine.reason)
    useOwnLinks.getState().keepOwnLinks(read.owner, read.mine.ok ? read.mine.value : null)
    setWatching(read.watched.ok ? read.watched.value : [])
    setWatchSaid(read.watched.ok ? null : read.watched.reason === 'word' ? 'Sign in again to see the links you watch.' : shareRefusalReason(read.watched.reason, 'open'))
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
    if (!token || owner !== ownerOf(firebaseAuth().current())) return
    const ended = one.mode === 'team' ? await endTeamShare(one.id, token) : await endOwnedShare(one.id, token)
    // Not said to another sign-in. The links are then read again for that one.
    if (owner === ownerOf(firebaseAuth().current())) setSaid(ended.ok ? 'Stopped.' : shareRefusalReason(ended.reason, 'stop'))
    if (ended.ok) showLinks(await readLinks())
  }

  // Ends the watching of one row, the owner's own link among them: the row is read back out of the list on the way,
  // and where the service said no, the reason stands where the Watching list is.
  const stopWatching = async (one: Watching) => {
    const token = await firebaseAuth().idToken()
    if (!token || owner !== ownerOf(firebaseAuth().current())) return
    const stopped = await unwatchTeam(one.id, token)
    if (owner === ownerOf(firebaseAuth().current())) setWatchSaid(stopped.ok ? null : shareRefusalReason(stopped.reason, 'stop'))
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
    setAccountTrouble(null)
    try {
      const isGithub = who?.provider === 'github'
      const after = isGithub ? await firebaseAuth().signInWithGithub() : await firebaseAuth().signInWithGoogle()
      // The sign-in is done. Links that cannot be read now must not be reported as a sign-in error.
      showLinks(await readLinks().catch(() => null))
      setSaid(after?.sessionFailed ? `We tried again, and the ${isGithub ? 'GitHub account' : 'Workspace'} still could not be confirmed. You can try once more.` : null)
    } catch (error) {
      if (!keepSignInRefusal(error)) setAccountTrouble(signInErrorMessage(error))
    } finally {
      setTrying(false)
    }
  }

  if (!who) {
    return (
      <div className="share__mine" data-testid="my-links-signed-out">
        <p className="dialog__text">Sign in to see the links you made on any device.</p>
        <SignInButtons />
      </div>
    )
  }

  return (
    <div className="share__mine" data-testid="my-links">
      <div className="share__account" ref={keepDialogFocus}>
        <span className="share__account-name">{who.provider === 'github' ? `Signed in with GitHub${who.email ? ` as ${who.email}` : ''}` : `Signed in as ${who.email ?? who.uid}`}</span>
        {who.hd && <span className="share__badge share__badge--team">Workspace {who.hd}</span>}
        <button type="button" className="text-button" aria-disabled={signingOut} onClick={() => void signOut()}>
          {signingOut ? 'Signing out…' : 'Sign out'}
        </button>
      </div>
      {accountTrouble !== null && <p className="share__note is-warning" role="alert" ref={scrollMessageIntoView}>{accountTrouble}</p>}
      {/* Where the claims still know the Workspace, team links work with it: no doubt is said. */}
      {who.sessionFailed && !who.hd && (
        <p className="share__note is-warning" role="status">
          {who.provider === 'unknown' ? 'We could not finish checking your account, so team links stay off. Check your connection, then reload the page.' : <>
            {who.provider === 'github' ? 'We signed you in, but could not confirm your GitHub account just now, so team links stay off.' : 'We signed you in, but could not confirm your Workspace just now, so team links stay off.'}{' '}
            <button type="button" className="text-button" disabled={trying} onClick={() => void tryAgain()}>
              {trying ? 'Trying…' : 'Try again'}
            </button>
          </>}
        </p>
      )}
      <p className="share__note">
        Team links are stored so signed-in teammates can open them — we can read those. Anyone-with-the-link carries
        only what the diagram itself carries.
      </p>
      {who.hd && <>
        <RestrictedList key={owner} />
        <button type="button" className="button" aria-expanded={reviewing} onClick={() => setReviewing(!reviewing)}>
          {reviewing ? 'Close access review' : 'Review teammate access'}
        </button>
        {reviewing && <Suspense fallback={<p role="status">Loading access review…</p>}>
          <AccessReview key={owner} owner={owner} settings={settings} />
        </Suspense>}
      </>}
      {linksRefusal === 'word' ? (
        <p className="share__note is-warning" role="status">
          Your sign-in is too old to show your links.{' '}
          <button type="button" className="text-button" disabled={trying} onClick={() => void tryAgain()}>
            {trying ? 'Signing in…' : 'Sign in again'}
          </button>
        </p>
      ) : linksRefusal !== null ? (
        <p className="share__note is-warning" role="status">Your links could not be loaded. Close this and open it again in a moment.</p>
      ) : rows.length === 0 ? (
        <p className="share__note">No links yet.</p>
      ) : (
        <LinkRows rows={rows} onOpen={onOpen} onSettings={settings} onStop={(one) => void stop(one)} />
      )}
      {/* The links this person watches. Opening one is the last thing the sheet does: the copy that opens remembers
         how far it had come, which is what takes the dot away. */}
      <h3 className="help__heading" id="library-watching" tabIndex={-1}>Watching</h3>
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
