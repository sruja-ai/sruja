import { useCallback, useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { shareRefusalReason } from '../io/share.ts'
import type { Refusal } from '../io/share.ts'
import { plural } from '../model/summary.ts'
import type { DirectorySystem } from '../io/workspaceDirectory.ts'
import { useDirectorySearch } from '../state/directorySearch.ts'
import { keepDialogFocus } from './keepDialogFocus.ts'
import { SignInButtons } from './SignInButtons.tsx'
import { resultIdOf } from './openDirectorySystem.ts'
import './workspace-directory.css'

type DirectoryFinderProps = {
  intro: string
  /** Draws one result. `takesFocus` is set for the one the person last opened, when they come back to the results. */
  drawResult: (system: DirectorySystem, takesFocus: boolean) => ReactNode
  /** Also run when the person tries the search again. */
  onRetry?: () => void
  /** A message shown above the results. */
  children?: ReactNode
}

/** The search of the Workspace directory: its field, the teams to filter by, and the results a page at a time. Needs a signed-in Workspace account. */
export function DirectoryFinder({ intro, drawResult, onRetry, children }: DirectoryFinderProps) {
  const { query, found, foundFor, isSearching, refusal, search, refresh, searchNextPage, returnTo } = useDirectorySearch()
  const [words, setWords] = useState(query.words)
  // Read once, as the sheet opens: the row that takes the focus when the person comes back to the results.
  const [returnToId] = useState(() => useDirectorySearch.getState().returnToId)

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
    onRetry?.()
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
      <p className="share__note">{intro}</p>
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
      {children}

      {found !== null && found.systems.length > 0 && (
        <ul className="directory__results">
          {found.systems.map((system) => drawResult(system, system.id === returnToId))}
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
        <SignInButtons googleOnly then={onRetry} />
      </div>
    )
  }
  return <TryAgain said={troubleLine(refusal)} onRetry={onRetry} />
}

/** Says what went wrong, with a button that tries again and puts the focus in the search field. */
export function TryAgain({ said, onRetry }: { said: string; onRetry: () => void }) {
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
