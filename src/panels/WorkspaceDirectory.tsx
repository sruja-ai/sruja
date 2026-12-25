import { lazy, Suspense, useState } from 'react'
import type { ComponentProps, ReactNode } from 'react'
import type { LinkCopy } from '../io/maintenance.ts'
import { useDirectorySearch } from '../state/directorySearch.ts'
import { DirectoryFinder, TryAgain } from './DirectoryFinder.tsx'
import { DirectoryResult } from './DirectoryResult.tsx'
import { useWatchedLinks } from './useWatchedLinks.ts'
import { useWorkspaceAccount } from './useWorkspaceAccount.ts'

type ReadLinkCopiesProps = ComponentProps<typeof import('./NeedsAttention.tsx').ReadLinkCopies>
const ReadLinkCopies = lazy<(props: ReadLinkCopiesProps) => ReactNode>(() => import('./NeedsAttention.tsx').then((part) => ({ default: part.ReadLinkCopies }), () => ({ default: () => null })))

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
  // Null until the diagrams on this device have been read.
  const [copies, setCopies] = useState<ReadonlyMap<string, LinkCopy> | null>(null)
  const { watchedIds, isUnread, readAgain, toggleWatch, trouble } = useWatchedLinks(watchingChanges, onWatchingChanged)
  const hasUncopied = useDirectorySearch((state) => copies !== null && state.found?.systems.some(({ id }) => !copies.has(id)) === true)
  const canSayUnread = useDirectorySearch((state) => !state.isSearching && state.refusal === null)
  return (
    <DirectoryFinder
      intro="What your Workspace has published. Opening one makes a copy on this device, or goes to the copy you already have. Your own diagrams stay as they are."
      onRetry={isUnread ? readAgain : undefined}
      drawResult={(system, takesFocus) => (
        <DirectoryResult key={system.id} system={system} copy={copies?.get(system.id)} isWatched={watchedIds?.has(system.id) ?? null} takesFocus={takesFocus} onToggleWatch={() => toggleWatch(system.id)} />
      )}
    >
      {canSayUnread && isUnread && <TryAgain said="Could not read which systems you watch." onRetry={readAgain} />}
      {trouble !== null && (
        <p className="share__note is-warning" role="status">
          {trouble}
        </p>
      )}
      <Suspense fallback={null}>
        <ReadLinkCopies onRead={setCopies} />
      </Suspense>
      {hasUncopied && <p className="share__note">Whether a system needs attention is known only when you have a copy on this device.</p>}
    </DirectoryFinder>
  )
}
