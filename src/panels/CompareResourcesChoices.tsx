import { useId, useState } from 'react'
import type { ResourceComparisonReport } from '../io/resources/resourceComparison.ts'
import { resourceLineText } from '../io/resources/resourceMatchLines.ts'
import type { ResourceEdits } from './compareResourcesEdits.ts'
import { focusResourceResults, keepResourceFocus } from './compareResourcesFocus.ts'

export function CompareResourcesPages({ page, pages, label, onPage }: {
  page: number; pages: number; label: string; onPage: (page: number) => void
}) {
  if (pages <= 1) return null
  return (
    <nav className="compare-resources__pages" aria-label={label} ref={keepResourceFocus}>
      <button type="button" className="button" aria-disabled={page === 0} onClick={() => page > 0 && onPage(page - 1)}>Previous</button>
      <span role="status">Page {page + 1} of {pages}</span>
      <button type="button" className="button" aria-disabled={page + 1 === pages} onClick={() => page + 1 < pages && onPage(page + 1)}>Next</button>
    </nav>
  )
}

type Named = { id: string; name: string }
const CHOICES_PER_PAGE = 20

function ResourceChoice({ label, choices, selected, onSelect }: {
  label: string; choices: readonly Named[]; selected: string; onSelect: (id: string) => void
}) {
  const id = useId()
  const [page, setPage] = useState(0)
  const pages = Math.ceil(choices.length / CHOICES_PER_PAGE)
  const current = Math.min(page, pages - 1)
  const visible = choices.slice(current * CHOICES_PER_PAGE, (current + 1) * CHOICES_PER_PAGE)
  return (
    <div className="compare-resources__choice">
      <label className="field" htmlFor={id}>
        <span className="field__label">{label}</span>
        <select className="text-input" id={id} value={selected} onChange={(event) => onSelect(event.target.value)}>
          <option value="">Choose…</option>
          {visible.map(({ id, name }) => <option key={id} value={id}>{resourceLineText(`${name} (${id})`)}</option>)}
        </select>
      </label>
      <CompareResourcesPages page={current} pages={pages} label={`${label} pages`} onPage={(next) => {
        onSelect('')
        setPage(next)
      }} />
    </div>
  )
}

export function CompareResourcesAmbiguous({ group, edits }: {
  group: ResourceComparisonReport['ambiguous'][number]; edits: ResourceEdits | null
}) {
  const [resourceId, setResourceId] = useState('')
  const [blockId, setBlockId] = useState('')
  const { resources, candidates } = group
  const resource = resources.length === 1 ? resources[0] : resources.find(({ id }) => id === resourceId)
  const block = candidates.find(({ id }) => id === blockId)
  return (
    <li className="compare__diff-row compare-resources__row" ref={keepResourceFocus}>
      {resources.length === 1 ? <span><strong>{resourceLineText(resources[0]!.name)}</strong> <small>({resourceLineText(resources[0]!.id)})</small></span>
        : <ResourceChoice label="Resource" choices={resources} selected={resource?.id ?? ''} onSelect={(id) => {
          setResourceId(id)
          setBlockId('')
        }} />}
      <ResourceChoice label="Candidate block" choices={candidates} selected={block?.id ?? ''} onSelect={setBlockId} />
      {edits && (
        <div className="compare__file-bar">
          <button type="button" className="button" ref={keepResourceFocus} disabled={!resource || !block} onClick={(event) => {
            if (!resource || !block) return
            if (edits.confirm([{ resource, block }])) {
              setResourceId('')
              setBlockId('')
              focusResourceResults(event.currentTarget)
            }
          }}>Confirm chosen match</button>
        </div>
      )}
    </li>
  )
}
