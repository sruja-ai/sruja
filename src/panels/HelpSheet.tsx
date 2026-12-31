import { ExternalLink } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { ComponentType } from 'react'
import { OpensIcon } from '../canvas/icons.tsx'
import { LINE_MEANING } from '../model/legend.ts'
import type { HelpGuidesProps } from './HelpGuides.tsx'
import { SHORTCUTS, filterShortcuts } from './shortcuts.ts'
import type { Shortcut } from './shortcuts.ts'

const resources = [
  { name: 'Documentation', href: 'https://github.com/sruja-ai/sruja#getting-started' },
  { name: 'Source on GitHub', href: 'https://github.com/sruja-ai/sruja' },
]

/** Every shortcut and guide, with a box at the top to find one. */
export function HelpSheet() {
  const [query, setQuery] = useState('')
  const groups = useMemo(() => filterShortcuts(SHORTCUTS, query), [query])
  const [Guides, setGuides] = useState<ComponentType<HelpGuidesProps> | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  // The guides are fetched when the sheet opens. Where they cannot be, the shortcuts are still here.
  useEffect(() => {
    let isOpen = true
    import('./HelpGuides.tsx')
      .then((part) => { if (isOpen) setGuides(() => part.HelpGuides) }, () => {})
      .finally(() => { if (isOpen) setIsLoading(false) })
    return () => { isOpen = false }
  }, [])

  // A guide may still match while they are on their way, so nothing is said to be missing yet.
  const links = resources.filter(item => item.name.toLowerCase().includes(query.trim().toLowerCase()))
  const nothing = groups.length > 0 || links.length > 0 || isLoading ? null : (
    <p className="popover__text" role="status">
      Nothing matches "{query.trim()}".
    </p>
  )

  return (
    <>
      <input
        id="shortcut-search"
        className="text-input help__search"
        type="search"
        autoFocus
        placeholder="Find a shortcut or a guide"
        aria-label="Find a shortcut or a guide"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />

      {links.length > 0 && (
        <div className="help__resources">
          {links.map(({ name, href }) => (
            <a key={href} className="link-button" href={href} target="_blank" rel="noopener noreferrer">
              {name} <ExternalLink size={12} aria-hidden="true" /><span className="visually-hidden">(opens in a new tab)</span>
            </a>
          ))}
        </div>
      )}

      {groups.map((group) => (
        <section key={group.title} aria-label={group.title}>
          <h3 className="help__heading">{group.title}</h3>
          <ul className="help__shortcuts">
            {group.items.map((shortcut) => (
              <li key={shortcut.action} className="help__row">
                <span className="help__action">{shortcut.action}</span>
                <Keys shortcut={shortcut} />
              </li>
            ))}
          </ul>
        </section>
      ))}

      {Guides ? <Guides query={query} nothing={nothing} /> : nothing}

      <h3 className="help__heading">Lines and marks</h3>
      <ul className="help__legend">
        <li>
          <span className="legend-line legend-line--sync" /> {LINE_MEANING.waits}
        </li>
        <li>
          <span className="legend-line legend-line--async" /> {LINE_MEANING.sends}
        </li>
        <li>
          <span className="legend-mark">
            <span className="opens-marker legend-mark__badge">
              <OpensIcon />
            </span>
          </span>
          Opens another diagram. Click it to go there; the header shows the way back.
        </li>
      </ul>

      <p className="popover__foot">Your diagram is kept in this browser as you work, and nothing leaves it. Download the file to keep a copy, put it in git, or share it.</p>
    </>
  )
}

/** The keys of a shortcut, as chips. Where several work, they are joined with "or". */
function Keys({ shortcut }: { shortcut: Shortcut }) {
  return (
    <span className="help__keys">
      {shortcut.chords.map((chord, index) => (
        <span key={chord.join('+')}>
          {index > 0 && <span className="help__or">or</span>}
          {chord.map((key, position) => (
            <span key={key}>
              {position > 0 && ' '}
              <kbd>{key}</kbd>
            </span>
          ))}
        </span>
      ))}
    </span>
  )
}
