import { useMemo, useState } from 'react'
import { OpensIcon } from '../canvas/icons.tsx'
import { LINE_MEANING } from '../model/legend.ts'
import { SHORTCUTS, filterShortcuts } from './shortcuts.ts'
import type { Shortcut } from './shortcuts.ts'

/** Every shortcut, with a box at the top to find one. */
export function HelpSheet() {
  const [query, setQuery] = useState('')
  const groups = useMemo(() => filterShortcuts(SHORTCUTS, query), [query])

  return (
    <>
      <h2 className="popover__title">Keyboard shortcuts</h2>
      <input
        id="shortcut-search"
        className="text-input help__search"
        type="search"
        autoFocus
        placeholder="Find an action, like copy or zoom"
        aria-label="Find a shortcut"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />

      {groups.length === 0 && (
        <p className="popover__text" role="status">
          Nothing matches "{query.trim()}".
        </p>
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
