import type { Sample } from '../state/examples.ts'

type Summary = Pick<Sample, 'name' | 'description' | 'packName'> & { blocks: number; notes: number; scenarios: number }

export function SampleButton({ sample, onOpen, busy }: { sample: Summary; onOpen: (keyboard: boolean) => void; busy?: boolean }) {
  const { blocks, notes, scenarios } = sample
  return (
    <li className="sample">
      <button type="button" className="sample__open" aria-busy={busy} onClick={event => onOpen(event.detail === 0)}>
        <span className="sample__name">{sample.name}</span>
        <span className="sample__detail">
          {blocks} {blocks === 1 ? 'block' : 'blocks'}
          {notes > 0 && ` · ${notes} ${notes === 1 ? 'note' : 'notes'}`}
          {scenarios > 0 && ` · ${scenarios} ${scenarios === 1 ? 'scenario' : 'scenarios'}`} · from {sample.packName}
        </span>
        {sample.description && <span className="sample__description">{sample.description}</span>}
        {busy && <span role="status">Loading example…</span>}
      </button>
    </li>
  )
}
