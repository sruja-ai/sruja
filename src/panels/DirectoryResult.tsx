import { Bell, BellRing, Check, Copy } from 'lucide-react'
import { useState } from 'react'
import type { DirectoryBlock } from '../io/directoryEntry.ts'
import type { LinkCopy } from '../io/maintenance.ts'
import { linkTo } from '../io/share.ts'
import { copyText } from '../io/systemClipboard.ts'
import type { DirectorySystem } from '../io/workspaceDirectory.ts'
import { useUi } from '../state/ui.ts'
import { keepDialogFocus } from './keepDialogFocus.ts'
import { openDirectorySystem, resultIdOf } from './openDirectorySystem.ts'

type DirectoryResultProps = {
  system: DirectorySystem
  /** The copy on this device. Left out when there is none, or before it is known. */
  copy?: LinkCopy
  /** Null until it is known. */
  isWatched: boolean | null
  /** Whether it takes the focus as the Library opens. */
  takesFocus: boolean
  onToggleWatch: () => void
}

/** One system of the directory: what it is, the blocks that matched, and buttons to open it, watch it and copy its link. */
export function DirectoryResult({ system, copy, isWatched, takesFocus, onToggleWatch }: DirectoryResultProps) {
  const { id, title, purpose, team, version, publishedAt, matches, matchCount } = system
  const [copied, setCopied] = useState<'idle' | 'copied' | 'refused'>('idle')
  const name = title || 'Untitled system'
  const day = dayOf(publishedAt)

  const copyLink = async () => setCopied((await copyText(linkTo(window.location.href, { id, key: null }))) ? 'copied' : 'refused')

  return (
    <li className="directory__result" ref={keepDialogFocus}>
      <button type="button" id={resultIdOf(id)} className="directory__title text-button" data-first={takesFocus || undefined} onClick={() => void openDirectorySystem(system)}>
        {name}
      </button>
      <span className="directory__facts">
        {team || 'Team unknown'} · Version {version}
        {day !== '' && ` · Published ${day}`}
      </span>
      {purpose !== '' && <p className="directory__purpose">{purpose}</p>}
      {copy !== undefined && copy.reasons.length > 0 && (
        <p className="directory__purpose">
          {copy.version < version ? `Your copy is version ${copy.version}. It needs attention: ` : 'Your copy needs attention: '}
          {copy.reasons.join(', ')}.{' '}
          <button type="button" className="text-button" aria-label={`See why ${name} needs attention`} onClick={() => useUi.getState().setNeedsAttention(true, { systemId: copy.systemId, returnTo: resultIdOf(id) })}>
            See why
          </button>
        </p>
      )}
      {matches.length > 0 && (
        <ul className="directory__matches" aria-label={`Matching blocks in ${name}`}>
          {matches.map((block) => (
            <li key={`${block.diagram ?? ''}:${block.block}`}>
              <button type="button" className="text-button" onClick={() => void openDirectorySystem(system, block)}>
                {placeOf(block)}
              </button>
            </li>
          ))}
          {matchCount > matches.length && <li className="directory__facts">and {matchCount - matches.length} more</li>}
        </ul>
      )}
      <span className="directory__actions">
        {isWatched !== null && (
          <button type="button" className={isWatched ? 'button is-on' : 'button'} aria-pressed={isWatched} aria-label={`Watch ${name}`} onClick={onToggleWatch}>
            {isWatched ? <BellRing size={14} aria-hidden="true" /> : <Bell size={14} aria-hidden="true" />}
            {isWatched ? 'Watching' : 'Watch'}
          </button>
        )}
        <button type="button" className="button" aria-label={`Copy link to ${name}`} onClick={() => void copyLink()}>
          {copied === 'copied' ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          {copied === 'copied' ? 'Copied' : 'Copy link'}
        </button>
        {copied !== 'idle' && (
          <span className={copied === 'refused' ? 'share__note is-warning' : 'visually-hidden'} role="status">
            {copied === 'copied' ? 'The link is on the clipboard.' : 'The browser would not let the link be copied.'}
          </span>
        )}
      </span>
    </li>
  )
}

const placeOf = ({ name, diagramName }: DirectoryBlock): string => (diagramName ? `${name} in ${diagramName}` : name)

function dayOf(at: string): string {
  const day = Date.parse(at)
  return Number.isNaN(day) ? '' : new Date(day).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}
