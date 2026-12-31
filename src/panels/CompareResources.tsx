import { useMemo, useRef, useState } from 'react'
import type { ResourceComparisonReport } from '../io/resources/resourceComparison.ts'
import type { ResourceFileResult } from '../io/resources/resourceFile.ts'
import { parseResourceMapping } from '../io/resources/resourceMapping.ts'
import { resourceLineText } from '../io/resources/resourceMatchLines.ts'
import { parseIsoDate } from '../model/isoDate.ts'
import type { Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { useResourceMatchConflicts } from '../state/resourceMatchConflicts.ts'
import { useEditingLocked, useViewOnlyChrome } from '../state/editingLock.ts'
import { keepDialogFocus } from './keepDialogFocus.ts'
import { compareBrowserResources, parseBrowserInventory, useResourceFile } from './compareResourcesFiles.ts'
import { resourceEdits } from './compareResourcesEdits.ts'
import { CompareResourcesPages } from './CompareResourcesChoices.tsx'
import { CompareResourcesResults } from './CompareResourcesResults.tsx'
import './compare-resources.css'

export function CompareResources({ mine, packs, diagramId }: {
  mine: Model; packs: readonly PackManifest[]; diagramId: string | null
}) {
  const locked = useEditingLocked()
  const viewOnly = useViewOnlyChrome()
  const fileConflicts = useResourceMatchConflicts((state) => diagramId === null ? undefined : state.byDiagram[diagramId])
  const mapping = useResourceFile(parseResourceMapping)
  const inventory = useResourceFile(parseBrowserInventory)
  const [message, setMessage] = useState('')
  const mappingData = mapping.file?.result
  const inventoryData = inventory.file?.result
  const current = useMemo(() => mappingData?.ok && inventoryData?.ok
    ? compareBrowserResources(mine, packs, mappingData.value, inventoryData.value, fileConflicts)
    : null, [mappingData, inventoryData, mine, packs, fileConflicts])
  const report = current?.report
  const edits = report && !locked
    ? resourceEdits(diagramId, mine, packs, report, () => mapping.isCurrent() && inventory.isCurrent(), setMessage)
    : null
  const loadKey = `${mapping.file?.request ?? 0}:${inventory.file?.request ?? 0}`
  const newer = useMemo(() => {
    if (!inventoryData?.ok) return new Set<string>()
    const { source, environment, observedAt } = inventoryData.value
    const observed = parseIsoDate(observedAt)!
    return new Set(mine.resourceMatches?.flatMap((match) =>
      match.source === source && match.environment === environment && (parseIsoDate(match.observedAt) ?? Infinity) < observed
        ? [match.resourceId] : []))
  }, [inventoryData, mine.resourceMatches])

  const errors = [
    ...(!mappingData?.ok && mappingData ? mappingData.errors.map((error) => `Mapping file: ${error}`) : []),
    ...(!inventoryData?.ok && inventoryData ? inventoryData.errors.map((error) => `Inventory file: ${error}`) : []),
    ...(current?.errors ?? []),
  ]
  const reading = (mapping.file && !mappingData) || (inventory.file && !inventoryData)

  return (
    <div className="compare-resources" ref={keepDialogFocus}>
      <p className="dialog__text">Compare a resource inventory with this diagram. Both files stay in this browser.</p>
      <div className="compare-resources__files">
        <ResourceFile label="Mapping" id="compare-resources-mapping" file={mapping.file} onChoose={(file) => {
          setMessage('')
          void mapping.choose(file)
        }} />
        <ResourceFile label="Inventory" id="compare-resources-inventory" file={inventory.file} onChoose={(file) => {
          setMessage('')
          void inventory.choose(file)
        }} />
      </div>
      <span className={message ? 'form__notice' : 'visually-hidden'} role="status">
        {reading ? 'Reading files…' : message || (report ? 'Comparison ready.' : '')}
      </span>
      {errors.length > 0 && <ResourceErrors key={loadKey} errors={errors} />}
      {report && (
        <>
          <ResourceObservation report={report} />
          {viewOnly && <p className="form__notice" role="status">This diagram is view-only. You can review the comparison here.</p>}
          <CompareResourcesResults key={loadKey} report={report} edits={edits} newer={newer} />
        </>
      )}
    </div>
  )
}

function ResourceFile({ label, id, file, onChoose }: {
  label: string; id: string; file: { name: string; result?: ResourceFileResult<unknown> } | null; onChoose: (file: File) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className="compare-resources__file">
      <input type="file" id={id} hidden ref={input}
        accept=".json,application/json" onChange={(event) => {
          const file = event.target.files?.[0]
          if (file) onChoose(file)
          event.target.value = ''
        }} />
      <button type="button" className="button" aria-describedby={file ? `${id}-name` : undefined} onClick={() => input.current?.click()}>
        Choose {label.toLowerCase()}…
      </button>
      {file && <span id={`${id}-name`}>{resourceLineText(file.name)}</span>}
    </div>
  )
}

function ResourceErrors({ errors }: { errors: readonly string[] }) {
  const [page, setPage] = useState(0)
  const size = 8
  const pages = Math.ceil(errors.length / size)
  const current = Math.min(page, pages - 1)
  const message = (error: string) => resourceLineText(error.length <= 2048 ? error : `${error.slice(0, 2048)}…`)
  return (
    <div className="form__notice is-warning compare-resources__errors" ref={keepDialogFocus}>
      <div role="status">
        <strong>Could not compare these files.</strong>
        {errors.length === 1 ? <p>{message(errors[0]!)}</p> : (
          <ul>
            {errors.slice(current * size, (current + 1) * size).map((error, index) => (
              <li key={current * size + index}>{message(error)}</li>
            ))}
          </ul>
        )}
      </div>
      <CompareResourcesPages label="File message pages" page={current} pages={pages} onPage={setPage} />
    </div>
  )
}

function ResourceObservation({ report }: { report: ResourceComparisonReport }) {
  const { inventory, freshness, mapping } = report
  return (
    <div className="compare-resources__observation">
      <dl>
        <div><dt>Source</dt><dd>{resourceLineText(inventory.source)}</dd></div>
        <div><dt>Environment</dt><dd>{resourceLineText(inventory.environment)}</dd></div>
        <div><dt>Observed</dt><dd><time dateTime={inventory.observedAt}>{inventory.observedAt}</time></dd></div>
        <div><dt>Coverage</dt><dd>{inventory.complete ? 'Complete inventory' : 'Partial inventory'}</dd></div>
        <div><dt>Mapping</dt><dd>{resourceLineText(`${mapping.name} ${mapping.version}`)}</dd></div>
        {inventory.revision !== undefined && <div><dt>Revision</dt><dd>{resourceLineText(inventory.revision)}</dd></div>}
      </dl>
      {!inventory.complete && <p>Unobserved blocks are unknown.</p>}
      {freshness.status === 'old' && <p className="form__notice is-warning" role="status">This inventory is more than {freshness.maxAgeDays} days old.</p>}
      {freshness.status === 'olderThanConfirmed' && (
        <p className="form__notice is-warning" role="status">This inventory is older than a confirmed observation at {freshness.confirmedObservedAt}.</p>
      )}
    </div>
  )
}
