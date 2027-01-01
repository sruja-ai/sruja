import { Circle } from 'lucide-react'
import { whatIfStep } from '../model/flows.ts'
import type { WhatIfPreset } from '../model/flows.ts'
import type { Flow, Model, Step } from '../model/types.ts'
import { recordDraftStep } from '../state/playback.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'

/** The drafts of what goes wrong, with what each is called where it is offered. Only the ones that fit the step are offered. */
const DRAFTS: readonly { preset: WhatIfPreset; label: string }[] = [
  { preset: 'times-out', label: 'The call times out' },
  { preset: 'is-down', label: 'The block it reaches is down' },
  { preset: 'is-slow', label: 'The call is slow' },
  { preset: 'cache-misses', label: 'The cache has nothing for it' },
  { preset: 'messages-pile-up', label: 'Messages pile up on the queue' },
  { preset: 'traffic-x10', label: 'Ten times the traffic' },
]

/** A variant with nothing of its own yet: what happens instead is recorded, or drafted in one click. */
export function Otherwise({ model, base, flowId, lastShared }: { model: Model; base: Flow; flowId: string; lastShared: Step | undefined }) {
  const packs = useDiagram((state) => state.packs)
  const drafts = DRAFTS.flatMap(({ preset, label }) => {
    const step = whatIfStep(model, lastShared, preset, packs)
    return step ? [{ preset, label, step }] : []
  })
  // The draft goes to the scenario where it lives: while recording inside a child diagram, that is the model at home.
  const addDraft = (step: Omit<Step, 'id'>) => {
    const id = recordDraftStep(flowId, step)
    if (id !== null) useUi.getState().setStep(id)
  }

  return (
    <div className="empty-state flows__empty">
      <p className="empty-state__text">
        Plays <strong>{base.name}</strong> up to here, then goes its own way. Record what happens instead, or start from a draft and write what happens next.
      </p>
      <button type="button" className="button button--primary" onClick={() => useUi.getState().startRecording(flowId)}>
        <Circle size={14} aria-hidden="true" />
        Record what happens instead
      </button>
      {drafts.map(({ preset, label, step }) => (
        <button key={preset} type="button" className="button" onClick={() => addDraft(step)}>
          {label}
        </button>
      ))}
    </div>
  )
}
