import { useRef, useState } from 'react'
import { choicesOf } from '../state/fileChoices.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'

export function FileLinks() {
  const setPage = useUi(state => state.setMorePage)
  const open = useDiagrams(state => state.id)
  const [preview, setPreview] = useState(() => ({ id: open, choices: choicesOf(open) }))
  const back = useRef<HTMLButtonElement>(null)
  const [selected, setSelected] = useState(new Set<string>())
  const [changed, setChanged] = useState(false)
  const save = () => {
    if (open !== preview.id || JSON.stringify(choicesOf(open)) !== JSON.stringify(preview.choices)) {
      setChanged(true)
      return
    }
    useDiagrams.getState().downloadShared(false, selected)
    setPage(null)
  }
  // Links that are gone or changed lose their tick, so nothing is included that was not seen in this list.
  const refresh = () => {
    const choices = choicesOf(open)
    setPreview({ id: open, choices })
    setSelected(new Set(choices?.map(({ key }) => key).filter((key) => selected.has(key))))
    setChanged(false)
    // The Refresh button goes away with the warning.
    back.current?.focus()
  }
  return (
    <>
      <button ref={back} type="button" className="more__back" onClick={() => setPage('main')}>Back to more</button>
      <p className="popover__text">Choose outside addresses and labels for one JSON download. Online sharing still omits them. Check names, owners, comments and notes for private text.</p>
      {!preview.choices || changed || open !== preview.id ? (
        <>
          <p role="alert">The diagram changed, so this list may be out of date. Refresh it and check your choices.</p>
          <button type="button" className="button" onClick={refresh}>Refresh</button>
        </>
      ) : !preview.choices.length ? (
        <p className="popover__text">No outside records to choose. Evidence URLs stay private.</p>
      ) : (
        <>
          {preview.choices.map(({ key, url, label, diagram, place }) => (
            <label key={key} className="file-links__row">
              <input type="checkbox" name="include-record" checked={selected.has(key)} onChange={event => {
                const next = new Set(selected)
                if (event.target.checked) next.add(key)
                else next.delete(key)
                setSelected(next)
              }} />
              <span>
                {diagram} · {place}
                {label && <strong>{label}</strong>}
                <bdi>{url}</bdi>
              </span>
            </label>
          ))}
          <button type="button" className="button" onClick={save}>Download copy ({selected.size} selected)</button>
        </>
      )}
    </>
  )
}
