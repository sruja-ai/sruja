import { ArrowDown, ArrowUp, Circle, Copy, CornerUpLeft, GitBranch, Play, Plus, Rows3, Trash2, X } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { OpensIcon } from '../canvas/icons.tsx'
import { addVariant as appendVariant, duplicateFlow as cloneFlow, flowsOf, moveStep as shiftStep, removeFlow as dropFlow, removeStep as dropStep, renameFlow as titleFlow, STEP_TYPES, stepsOf, updateStep as patchStep, whatIfStep } from '../model/flows.ts'
import type { WhatIfPreset } from '../model/flows.ts'
import type { DiagramSummary } from '../io/storage.ts'
import type { Flow, Model, Step, StepType } from '../model/types.ts'
import { throughBlock } from '../model/playback.ts'
import { openFlowOf, present, recordBackUp, recordDraftStep, recordingHomeModel, stopRecording, updateRecordingHomeModel } from '../state/playback.ts'
import { diagramsKept, useDiagrams } from '../state/diagrams.ts'
import { childOfBlock } from '../io/systems.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { IconButton } from './IconButton.tsx'

/*
 * The Flows tab: the scenarios of the diagram, and the steps of the one open. A step chosen here
 * is previewed on the canvas. With recording on, a click on a block on the canvas adds a step.
 */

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

export function FlowsPanel() {
  const liveModel = useDiagram((state) => state.model)
  const openId = useDiagrams((state) => state.id)
  const diagramName = useDiagrams((state) => state.name)
  const listing = useDiagrams((state) => state.listing)
  const flowId = useUi((state) => state.flowId)
  const recording = useUi((state) => state.recording)
  const recordingContext = useUi((state) => state.recordingContext)

  // The same test the recording code applies (recordingHomeModel), so the two never disagree about
  // where an edit goes: the scenario at home is edited only while this diagram sits away from it and
  // the home one is still kept in this browser.
  const away = recording && recordingContext !== null && recordingHomeModel().away
  const kept = useMemo(() => diagramsKept(), [listing, liveModel, openId])
  const model = useMemo(() => {
    if (!away) return liveModel
    return kept.find((own) => own.id === recordingContext?.homeId)?.model ?? liveModel
  }, [away, liveModel, kept, recordingContext])

  const flows = useMemo(() => flowsOf(model), [model])
  // The flow named is the one open. When it is gone, the first one is, here as on the canvas and while recording.
  const open = openFlowOf(model, away ? recordingContext.flowId : flowId)

  // A new scenario starts recording at once: the next thing to do is click blocks.
  const add = () => {
    const id = useDiagram.getState().addFlow()
    useUi.getState().setFlow(id)
    useUi.getState().setRecording(true)
  }

  return (
    <div className="flows">
      {away && (
        <div className="flows__visit" role="status">
          <span>
            Recording inside <strong>{diagramName}</strong>
          </span>
          <button type="button" className="button" onClick={() => void recordBackUp()}>
            <CornerUpLeft size={14} aria-hidden="true" />
            Back up
          </button>
        </div>
      )}
      {flows.length === 0 ? (
        <div className="empty-state">
          <h2 className="empty-state__title">No scenario yet</h2>
          <p className="empty-state__text">
            A scenario walks an audience through the diagram one step at a time, with a line to read for each. Record one by clicking blocks in the order things happen.
          </p>
          <button type="button" className="button button--primary" onClick={add}>
            <Circle size={14} aria-hidden="true" />
            Record a scenario
          </button>
        </div>
      ) : (
        <>
          {!away && (
            <>
              <ul className="flows__list" aria-label="Scenarios">
                {flows.map((flow) => (
                  <li key={flow.id}>
                    <button
                      type="button"
                      className={flow.id === open?.id ? 'flows__pick is-active' : 'flows__pick'}
                      aria-pressed={flow.id === open?.id}
                      onClick={() => useUi.getState().setFlow(flow.id)}
                    >
                      <span className="flows__pick-name">{flow.name}</span>
                      <span className="flows__pick-detail">{detailOf(model, flow)}</span>
                    </button>
                  </li>
                ))}
              </ul>
              <button type="button" className="button flows__add" onClick={add}>
                <Plus size={14} aria-hidden="true" />
                Record a new scenario
              </button>
            </>
          )}
          {open && <FlowEditor key={open.id} flow={open} model={model} recording={recording} away={away} kept={kept} openId={openId} liveModel={liveModel} />}
        </>
      )}
    </div>
  )
}

/** What is said about a scenario in the list: whose steps it shares, and how many it has. */
function detailOf(model: Model, flow: Flow): string {
  const count = stepsOf(model, flow).length
  const steps = `${count} ${count === 1 ? 'step' : 'steps'}`
  if (flow.base === undefined) return steps
  const base = flowsOf(model).find((own) => own.id === flow.base)
  return base ? `${steps} · varies ${base.name}` : steps
}

/** Names blocks by their name, adding the id when two share a name. Worked out once per diagram. */
const namer = new WeakMap<Model, (id: string) => string>()
function nameOfIn(model: Model): (id: string) => string {
  const known = namer.get(model)
  if (known) return known

  const counts = new Map<string, number>()
  for (const node of model.nodes) counts.set(node.name, (counts.get(node.name) ?? 0) + 1)
  const nameOf = (id: string) => {
    const node = model.nodes.find((own) => own.id === id)
    if (!node) return id
    return (counts.get(node.name) ?? 0) > 1 ? `${node.name} (${node.id})` : node.name
  }
  namer.set(model, nameOf)
  return nameOf
}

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

type FlowMutator = {
  renameFlow: (id: string, name: string) => void
  duplicateFlow: (id: string) => void
  removeFlow: (id: string) => void
  addVariant: (id: string, branchAfter?: string) => string
  updateStep: (flowId: string, stepId: string, patch: Partial<Step>) => void
  removeStep: (flowId: string, stepId: string) => void
  moveStep: (flowId: string, stepId: string, by: -1 | 1) => void
}

function mutatorFor(away: boolean): FlowMutator {
  if (!away) return useDiagram.getState()
  return {
    renameFlow: (id, name) => void updateRecordingHomeModel((m) => titleFlow(m, id, name)),
    duplicateFlow: (id) => void updateRecordingHomeModel((m) => cloneFlow(m, id)),
    removeFlow: (id) => void updateRecordingHomeModel((m) => dropFlow(m, id)),
    addVariant: (id, branchAfter) => {
      const next = updateRecordingHomeModel((m) => appendVariant(m, id, branchAfter))
      return next?.flows?.at(-1)?.id ?? id
    },
    updateStep: (flowId, stepId, patch) => void updateRecordingHomeModel((m) => patchStep(m, flowId, stepId, patch)),
    removeStep: (flowId, stepId) => void updateRecordingHomeModel((m) => dropStep(m, flowId, stepId)),
    moveStep: (flowId, stepId, by) => void updateRecordingHomeModel((m) => shiftStep(m, flowId, stepId, by)),
  }
}

/** The one scenario open: its name, what can be done with it, and its steps. */
function FlowEditor({
  flow,
  model,
  recording,
  away,
  kept,
  openId,
  liveModel,
}: {
  flow: Flow
  model: Model
  recording: boolean
  away: boolean
  kept: readonly { id: string; name: string; model: Model }[]
  openId: string
  liveModel: Model
}) {
  // The name is typed here and saved when the typing is done, so one renaming is one undo step.
  const [draft, setDraft] = useState(flow.name)
  const [followed, setFollowed] = useState(flow.name)
  // The name changed from elsewhere, such as an undo: the draft follows it.
  if (followed !== flow.name) {
    setFollowed(flow.name)
    setDraft(flow.name)
  }
  const stepId = useUi((state) => state.stepId)
  const steps = useMemo(() => stepsOf(model, flow), [model, flow])
  const base = flow.base === undefined ? undefined : flowsOf(model).find((own) => own.id === flow.base)
  const own = new Set(flow.steps.map((step) => step.id))
  const actions = mutatorFor(away)
  const { renameFlow, duplicateFlow, removeFlow, addVariant } = actions

  const saveName = () => {
    const next = draft.trim()
    if (next !== '' && next !== flow.name) renameFlow(flow.id, next)
    else setDraft(flow.name)
  }
  const branch = () => useUi.getState().setFlow(addVariant(flow.id))

  return (
    <section className="flows__editor" aria-label={`Scenario ${flow.name}`}>
      <div className="flows__line">
        <input
          id={`flow-name-${flow.id}`}
          className="text-input flows__name"
          value={draft}
          aria-label="Name of the scenario"
          onChange={(event) => setDraft(event.target.value)}
          onBlur={saveName}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
            if (event.key === 'Escape') setDraft(flow.name)
          }}
        />
        <span className="flows__tools">
          <IconButton
            label={recording ? 'Stop recording' : 'Record: click blocks on the canvas, in order, to add steps'}
            pressed={recording}
            onClick={() => (recording ? void stopRecording() : useUi.getState().setRecording(true))}
          >
            <Circle size={16} fill={recording ? 'currentColor' : 'none'} />
          </IconButton>
          {!away && (
            <>
              <IconButton label="Present this scenario" disabled={steps.length === 0} onClick={() => present(flow.id)}>
                <Play size={16} />
              </IconButton>
              {/* The sequence is read from the steps each time the sheet opens, so it cannot disagree with them (spec 12). */}
              <IconButton label="Show as a sequence" disabled={steps.length === 0} onClick={() => useUi.getState().setSequencing(true)}>
                <Rows3 size={16} />
              </IconButton>
              <IconButton label="Make a variant: the same steps, then a different ending" onClick={branch}>
                <GitBranch size={16} />
              </IconButton>
              <IconButton label="Make a copy of this scenario" onClick={() => duplicateFlow(flow.id)}>
                <Copy size={16} />
              </IconButton>
              <IconButton label="Delete this scenario. The diagram is not changed." onClick={() => removeFlow(flow.id)}>
                <Trash2 size={16} />
              </IconButton>
            </>
          )}
        </span>
      </div>

      {flow.base !== undefined && !base && (
        <p className="form__notice" role="status">
          This scenario varied another one that is no longer here, so it plays only its own steps.
        </p>
      )}

      {steps.length === 0 ? (
        recording ? (
          // A new scenario starts recording at once, so here the empty state says what to do next, and does not offer to start again.
          <p className="empty-state__text" role="status">
            Recording. Click blocks on the canvas in the order things happen. Hold Shift for a step that happens at the same time as the last one.
          </p>
        ) : (
          <div className="empty-state flows__empty">
            <p className="empty-state__text">Nothing recorded yet. Click the record button, then click blocks on the canvas in the order things happen.</p>
            <button type="button" className="button button--primary" onClick={() => useUi.getState().setRecording(true)}>
              <Circle size={14} aria-hidden="true" />
              Start recording
            </button>
          </div>
        )
      ) : (
        <ol className="flows__steps">
          {steps.map((step, index) => {
            const targetDiagram = step.diagram === undefined ? undefined : step.diagram === openId ? { id: openId, name: kept.find((d) => d.id === openId)?.name ?? 'This diagram', model: liveModel } : kept.find((d) => d.id === step.diagram)
            const stepModel = targetDiagram?.model ?? model
            const stepNameOf = nameOfIn(stepModel)
            return (
              <StepRow
                key={step.id}
                flowId={flow.id}
                model={stepModel}
                nameOf={stepNameOf}
                step={step}
                diagramLabel={step.diagram === undefined ? undefined : targetDiagram?.name ?? 'Diagram removed'}
                index={index}
                first={index === 0}
                last={index === steps.length - 1}
                shared={!own.has(step.id)}
                chosen={stepId === step.id}
                actions={actions}
              />
            )
          })}
        </ol>
      )}
      {/* A variant with nothing of its own yet says so under the steps it shares, with ways to go on. */}
      {steps.length > 0 && base && flow.steps.length === 0 && <Otherwise model={model} base={base} flowId={flow.id} lastShared={steps.at(-1)} />}

      <p className="panel-hint">Choose a step to see it on the canvas. While recording, hold Shift for a step that happens at the same time as the last one.</p>
    </section>
  )
}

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
function Otherwise({ model, base, flowId, lastShared }: { model: Model; base: Flow; flowId: string; lastShared: Step | undefined }) {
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
      <button type="button" className="button button--primary" onClick={() => useUi.getState().setRecording(true)}>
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
function StepRow({ flowId, model, nameOf, step, diagramLabel, index, first, last, shared, chosen, actions }: StepRowProps) {
  const { updateStep, removeStep, moveStep, addVariant } = actions
  const change = (patch: Partial<Step>) => updateStep(flowId, step.id, patch)
  // The diagram this step could go into: the one opened by the first block it lights that opens any.
  const listing = useDiagrams((state) => state.listing)
  const opened = openedBy(model, listing, step)

  return (
    <li className={chosen ? 'flows__step is-chosen' : 'flows__step'} onClick={() => useUi.getState().setStep(step.id)}>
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
function openedBy(model: Model, listing: readonly DiagramSummary[], step: Step): { name: string; block: string } | undefined {
  // The same rule the canvas plays by, so the two never disagree about which block a step goes in through.
  const through = throughBlock(model, step, new Set(listing.map((diagram) => diagram.id)))
  const node = model.nodes.find((own) => own.id === through)
  const openId = useDiagrams.getState().id
  const diagram = childOfBlock(openId, node?.id ?? '', diagramsKept())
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

/**
 * Text saved when the typing is done, so one edit is one undo step. Escape puts the old text back.
 * One with several lines is as tall as what is written in it, and Enter saves where Shift+Enter starts a new line.
 */
function DraftInput({
  value,
  placeholder,
  label,
  className = 'text-input',
  severalLines = false,
  onSave,
}: {
  value: string
  placeholder?: string
  label: string
  className?: string
  severalLines?: boolean
  onSave: (value: string) => void
}) {
  const [draft, setDraft] = useState(value)
  const [followed, setFollowed] = useState(value)
  const field = useRef<HTMLTextAreaElement>(null)
  const id = useId()
  // The value changed from elsewhere, such as an undo: the draft follows it.
  if (followed !== value) {
    setFollowed(value)
    setDraft(value)
  }
  useEffect(() => {
    if (!field.current) return
    field.current.style.height = '0px'
    field.current.style.height = `${field.current.scrollHeight + 2}px`
  }, [draft, severalLines])

  const common = {
    className,
    'aria-label': label,
    value: draft,
    placeholder,
    onChange: (event: ChangeEvent<HTMLTextAreaElement | HTMLInputElement>) => setDraft(event.target.value),
    onBlur: () => {
      if (draft !== value) onSave(draft)
    },
  }
  if (severalLines) {
    return (
      <textarea
        ref={field}
        rows={1}
        id={id}
        {...common}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey) event.currentTarget.blur()
          if (event.key === 'Escape') setDraft(value)
        }}
      />
    )
  }
  return (
    <input
      id={id}
      {...common}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
        if (event.key === 'Escape') setDraft(value)
      }}
    />
  )
}
