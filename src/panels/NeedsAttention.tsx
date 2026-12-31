import { useEffect, useMemo, useRef, useState } from 'react'
import { firebaseAuth, ownerOf } from '../io/firebaseAuth.ts'
import { ATTENTION_LABELS, attentionOf, linkCopiesOf, reasonWords } from '../io/maintenance.ts'
import type { AttentionReason, LinkCopy } from '../io/maintenance.ts'
import { pageStorage } from '../io/storage.ts'
import { weeklyAttention, weeklyCounts } from '../io/weeklyAttention.ts'
import { shareOf } from '../io/shareRecords.ts'
import { plural } from '../model/summary.ts'
import { packsOfModel } from '../packs/appRegistry.ts'
import { diagramsWithLive, useDiagrams, useDiagramsKept } from '../state/diagrams.ts'
import { useOwnLinks } from '../state/ownLinks.ts'
import { hasPublishBase } from '../state/publishOffer.ts'
import { useDiagram } from '../state/store.ts'
import { originOf } from '../state/teamLinks.ts'
import { useUi } from '../state/ui.ts'
import { useEditingLocked } from '../state/editingLock.ts'
import { Dialog } from './Dialog.tsx'
import { ABOUT_DEFAULTS_ID } from './sectionIds.ts'
import './needs-attention.css'

const ACTIONS = {
  'expiring-link': 'Open sharing',
  'overdue-review': 'Open review',
  'changed-review': 'Show review changes',
  'missing-owner': 'Open owner field',
  'never-reviewed': 'Open review',
  'unknown-review-date': 'Open review',
  'unavailable-review': 'Open review comparison',
  'unreadable-review': 'Open review comparison',
  deployment: 'Compare deployed',
}

/** The reasons whose button opens the Review tab. */
const SETTLED_BY_REVIEW: ReadonlySet<AttentionReason['kind']> = new Set(['never-reviewed', 'overdue-review', 'unknown-review-date'])

/** Reasons settled only by editing. A diagram that is only being looked at offers no button for them. */
const SETTLED_BY_EDITING: ReadonlySet<AttentionReason['kind']> = new Set(['missing-owner', 'deployment'])

const NO_ENDS: Readonly<Record<string, string>> = {}

function useAttention() {
  const kept = useDiagramsKept()
  const id = useDiagrams((state) => state.id)
  const name = useDiagrams((state) => state.name)
  const model = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const own = useOwnLinks()
  // The dates read for another account are not used.
  const ends = own.owner !== null && own.owner === ownerOf(firebaseAuth().current()) ? own.ends : NO_ENDS
  const [now] = useState(Date.now)
  return useMemo(() => {
    const diagrams = diagramsWithLive(id, model, kept, name)
    const teamLinkEndOf = (diagramId: string) => ends[originOf(diagramId)?.share ?? ''] ?? null
    const systems = attentionOf(diagrams, (one) => one === model ? packs : packsOfModel(one), shareOf, now, teamLinkEndOf)
    const teamLinks = new Set(diagrams.flatMap((diagram) => originOf(diagram.id)?.share ?? []))
    return { diagrams, systems, unknownEnds: [...teamLinks].filter((share) => !ends[share]).length }
  }, [kept, id, name, model, packs, ends, now])
}

/** Reports which team links have a copy on this device and why each copy needs attention. Draws nothing. */
export function ReadLinkCopies({ onRead }: { onRead: (copies: ReadonlyMap<string, LinkCopy>) => void }) {
  const { diagrams, systems } = useAttention()
  useEffect(() => onRead(linkCopiesOf(diagrams, systems, originOf)), [diagrams, systems, onRead])
  return null
}

export function NeedsAttentionCount({ onSummary }: { onSummary: (summary: string) => void }) {
  const { diagrams, systems } = useAttention()
  useEffect(() => {
    const timer = weeklyAttention(pageStorage())
    if (!timer.enabled()) return
    let active = true
    function deliver() {
      if (!active || !timer.take(Date.now())) return
      const { total, counts } = weeklyCounts(diagrams, systems, id => !!originOf(id))
      const details = Object.entries(counts).map(([kind, count]) => ATTENTION_LABELS[kind as keyof typeof ATTENTION_LABELS] + ' (' + count + ')')
      onSummary('Weekly summary · ' + plural(total, 'local system') + ' needing attention. ' + details.join(' · '))
    }
    // Two tabs can open the Library together after the same quiet week.
    if (navigator.locks) void navigator.locks.request('sruja.weeklyAttention', deliver).catch(() => {})
    return () => { active = false }
  }, [diagrams, systems, onSummary])
  return <> ({systems.length})</>
}

function WeeklyChoice() {
  const timer = weeklyAttention(pageStorage())
  const [enabled, setEnabled] = useState(timer.enabled)
  const [storageTrouble, setStorageTrouble] = useState(false)
  const [saving, setSaving] = useState(false)
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
  useEffect(() => {
    if (typeof window === 'undefined') return
    const refresh = () => setEnabled(weeklyAttention(pageStorage()).enabled())
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [])
  if (!locks && !enabled) return null
  return <div className="attention__weekly-choice">
    <label className="attention__weekly">
      <input type="checkbox" name="weekly-attention" disabled={saving} checked={enabled} onChange={async event => {
        const next = event.target.checked
        setSaving(true)
        const save = () => timer.set(next, Date.now())
        const saved = locks ? await locks.request('sruja.weeklyAttention', save).catch(() => false) : save()
        setSaving(false)
        setStorageTrouble(!saved)
        if (saved) setEnabled(next)
      }} />
      Show a weekly summary in this browser
    </label>
    <p className="attention__summary">
      {locks
        ? 'See counts the next time you open the Library after seven days. Systems with team links are excluded.'
        : 'Weekly summaries are paused because this browser cannot coordinate between tabs.'} Uncheck to stop.
    </p>
    {storageTrouble && <p role="alert">Could not save this preference. Check browser storage.</p>}
  </div>
}

export function NeedsAttention() {
  const visible = useUi((state) => state.needsAttention && !state.sharing && !state.publishing && !state.linkSettings && !state.comparing)
  return visible ? <AttentionList /> : null
}

function AttentionList() {
  const { systems, unknownEnds } = useAttention()
  const at = useUi((state) => state.attentionAt)
  const filters = useUi((state) => state.attentionFilters)
  const locked = useEditingLocked()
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
    if (ui.library) requestAnimationFrame(() => document.getElementById(at?.returnTo ?? 'library-needs-attention')?.focus())
  }

  const follow = async (reason: AttentionReason) => {
    if (opening.current) return
    const tab = SETTLED_BY_REVIEW.has(reason.kind) ? 'review' : 'properties'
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
      const share = reason.isTeamLink ? originOf(reason.diagramId)?.share : undefined
      if (share === undefined) ui.setSharing(true)
      else if (hasPublishBase(reason.diagramId)) ui.setPublishing(true)
      // Link settings reads the published version, and Publish needs it.
      else ui.setLinkSettings({ id: share, mode: 'team', title: reason.diagramName, expiresAt: reason.expiresAt })
      return
    }
    ui.setLibrary(false)
    close()
    requestAnimationFrame(() => focusDestination(reason, tab))
  }

  return (
    <Dialog title="Needs attention" onClose={close} wide>
      {systems.length === 0 ? <p className="dialog__text" tabIndex={-1} data-first>Nothing here needs attention.</p> : <>
        <div className="attention__filters">
          <label className="field" htmlFor="attention-owner">
            <span className="field__label">Owner</span>
            <select id="attention-owner" className="text-input" data-first={at ? undefined : true} value={filters.owner}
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
        {shown.length === 0 && <p className="dialog__text">Nothing here needs attention with these filters.</p>}
      </>}
      {shown.map((system) => (
        <section className="attention__system" key={system.id}>
          <h3 tabIndex={-1} data-first={at?.systemId === system.id || undefined}>{system.name}</h3>
          {system.owner && <p className="attention__owner">{system.owner}</p>}
          <ul>
            {system.reasons.map((reason) => (
              <li key={`${reason.diagramId}:${reason.kind}:${reason.kind === 'expiring-link' && reason.isTeamLink ? 'team' : ''}`}>
                <div>
                  {reason.diagramId !== system.id && <strong>{reason.diagramName}</strong>}
                  <p>{reasonWords(reason)}</p>
                </div>
                {!(locked && SETTLED_BY_EDITING.has(reason.kind)) && <button type="button" className="button" disabled={busy} onClick={() => void follow(reason)}>{reason.kind === 'expiring-link' && reason.isTeamLink ? 'Open team link' : ACTIONS[reason.kind]}</button>}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {unknownEnds > 0 && <p className="attention__summary">The end date of {plural(unknownEnds, 'team link')} is not known here. My links in the Library shows the dates of the links you made, once you are signed in.</p>}
      <WeeklyChoice />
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
