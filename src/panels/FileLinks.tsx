import { useState } from 'react'
import { fileLinks } from '../model/fileLinks.ts'
import { publishBundleOf, useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'

function choicesOf(open: string) {
  try {
    return publishBundleOf(open, useDiagram.getState().model).flatMap(({ id, name, model }) =>
      fileLinks(id, model).map(choice => ({ ...choice, diagram: name })))
  } catch {
    return null
  }
}

export function FileLinks() {
  const setPage = useUi(state => state.setMorePage)
  const open = useDiagrams(state => state.id)
  const [preview] = useState(() => ({ id: open, choices: choicesOf(open) }))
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
  return (
    <>
      <button type="button" className="more__back" onClick={() => setPage('main')}>Back to more</button>
      <p className="popover__text">Choose outside addresses and labels for one JSON download. Online sharing still omits them. Check comments and notes for private text.</p>
      {!preview.choices || changed || open !== preview.id ? (
        <p role="alert">Cannot verify these links. Reopen the list to try again.</p>
      ) : !preview.choices.length ? (
        <p className="popover__text">No outside records to choose. Evidence URLs stay private.</p>
      ) : (
        <>
          {preview.choices.map(({ key, url, label, diagram, target, place }) => (
            <label key={key} className="file-links__row">
              <input type="checkbox" name="include-record" checked={selected.has(key)} onChange={event => {
                const next = new Set(selected)
                if (event.target.checked) next.add(key)
                else next.delete(key)
                setSelected(next)
              }} />
              <span>
                {diagram} · {place} {target.kind !== 'diagram' && '(' + target.id + ')'}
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
