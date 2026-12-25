import { useDirectorySearch } from '../state/directorySearch.ts'
import { DirectoryFinder, TryAgain } from './DirectoryFinder.tsx'
import { DirectoryResult } from './DirectoryResult.tsx'
import { useWatchedLinks } from './useWatchedLinks.ts'
import { useWorkspaceAccount } from './useWorkspaceAccount.ts'

/**
 * The systems a person's Workspace has listed, in the Library. Each is the latest published version of a team link, kept
 * apart from the diagrams on this device. `watchingChanges` goes up when a watch changes elsewhere in the Library.
 */
export function WorkspaceDirectory({ watchingChanges, onWatchingChanged }: { watchingChanges: number; onWatchingChanged: () => void }) {
  const account = useWorkspaceAccount()
  if (account.state === 'signed-out') return <p className="share__note">Sign in under My links to find the systems your team has listed.</p>
  if (account.state === 'no-workspace') return <p className="share__note">{account.note}</p>
  if (account.state === 'clearing') return null
  // Another account starts anew, so it never sees which systems the last one watches.
  return <WatchedDirectory key={account.owner} watchingChanges={watchingChanges} onWatchingChanged={onWatchingChanged} />
}

function WatchedDirectory({ watchingChanges, onWatchingChanged }: { watchingChanges: number; onWatchingChanged: () => void }) {
  const { watchedIds, isUnread, readAgain, toggleWatch, trouble } = useWatchedLinks(watchingChanges, onWatchingChanged)
  const canSayUnread = useDirectorySearch((state) => !state.isSearching && state.refusal === null)
  return (
    <DirectoryFinder
      intro="What your Workspace has published. Opening one makes a copy on this device. Your own diagrams stay as they are."
      onRetry={isUnread ? readAgain : undefined}
      drawResult={(system, takesFocus) => (
        <DirectoryResult key={system.id} system={system} isWatched={watchedIds?.has(system.id) ?? null} takesFocus={takesFocus} onToggleWatch={() => toggleWatch(system.id)} />
      )}
    >
      {canSayUnread && isUnread && <TryAgain said="Could not read which systems you watch." onRetry={readAgain} />}
      {trouble !== null && (
        <p className="share__note is-warning" role="status">
          {trouble}
        </p>
      )}
    </DirectoryFinder>
  )
}
