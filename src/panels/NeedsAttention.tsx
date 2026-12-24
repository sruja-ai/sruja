import { useMemo, useRef, useState } from 'react'
import { ATTENTION_LABELS, attentionOf, reasonWords } from '../io/maintenance.ts'
import type { AttentionReason } from '../io/maintenance.ts'
import { shareOf } from '../io/shareRecords.ts'
import { packsOfModel } from '../packs/appRegistry.ts'
import { diagramsWithLive, useDiagrams, useDiagramsKept } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'
import { ABOUT_DEFAULTS_ID } from './sectionIds.ts'
import './needs-attention.css'

const ACTIONS = {
  'expiring-link': 'Open sharing',
  'overdue-review': 'Open review',
  'changed-review': 'Show review changes',
  'missing-owner': 'Open owner field',
  'never-reviewed': 'Open review',
  'unavailable-review': 'Open review comparison',
  'unreadable-review': 'Open review comparison',
  deployment: 'Compare deployed',
}

/** Reasons settled only by editing. A diagram that is only being looked at offers no button for them. */
const SETTLED_BY_EDITING: ReadonlySet<AttentionReason['kind']> = new Set(['missing-owner', 'deployment'])

function useAttention() {
  const kept = useDiagramsKept()
  const { id, name } = useDiagrams.getState()
  const model = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const [now] = useState(Date.now)
  return useMemo(
    () => attentionOf(diagramsWithLive(id, model, kept, name), (one) => one === model ? packs : packsOfModel(one), shareOf, now),
    [kept, id, name, model, packs, now],
  )
}

export function NeedsAttentionCount() {
  return <> ({useAttention().length})</>
}

export function NeedsAttention() {
  const visible = useUi((state) => state.needsAttention && !state.sharing && !state.linkSettings && !state.comparing)
  return visible ? <AttentionList /> : null
}

function AttentionList() {
  const systems = useAttention()
  const filters = useUi((state) => state.attentionFilters)
  const viewOnly = useUi((state) => state.viewOnly)
  const opening = useRef(false)
  const [busy, setBusy] = useState(false)
  const owners = [...new Set(systems.flatMap(({ owner }) => owner ? [owner] : []))].sort((a, b) => a.localeCompare(b))
  if (filters.owner && !owners.includes(filters.owner)) owners.push(filters.owner)
  const shown = systems.flatMap((system) => {
    if (filters.owner && filters.owner !== system.owner) return []
    const reasons = system.reasons.filter(({ kind }) => !filters.reason || filters.reason === kind)
    return reasons.length ? [{ ...system, reasons }] : []
  })
  const close = () => {
    opening.current = false
    const ui = useUi.getState()
    ui.setNeedsAttention(false)
    if (ui.library) requestAnimationFrame(() => document.getElementById('library-needs-attention')?.focus())
  }

  const follow = async (reason: AttentionReason) => {
    if (opening.current) return
    const tab = reason.kind === 'never-reviewed' || reason.kind === 'overdue-review' ? 'review' : 'properties'
    opening.current = true
    setBusy(true)
    await useDiagrams.getState().open(reason.diagramId, { tab, panelOpen: true, pick: null })
    if (!opening.current) return

    opening.current = false
    setBusy(false)
    const ui = useUi.getState()
    if (!ui.needsAttention || useDiagrams.getState().id !== reason.diagramId || ui.staleTab) return
    // Each of these has a sheet of its own, and closing it comes back to this list.
    if (reason.kind === 'deployment') {
      ui.setComparing(true, 'deployed')
      return
    }
    if (reason.kind === 'expiring-link') {
      ui.setSharing(true)
      return
    }
    ui.setLibrary(false)
    close()
    requestAnimationFrame(() => focusDestination(reason, tab))
  }

  return (
    <Dialog title="Needs attention" onClose={close} wide>
      <div className="attention__filters">
        <label className="field" htmlFor="attention-owner">
          <span className="field__label">Owner</span>
          <select id="attention-owner" className="text-input" data-first value={filters.owner}
            onChange={(event) => useUi.setState({ attentionFilters: { ...filters, owner: event.target.value } })}>
            <option value="">Any owner</option>
            {owners.map((owner) => <option key={owner} value={owner}>{owner}</option>)}
          </select>
        </label>
        <label className="field" htmlFor="attention-reason">
          <span className="field__label">Reason</span>
          <select id="attention-reason" className="text-input" value={filters.reason}
            onChange={(event) => useUi.setState({ attentionFilters: { ...filters, reason: event.target.value } })}>
            <option value="">Any reason</option>
            {Object.entries(ATTENTION_LABELS).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
          </select>
        </label>
      </div>
      <p className="attention__summary" role="status">{shown.length} {shown.length === 1 ? 'system' : 'systems'} shown</p>
      {shown.length === 0 && <p className="dialog__text">Nothing here needs attention{filters.owner || filters.reason ? ' with these filters.' : '.'}</p>}
      {shown.map((system) => (
        <section className="attention__system" key={system.id}>
          <h3>{system.name}</h3>
          {system.owner && <p className="attention__owner">{system.owner}</p>}
          <ul>
            {system.reasons.map((reason) => (
              <li key={`${reason.diagramId}:${reason.kind}`}>
                <div>
                  {reason.diagramId !== system.id && <strong>{reason.diagramName}</strong>}
                  <p>{reasonWords(reason)}</p>
                </div>
                {!(viewOnly && SETTLED_BY_EDITING.has(reason.kind)) && <button type="button" className="button" disabled={busy} onClick={() => void follow(reason)}>{ACTIONS[reason.kind]}</button>}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Dialog>
  )
}

/** Uses the diagram page's existing folding controls and puts the focus on what opened. */
function focusDestination(reason: AttentionReason, tab: 'properties' | 'review') {
  if (useDiagrams.getState().id !== reason.diagramId || useUi.getState().tab !== tab || document.querySelector('[aria-modal="true"]')) return
  const tabButton = document.getElementById(`tab-${tab}`)
  const panel = document.getElementById('inspector-panel')
  if (reason.kind === 'missing-owner') {
    const about = document.getElementById(ABOUT_DEFAULTS_ID)
    if (about?.getAttribute('aria-expanded') === 'false') about.click()
    if (about) {
      about.focus()
      requestAnimationFrame(() => {
        if (document.activeElement === about) about.closest('section')?.querySelector('input')?.focus()
      })
      return
    }
  }
  const comparison = panel?.querySelector<HTMLElement>('.review-changes')
  if (reason.kind === 'changed-review') {
    const changes = comparison?.querySelector<HTMLButtonElement>('button')
    if (changes) {
      if (changes.getAttribute('aria-expanded') === 'false') changes.click()
      changes.focus()
      return
    }
  }
  tabButton?.focus()
  if (reason.kind === 'unavailable-review' || reason.kind === 'unreadable-review') comparison?.scrollIntoView({ block: 'nearest' })
}
