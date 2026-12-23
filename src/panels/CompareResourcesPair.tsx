import { useId, useRef, useState } from 'react'
import { resourceLineText } from '../io/resources/resourceMatchLines.ts'
import type { ResourceEdits, ResourcePair } from './compareResourcesEdits.ts'
import { focusResourceResults, keepResourceFocus } from './compareResourcesFocus.ts'

export function CompareResourcesPair({ pair, matched, newer, edits }: {
  pair: ResourcePair; matched: boolean; newer: boolean; edits: ResourceEdits | null
}) {
  const detailsId = useId()
  const detailsButton = useRef<HTMLButtonElement>(null)
  const [expanded, setExpanded] = useState(false)
  const { resource, block, properties, nameChange } = pair
  return (
    <li className="compare__diff-row compare-resources__row" ref={keepResourceFocus}>
      <div>
        <strong>{resourceLineText(resource.name)}</strong> <small>({resourceLineText(resource.id)})</small>
        <div>→ {resourceLineText(block.name)} <small>({resourceLineText(block.id)})</small></div>
      </div>
      {nameChange && <div>Resource renamed from {resourceLineText(nameChange.from)}.</div>}
      {(edits || properties.length > 0 || expanded) && (
        <div className="compare__file-bar">
          {edits && !matched && <button type="button" className="button" ref={keepResourceFocus} onClick={(event) => {
            if (edits.confirm([pair])) focusResourceResults(event.currentTarget)
          }}>Confirm match</button>}
          {edits && matched && (
            <>
              <button type="button" className="button" ref={keepResourceFocus} onClick={(event) => {
                if (edits.forget(resource.id)) focusResourceResults(event.currentTarget)
              }}>Forget match</button>
              {newer && <button type="button" className="button" ref={keepResourceFocus} onClick={(event) => {
                if (edits.confirm([pair])) focusResourceResults(event.currentTarget)
              }}>Confirm newer observation</button>}
            </>
          )}
          {(properties.length > 0 || expanded) && <button type="button" className="button" ref={detailsButton}
            aria-expanded={expanded} aria-controls={expanded ? detailsId : undefined} onClick={() => setExpanded(!expanded)}>
            Properties ({properties.length})
          </button>}
        </div>
      )}
      {expanded && (
        <ul id={detailsId} className="compare-resources__properties">
          {properties.length === 0 && <li>No property differences.</li>}
          {properties.map((difference) => (
            <li key={difference.property} ref={keepResourceFocus}>
              <strong>{resourceLineText(difference.property)}</strong>
              {difference.status === 'notStated' ? <div>Attribute {resourceLineText(difference.attribute)} is not stated.</div> : (
                <>
                  <div>Diagram <code>{resourceLineText(JSON.stringify(difference.diagram) ?? 'Not set')}</code></div>
                  <div>Inventory <code>{resourceLineText(JSON.stringify(difference.inventory))}</code></div>
                  {matched && edits && <button type="button" className="button" ref={keepResourceFocus}
                    aria-label={`Use inventory value for ${resourceLineText(difference.property)}`} onClick={() => {
                      if (edits.takeProperty(pair, difference)) detailsButton.current?.focus()
                    }}>Use inventory value</button>}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}
