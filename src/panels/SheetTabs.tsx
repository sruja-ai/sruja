import { movedIndex, TAB_ARROWS } from './movedIndex.ts'

/**
 * The row of tabs a sheet chooses between the things it can be filled from: one stop for Tab, moved by the
 * arrow keys, Home and End. A key that chooses a tab moves the focus with it, so the next key goes on from there.
 * Each tab is `id`-tab-`source`, and each says it fills the panel `id`-tab-panel.
 */
export function SheetTabs<Source extends string>({ id, label, tabs, chosen, onChoose }: {
  /** The sheet's own name, which begins the id of each tab. */
  id: string
  /** What the tabs choose between, said for someone who hears the row rather than sees it. */
  label: string
  tabs: readonly { source: Source; label: string }[]
  chosen: Source
  onChoose: (source: Source) => void
}) {
  return (
    <div className="describe__tabs" role="tablist" aria-label={label}>
      {tabs.map((tab, index) => (
        <button
          key={tab.source}
          type="button"
          role="tab"
          id={`${id}-tab-${tab.source}`}
          aria-selected={chosen === tab.source}
          aria-controls={`${id}-tab-panel`}
          tabIndex={chosen === tab.source ? 0 : -1}
          className={`describe__tab${chosen === tab.source ? ' is-chosen' : ''}`}
          onClick={() => onChoose(tab.source)}
          onKeyDown={(event) => {
            const next = movedIndex(event.key, index, tabs.length, TAB_ARROWS)
            if (next === undefined) return
            event.preventDefault()
            const target = tabs[next]!.source
            onChoose(target)
            document.getElementById(`${id}-tab-${target}`)?.focus()
          }}
        >
          {tab.label}
        </button>
      ))}
    </div>
  )
}
