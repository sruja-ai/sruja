/**
 * The box that narrows the tree to the rows that say its words: a diagram's name, the block it
 * expands, or a block drawn inside it. Esc empties the box, and a second Esc, on a box already
 * empty, hands the focus back.
 */
export function MapFilter({ text, onText }: { text: string; onText: (text: string) => void }) {
  return (
    <input
      id="map-filter"
      type="search"
      className="map-filter text-input"
      placeholder="Filter diagrams"
      aria-label="Filter diagrams"
      value={text}
      onChange={(event) => onText(event.target.value)}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        // The words go first; only a box already empty gives the key up.
        if (text.trim() !== '') { event.stopPropagation(); onText('') }
        else event.currentTarget.blur()
      }}
    />
  )
}
