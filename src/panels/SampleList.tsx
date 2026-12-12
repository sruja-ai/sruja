import { counted } from '../model/notes.ts'
import type { Sample } from '../state/examples.ts'

/** The examples, one button each: what it is called, how much is in it, and where it comes from. */
export function SampleList({ samples, onOpen }: { samples: readonly Sample[]; onOpen: (sample: Sample) => void }) {
  return (
    <ul className="samples">
      {samples.map((sample) => {
        const scenarios = sample.model.flows?.length ?? 0
        const { blocks, notes } = counted(sample.model.nodes)
        return (
          <li key={`${sample.packId}:${sample.id}`} className="sample">
            <button type="button" className="sample__open" onClick={() => onOpen(sample)}>
              <span className="sample__name">{sample.name}</span>
              <span className="sample__detail">
                {blocks} {blocks === 1 ? 'block' : 'blocks'}
                {notes > 0 && ` · ${notes} ${notes === 1 ? 'note' : 'notes'}`}
                {scenarios > 0 && ` · ${scenarios} ${scenarios === 1 ? 'scenario' : 'scenarios'}`} · from {sample.packName}
              </span>
              {sample.description && <span className="sample__description">{sample.description}</span>}
            </button>
          </li>
        )
      })}
    </ul>
  )
}
