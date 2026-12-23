import { useState } from 'react'
import { bindingProblemLine, mappingProblemLine, resourceLineText } from '../io/resources/resourceMatchLines.ts'
import type { ResourceComparisonReport } from '../io/resources/resourceComparison.ts'
import type { ResourceEdits } from './compareResourcesEdits.ts'
import { CompareResourcesAmbiguous, CompareResourcesPages } from './CompareResourcesChoices.tsx'
import { CompareResourcesPair } from './CompareResourcesPair.tsx'
import { focusResourceResults, keepResourceFocus } from './compareResourcesFocus.ts'

const RESULT_LABELS = {
  matched: 'Matched',
  proposed: 'Proposed',
  ambiguous: 'Ambiguous',
  notInDiagram: 'Not in diagram',
  absent: 'Absent from inventory',
  unknown: 'Unknown from partial inventory',
  notes: 'Comparison notes',
}
type Category = keyof typeof RESULT_LABELS
const CATEGORIES = Object.keys(RESULT_LABELS) as Category[]
const ROWS_PER_PAGE = 8

function forgetButton(edits: ResourceEdits | null, resourceId: string | undefined, isConflict = false) {
  if (!edits || resourceId === undefined) return null
  return <button type="button" className="button" ref={keepResourceFocus} onClick={(event) => {
    if (isConflict ? edits.forgetConflict(resourceId) : edits.forget(resourceId)) focusResourceResults(event.currentTarget)
  }}>{isConflict ? 'Forget conflicting matches' : 'Forget match'}</button>
}

export function CompareResourcesResults({ report, edits, newer }: {
  report: ResourceComparisonReport; edits: ResourceEdits | null; newer: ReadonlySet<string>
}) {
  const notes = report.mappingProblems.length + report.bindingProblems.length + report.unmappedTypes.length + (report.warnings?.length ?? 0)
  const count = (category: Category) => category === 'notes' ? notes
    : category === 'ambiguous' ? report.ambiguous.reduce((sum, { resources }) => sum + resources.length, 0)
    : report[category].length
  const [category, setCategory] = useState<Category>(() => (['proposed', 'ambiguous', ...CATEGORIES] as const)
    .find((key) => count(key) > 0) ?? 'matched')
  const [page, setPage] = useState(0)
  // Resources that share candidates stay grouped even when the group itself spans choice pages.
  const total = category === 'notes' ? notes : report[category].length
  const pages = Math.ceil(total / ROWS_PER_PAGE)
  const current = Math.max(0, Math.min(page, pages - 1))
  const start = current * ROWS_PER_PAGE

  return (
    <section className="compare-resources__results" aria-label="Inventory comparison results" ref={keepResourceFocus}>
      <label className="field" htmlFor="compare-resources-category">
        <span className="field__label">Results</span>
        <select id="compare-resources-category" className="text-input" value={category} onChange={(event) => {
          setCategory(event.target.value as Category)
          setPage(0)
        }}>
          {CATEGORIES.map((key) => <option key={key} value={key}>{RESULT_LABELS[key]} ({count(key)})</option>)}
        </select>
      </label>
      {category === 'proposed' && edits && report.proposed.length > 0 && (
        <div className="compare__file-bar">
          <button type="button" className="button button--primary" ref={keepResourceFocus} onClick={(event) => {
            if (edits.confirm(report.proposed)) focusResourceResults(event.currentTarget)
          }}>Confirm all proposed ({report.proposed.length})</button>
        </div>
      )}
      {total > 0 ? (
        <ul className="compare__diff-list" aria-label={RESULT_LABELS[category]}>
          {Array.from({ length: Math.min(ROWS_PER_PAGE, total - start) }, (_, index) =>
            <ResourceResultRow key={rowKey(report, category, start + index)} {...{ report, category, edits, newer }} at={start + index} />)}
        </ul>
      ) : <p className="dialog__text">No results in this group.</p>}
      <CompareResourcesPages page={current} pages={pages} label="Result pages" onPage={setPage} />
    </section>
  )
}

function rowKey(report: ResourceComparisonReport, category: Category, at: number): string {
  switch (category) {
    case 'matched': case 'proposed': return `${category}:${report[category][at]!.resource.id}`
    case 'ambiguous': return `${category}:${report.ambiguous[at]!.resources[0]!.id}`
    case 'absent': case 'unknown': {
      const { block, resourceId } = report[category][at]!
      return JSON.stringify([category, block.id, resourceId])
    }
    case 'notInDiagram': return `${category}:${report.notInDiagram[at]!.id}`
    case 'notes': {
      const binding = report.bindingProblems[at - report.mappingProblems.length]
      return binding ? `binding:${binding.resourceId}` : `${category}:${at}`
    }
  }
}

function ResourceResultRow({ report, category, at, edits, newer }: {
  report: ResourceComparisonReport; category: Category; at: number; edits: ResourceEdits | null; newer: ReadonlySet<string>
}) {
  if (category === 'matched' || category === 'proposed') {
    const pair = report[category][at]!
    return <CompareResourcesPair pair={pair} matched={category === 'matched'} newer={newer.has(pair.resource.id)} edits={edits} />
  }
  if (category === 'ambiguous') return <CompareResourcesAmbiguous group={report.ambiguous[at]!} edits={edits} />
  if (category === 'notes') return <ResourceNote report={report} at={at} edits={edits} />
  const unobserved = category === 'notInDiagram' ? undefined : report[category][at]
  const { name, id } = unobserved?.block ?? report.notInDiagram[at]!
  return (
    <li className="compare__diff-row compare-resources__row" ref={keepResourceFocus}>
      <span><strong>{resourceLineText(name)}</strong> <small>({resourceLineText(id)})</small></span>
      {unobserved?.resourceId && <span>Confirmed resource {resourceLineText(unobserved.resourceId)}</span>}
      {forgetButton(edits, unobserved?.resourceId)}
    </li>
  )
}

function ResourceNote({ report, at, edits }: { report: ResourceComparisonReport; at: number; edits: ResourceEdits | null }) {
  const { mappingProblems, bindingProblems, unmappedTypes, warnings } = report
  const binding = bindingProblems[at - mappingProblems.length]
  const unmapped = unmappedTypes[at - mappingProblems.length - bindingProblems.length]
  const warning = warnings?.[at - mappingProblems.length - bindingProblems.length - unmappedTypes.length]
  const line = mappingProblems[at] ? mappingProblemLine(mappingProblems[at])
    : binding ? bindingProblemLine(binding)
    : unmapped ? `Unmapped resource type “${unmapped.type}” (${unmapped.count}).`
    : warning ?? ''
  return (
    <li className="compare__diff-row compare-resources__row" ref={keepResourceFocus}>
      <span>{resourceLineText(line)}</span>
      {binding && forgetButton(edits, binding.resourceId, binding.kind === 'conflictingBindings')}
    </li>
  )
}
