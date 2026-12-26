import { ArrowDown, ArrowUp, GitBranch, X } from 'lucide-react'
import { useEffect, useId, useRef } from 'react'
import { OpensIcon } from '../canvas/icons.tsx'
import { STEP_TYPES } from '../model/flows.ts'
import type { StoredDiagram } from '../io/storage.ts'
import type { Model, Step, StepType } from '../model/types.ts'
import { throughBlock } from '../model/playback.ts'
import { useDiagrams, useDiagramsKept } from '../state/diagrams.ts'
import { childOfBlock } from '../io/systems.ts'
import { useUi } from '../state/ui.ts'
import { IconButton } from './IconButton.tsx'
import { DraftInput } from './DraftInput.tsx'
import type { FlowMutator } from './FlowsPanel.tsx'

/** What each kind of step is called. */
const STEP_LABEL: Record<StepType, string> = {
  intro: 'Intro',
  message: 'Message',
  response: 'Response',
  process: 'Process',
  timeout: 'Timeout',
  retry: 'Retry',
  fallback: 'Fallback',
  note: 'Note',
  conclusion: 'Conclusion',
}

const kindOptions = STEP_TYPES.map((type) => (
  <option key={type} value={type}>
    {STEP_LABEL[type]}
  </option>
))

/** What a step marks on the canvas, in one line. */
function targetOf(nameOf: (id: string) => string, model: Model, step: Step): string {
  const edge = step.edge === undefined ? undefined : model.edges.find((own) => own.id === step.edge)
  const parts: string[] = []
  if (edge) parts.push(step.type === 'response' ? `Back from ${nameOf(edge.to)} to ${nameOf(edge.from)}` : `From ${nameOf(edge.from)} to ${nameOf(edge.to)}`)
  // The two ends of the connection are lit anyway, so only other blocks are listed.
  const others = (step.nodes ?? []).filter((id) => !edge || (id !== edge.from && id !== edge.to))
  if (others.length > 0) parts.push(`Lights ${others.map(nameOf).join(', ')}`)
  if (step.failedNodes?.length) parts.push(`Down: ${step.failedNodes.map(nameOf).join(', ')}`)
  return parts.join(' · ') || 'Marks nothing on the canvas yet'
}

type StepRowProps = {
  flowId: string
  model: Model
  nameOf: (id: string) => string
  step: Step
  diagramLabel?: string
  index: number
  first: boolean
  last: boolean
  /** True for a step that belongs to the flow this one varies: it is edited there. */
  shared: boolean
  chosen: boolean
  actions: FlowMutator
}

/** One step: its place, its kind, its caption, and what it marks on the canvas. Chosen, it also shows what can be changed. The caption has a line of its own, so that there is room to write in it. */
export function StepRow({ flowId, model, nameOf, step, diagramLabel, index, first, last, shared, chosen, actions }: StepRowProps) {
  const { updateStep, removeStep, moveStep, addVariant } = actions
  const row = useRef<HTMLLIElement>(null)
  useEffect(() => {
    if (chosen) row.current?.scrollIntoView?.({ block: 'nearest' })
  }, [chosen])
  const change = (patch: Partial<Step>) => updateStep(flowId, step.id, patch)
  // The diagram this step could go into: the one opened by the first block it lights that opens any.
  const kept = useDiagramsKept()
  const opened = openedBy(model, kept, step)

  return (
    <li ref={row} className={chosen ? 'flows__step is-chosen' : 'flows__step'} onClick={() => useUi.getState().setStep(step.id)}>
      <div className="flows__line">
        <span className="flows__number">{index + 1}</span>
        {shared ? (
          <span className="flows__kind">{STEP_LABEL[step.type]}</span>
        ) : (
          <select
            id={`step-kind-${step.id}`}
            className="text-input flows__kind-select"
            aria-label={`Kind of step ${index + 1}`}
            value={step.type}
            onChange={(event) => change({ type: event.target.value as StepType })}
          >
            {kindOptions}
          </select>
        )}
        {shared ? <span className="flows__from">Shared</span> : null}
        {!shared && (
          <span className="flows__tools">
            <IconButton label="Move this step earlier" disabled={first} onClick={() => moveStep(flowId, step.id, -1)}>
              <ArrowUp size={16} />
            </IconButton>
            <IconButton label="Move this step later" disabled={last} onClick={() => moveStep(flowId, step.id, 1)}>
              <ArrowDown size={16} />
            </IconButton>
            <IconButton label="Take this step away" onClick={() => removeStep(flowId, step.id)}>
              <X size={16} />
            </IconButton>
          </span>
        )}
      </div>
      <div className="flows__line flows__line--target">
        {shared ? (
          <span className={step.caption === '' ? 'flows__caption flows__caption--empty' : 'flows__caption'}>{step.caption || 'No caption yet'}</span>
        ) : (
          <DraftInput
            className="text-input text-area flows__caption-input"
            label={`Caption of step ${index + 1}`}
            value={step.caption}
            placeholder="Write what happens…"
            severalLines
            onSave={(caption) => change({ caption })}
          />
        )}
      </div>
      <div className="flows__line flows__line--target">
        <span className="flows__target">{targetOf(nameOf, model, step)}</span>
        {diagramLabel && <span className="flows__target">· in {diagramLabel}</span>}
        {step.out && <span className="flows__target">· backs up</span>}
        {step.parallel?.length ? <span className="flows__target">· {step.parallel.length} more at the same time</span> : null}
        {(opened || step.into === true) && !shared && (
          // The step can go into the diagram a block it lights opens. The step after it is back in this diagram. One marked
          // to go in whose diagram is gone stays marked and says so: it plays as an ordinary step until the mark is taken off.
          <button
            type="button"
            className={step.into ? 'flows__into is-on' : 'flows__into'}
            aria-pressed={step.into === true}
            title={
              opened
                ? step.into
                  ? `This step goes into “${opened.name}”. The step after it is back in this diagram.`
                  : `Have this step go into “${opened.name}”, the diagram ${opened.block} opens.`
                : 'This step is marked to go into a diagram that is no longer kept here, so it plays as an ordinary step. Press to take the mark off.'
            }
            onClick={() => change({ into: step.into ? undefined : true })}
          >
            <OpensIcon />
            <span className="flows__into-label">
              {opened ? (step.into ? `Goes into “${opened.name}”` : `Go into “${opened.name}”`) : 'Goes into a diagram that was removed'}
            </span>
          </button>
        )}
      </div>

      {chosen && !shared && <StepDetails flowId={flowId} model={model} nameOf={nameOf} step={step} actions={actions} />}
      {chosen && (
        <div className="flows__line">
          <button type="button" className="button flows__branch" onClick={() => useUi.getState().setFlow(addVariant(flowId, step.id))}>
            <GitBranch size={14} aria-hidden="true" />
            What if something goes wrong from here?
          </button>
        </div>
      )}
    </li>
  )
}

/** The diagram a step can go into, and the block it lights that opens it. Nothing when no block it lights opens a diagram kept here. */
function openedBy(model: Model, kept: readonly StoredDiagram[], step: Step): { name: string; block: string } | undefined {
  // The same rule the canvas plays by, so the two never disagree about which block a step goes in through.
  const through = throughBlock(model, step, new Set(kept.map((diagram) => diagram.id)))
  const node = model.nodes.find((own) => own.id === through)
  const openId = useDiagrams.getState().id
  const diagram = childOfBlock(openId, node?.id ?? '', kept)
  return node && diagram ? { name: diagram.name, block: node.name } : undefined
}

/** What a chosen step can have changed: who acts, which connection it takes, and which blocks it marks. */
function StepDetails({ flowId, model, nameOf, step, actions }: { flowId: string; model: Model; nameOf: (id: string) => string; step: Step; actions: FlowMutator }) {
  const { updateStep, removeStep } = actions
  const change = (patch: Partial<Step>) => updateStep(flowId, step.id, patch)
  // A list left with nothing in it goes altogether.
  const list = (key: 'nodes' | 'failedNodes', ids: readonly string[]) => change({ [key]: ids.length === 0 ? undefined : [...ids] })

  return (
    <div className="flows__details">
      <label className="field">
        <span className="field__label">Who</span>
        <DraftInput
          label="Who acts in this step"
          value={step.actor ?? ''}
          placeholder="Optional, such as: Patient"
          onSave={(actor) => change({ actor: actor.trim() === '' ? undefined : actor })}
        />
      </label>
      <label className="field">
        <span className="field__label">Connection</span>
        <select id={`step-connection-${step.id}`} className="text-input" value={step.edge ?? ''} onChange={(event) => change({ edge: event.target.value === '' ? undefined : event.target.value })}>
          <option value="">None. Only the blocks below are lit.</option>
          {model.edges.map((edge) => (
            <option key={edge.id} value={edge.id}>
              {nameOf(edge.from)} → {nameOf(edge.to)}
            </option>
          ))}
        </select>
        <span className="field__hint">A step with a connection lights both of its blocks, and most kinds send a dot along it.</span>
      </label>
      <BlockList label="Blocks lit" ids={step.nodes ?? []} model={model} nameOf={nameOf} onChange={(ids) => list('nodes', ids)} />
      <BlockList label="Blocks down" ids={step.failedNodes ?? []} model={model} nameOf={nameOf} onChange={(ids) => list('failedNodes', ids)} />

      {step.parallel && step.parallel.length > 0 && (
        <ul className="flows__group" aria-label="At the same time as this step">
          {step.parallel.map((own) => (
            <li key={own.id} className="flows__line flows__line--grouped">
              <select
                className="text-input flows__kind-select"
                id={`step-kind-${own.id}`}
                aria-label={`Kind of the step played with step "${own.caption || 'untitled'}"`}
                value={own.type}
                onChange={(event) => updateStep(flowId, own.id, { type: event.target.value as StepType })}
              >
                {kindOptions}
              </select>
              <DraftInput
                className="text-input flows__caption-input"
                label="Caption of the step played at the same time"
                value={own.caption}
                placeholder="What else happens…"
                onSave={(caption) => updateStep(flowId, own.id, { caption })}
              />
              <IconButton label="Take this step away" onClick={() => removeStep(flowId, own.id)}>
                <X size={16} />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** The blocks a step marks, each with a way to take it out, and a way to add another. */
function BlockList({
  label,
  ids,
  model,
  nameOf,
  onChange,
}: {
  label: string
  ids: readonly string[]
  model: Model
  nameOf: (id: string) => string
  onChange: (ids: readonly string[]) => void
}) {
  const field = useId()
  return (
    <div className="field">
      <span className="field__label">{label}</span>
      {ids.length > 0 && (
        <span className="chips">
          {ids.map((id) => (
            <span key={id} className="chip">
              {nameOf(id)}
              <button type="button" className="chip__remove" aria-label={`Take ${nameOf(id)} out of "${label}"`} onClick={() => onChange(ids.filter((own) => own !== id))}>
                <X size={12} aria-hidden="true" />
              </button>
            </span>
          ))}
        </span>
      )}
      <select id={field} className="text-input" value="" aria-label={`Add a block to "${label}"`} onChange={(event) => event.target.value !== '' && onChange([...ids, event.target.value])}>
        <option value="">Add a block…</option>
        {model.nodes
          .filter((node) => !ids.includes(node.id))
          .map((node) => (
            <option key={node.id} value={node.id}>
              {nameOf(node.id)}
            </option>
          ))}
      </select>
    </div>
  )
}
