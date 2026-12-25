import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import type { ComponentProps, FormEvent, ReactNode } from 'react'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import type { SignedIn } from '../io/firebaseAuth.ts'
import { shareRefusalReason } from '../io/share.ts'
import type { Refusal } from '../io/share.ts'
import type { LinkCopy } from '../io/maintenance.ts'
import { plural } from '../model/summary.ts'
import { ownerOf, useDirectorySearch } from '../state/directorySearch.ts'
import { DirectoryResult } from './DirectoryResult.tsx'
import { keepDialogFocus } from './keepDialogFocus.ts'
import { SignInWithGoogle } from './MyLinks.tsx'
import { resultIdOf } from './openDirectorySystem.ts'
import { useWatchedLinks } from './useWatchedLinks.ts'
import './workspace-directory.css'

type ReadLinkCopiesProps = ComponentProps<typeof import('./NeedsAttention.tsx').ReadLinkCopies>
const ReadLinkCopies = lazy<(props: ReadLinkCopiesProps) => ReactNode>(() => import('./NeedsAttention.tsx').then((part) => ({ default: part.ReadLinkCopies }), () => ({ default: () => null })))

/**
 * The systems a person's Workspace has listed, in the Library. Each is the latest published version of a team link, kept
 * apart from the diagrams on this device. `watchingChanges` goes up when a watch changes elsewhere in the Library.
 */
export function WorkspaceDirectory({ watchingChanges, onWatchingChanged }: { watchingChanges: number; onWatchingChanged: () => void }) {
  const [who, setWho] = useState<SignedIn | null>(() => firebaseAuth().current())
  const keepFor = useDirectorySearch((state) => state.keepFor)
  const owner = useDirectorySearch((state) => state.owner)

  useEffect(() => firebaseAuth().whenChanged(setWho), [])
  useEffect(() => keepFor(who), [keepFor, who])

  if (who === null) return <p className="share__note">Sign in under My links to find the systems your team has listed.</p>
  if (who.hd === null) {
    return (
      <p className="share__note">
        {who.sessionFailed ? 'We could not confirm your Workspace just now, so its directory stays closed. Try again under My links.' : 'The directory is for Google Workspace accounts. You are signed in with a personal account.'}
      </p>
    )
  }
  // The account can have changed while the Library was closed. Nothing of the last search is shown before it is cleared.
  if (owner !== ownerOf(who)) return null
  // Another account starts anew, so it never sees which systems the last one watches.
  return <DirectorySearch key={owner} watchingChanges={watchingChanges} onWatchingChanged={onWatchingChanged} />
}

function DirectorySearch({ watchingChanges, onWatchingChanged }: { watchingChanges: number; onWatchingChanged: () => void }) {
  const { query, found, foundFor, isSearching, refusal, search, refresh, searchNextPage, returnTo } = useDirectorySearch()
  const [words, setWords] = useState(query.words)
  // Null until the diagrams on this device have been read.
  const [copies, setCopies] = useState<ReadonlyMap<string, LinkCopy> | null>(null)
  // Read once, as the sheet opens: the row that takes the focus when the person comes back to the results.
  const [returnToId] = useState(() => useDirectorySearch.getState().returnToId)
  const { watchedIds, isUnread, readAgain, toggleWatch, trouble } = useWatchedLinks(watchingChanges, onWatchingChanged)

  useEffect(() => {
    returnTo(null)
    // The results on show are read again as well: a link can be stopped or published while the Library is closed.
    void refresh()
  }, [refresh, returnTo])

  const submit = (event: FormEvent) => {
    event.preventDefault()
    void search({ ...query, words: words.trim() })
  }

  const retry = () => {
    void refresh()
    if (isUnread) readAgain()
  }

  const showMore = useCallback(async () => {
    const shown = useDirectorySearch.getState().found?.systems.length ?? 0
    await searchNextPage()
    // The button can go away with the last page, so the focus moves to the first system it added.
    const next = useDirectorySearch.getState().found?.systems.at(shown)
    if (next) requestAnimationFrame(() => document.getElementById(resultIdOf(next.id))?.focus())
  }, [searchNextPage])

  const isFiltered = query.words !== '' || query.team !== ''
  return (
    <div className="directory" ref={keepDialogFocus}>
      <p className="share__note">What your Workspace has published. Opening one makes a copy on this device. Your own diagrams stay as they are.</p>
      <form className="directory__search" role="search" aria-label="Workspace directory" onSubmit={submit}>
        <input
          id="directory-words"
          type="search"
          className="text-input"
          maxLength={100}
          placeholder="System, team or block"
          aria-label="Find a system, team or block"
          value={words}
          onChange={(event) => setWords(event.target.value)}
        />
        {found !== null && (found.teams.length > 0 || query.team !== '') && (
          <select id="directory-team" className="text-input" aria-label="Team" value={query.team} onChange={(event) => void search({ words: words.trim(), team: event.target.value })}>
            <option value="">Every team</option>
            {/* A team whose last system was taken out stays on the list while it is chosen. */}
            {[...new Set([...found.teams, ...(query.team === '' ? [] : [query.team])])].map((team) => (
              <option key={team}>{team}</option>
            ))}
          </select>
        )}
        <button type="submit" className="button">
          Search
        </button>
      </form>

      <p className="share__note" role="status">
        {isSearching ? 'Searching…' : refusal === null && found !== null && countLine(found.total, isFiltered)}
      </p>
      {!isSearching && refusal !== null && <SearchTrouble refusal={refusal} onRetry={retry} />}
      {!isSearching && refusal === null && isUnread && <TryAgain said="Could not read which systems you watch." onRetry={readAgain} />}
      {trouble !== null && (
        <p className="share__note is-warning" role="status">
          {trouble}
        </p>
      )}

      <Suspense fallback={null}>
        <ReadLinkCopies onRead={setCopies} />
      </Suspense>
      {copies !== null && found?.systems.some(({ id }) => !copies.has(id)) && (
        <p className="share__note">Whether a system needs attention is known only when you have a copy on this device.</p>
      )}

      {found !== null && found.systems.length > 0 && (
        <ul className="directory__results">
          {found.systems.map((system) => (
            <DirectoryResult key={system.id} system={system} copy={copies?.get(system.id)} isWatched={watchedIds?.has(system.id) ?? null} takesFocus={system.id === returnToId} onToggleWatch={() => toggleWatch(system.id)} />
          ))}
        </ul>
      )}
      {found?.cursor !== undefined && (
        <button type="button" className="button directory__more" aria-disabled={foundFor !== query} onClick={() => void showMore()}>
          Show more
        </button>
      )}
    </div>
  )
}

function countLine(total: number, isFiltered: boolean): string {
  if (total > 0) return `${plural(total, 'system')}${isFiltered ? ' found' : ''}`
  if (isFiltered) return 'Nothing matches. Try a shorter word or another team.'
  return 'Nothing is listed yet. The owner of a team link can list it from Share or Link settings.'
}

function SearchTrouble({ refusal, onRetry }: { refusal: Refusal; onRetry: () => void }) {
  if (refusal === 'word') {
    return (
      <div className="directory__trouble" ref={keepDialogFocus}>
        <p className="share__note is-warning" role="status">
          Your sign-in is too old to search. Sign in again.
        </p>
        <SignInWithGoogle then={onRetry} />
      </div>
    )
  }
  return <TryAgain said={troubleLine(refusal)} onRetry={onRetry} />
}

function TryAgain({ said, onRetry }: { said: string; onRetry: () => void }) {
  return (
    <p className="share__note is-warning" role="status" ref={keepDialogFocus}>
      {said}{' '}
      <button
        type="button"
        className="text-button"
        onClick={(event) => {
          // This button goes away as the next try starts. The field stays, close to where the results come.
          event.currentTarget.closest('.directory')?.querySelector('input')?.focus()
          onRetry()
        }}
      >
        Try again
      </button>
    </p>
  )
}

function troubleLine(refusal: Refusal): string {
  if (refusal === 'no-answer') return 'The share service did not answer.'
  if (refusal === 'often') return 'That is a lot of searches in a minute. Wait a moment.'
  if (refusal === 'team') return 'Your Workspace could not be confirmed.'
  return shareRefusalReason(refusal, 'open')
}
