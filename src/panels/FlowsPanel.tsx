import { currentAgentContext } from './currentAgentContext.ts'
import { Circle, CopyPlus, CornerUpLeft, GitBranch, Play, Plus, Rows3, Trash2 } from 'lucide-react'
import { Suspense, useMemo, useState } from 'react'
import { addVariant as appendVariant, duplicateFlow as cloneFlow, flowsOf, moveStep as shiftStep, removeFlow as dropFlow, removeStep as dropStep, renameFlow as titleFlow, stepsOf, updateStep as patchStep } from '../model/flows.ts'
import type { Flow, Model, Step } from '../model/types.ts'
import { openFlowOf, present, recordBackUp, recordingHomeModel, stopRecording, updateRecordingHomeModel } from '../state/playback.ts'
import { useDiagrams, useDiagramsKept } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { visitOverview } from '../state/overviewNavigation.ts'
import { useUi } from '../state/ui.ts'
import { ExternalLinksSection } from './ExternalLinksSection.tsx'
import { IconButton } from './IconButton.tsx'
import { CopyAgentContext } from './CopyAgentContext.tsx'
import { useDraft } from './useDraft.ts'
import { StepRow } from './StepRow.tsx'
import { CreateBrief } from './CreateBrief.tsx'
import { lazyPart } from './lazyPart.ts'
import { Otherwise } from './Otherwise.tsx'

const BriefEditor = lazyPart(() => import('./BriefEditor.tsx').then((part) => ({ default: part.BriefEditor })))

/*
 * The Flows tab: the scenarios of the diagram, and the steps of the one open. A step chosen here
 * is previewed on the canvas. With recording on, a click on a block on the canvas adds a step.
 */

export function FlowsPanel() {
  const liveModel = useDiagram((state) => state.model)
  const diagramName = useDiagrams((state) => state.name)
  const flowId = useUi((state) => state.flowId)
  const recording = useUi((state) => state.recording)
  const recordingContext = useUi((state) => state.recordingContext)

  // The same test the recording code applies (recordingHomeModel), so the two never disagree about
  // where an edit goes: the scenario at home is edited only while this diagram sits away from it and
  // the home one is still kept in this browser.
  const away = recording && recordingContext !== null && recordingHomeModel().away
  const kept = useDiagramsKept()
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
      <CreateBrief key={open?.id} flows={flows} current={open} />
      {!recording && flows.length > 0 && (
        <button type="button" className="flows__journeys" onClick={() => visitOverview('journeys')}>
          <CornerUpLeft size={14} aria-hidden="true" />
          All system journeys
        </button>
      )}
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
          {open?.brief ? <Suspense fallback="Opening brief…"><BriefEditor key={open.id} model={model} flow={open} /></Suspense> : open && <FlowEditor key={open.id} flowId={open.id} away={away} />}
        </>
      )}
    </div>
  )
}

/** What is said about a scenario in the list: whose steps it shares, and how many it has. */
function detailOf(model: Model, flow: Flow): string {
  const count = stepsOf(model, flow).length
  if (flow.brief) return `Brief · ${count} scenes`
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

export type FlowMutator = {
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

type FlowToolHint = { kind: 'record' } | { kind: 'static'; tip: string }

function flowToolHintOf(target: EventTarget | null): FlowToolHint | null {
  if (!(target instanceof Element)) return null
  const button = target.closest('button[data-tip]')
  if (!button) return null
  // The record button carries aria-pressed and changes its tip with recording state.
  if (button.hasAttribute('aria-pressed')) return { kind: 'record' }
  const tip = button.getAttribute('data-tip')
  return tip ? { kind: 'static', tip } : null
}

function sameHint(a: FlowToolHint | null, b: FlowToolHint | null): boolean {
  if (a === b) return true
  if (!a || !b || a.kind !== b.kind) return false
  return a.kind === 'record' || (b.kind === 'static' && a.tip === b.tip)
}

/** The one scenario open: its name, what can be done with it, and its steps. */
function FlowEditor({ flowId, away }: { flowId: string; away: boolean }) {
  const liveModel = useDiagram((state) => state.model)
  const recording = useUi((state) => state.recording)
  const recordingContext = useUi((state) => state.recordingContext)
  const openId = useDiagrams((state) => state.id)
  const kept = useDiagramsKept()
  // While recording inside a child diagram, the scenario edited is the one at home, by the same
  // test the panel applies (recordingHomeModel).
  const model = useMemo(() => {
    if (!away) return liveModel
    return kept.find((own) => own.id === recordingContext?.homeId)?.model ?? liveModel
  }, [away, liveModel, kept, recordingContext])
  // The panel draws the editor only for a flow it has found, so the one open is here by name.
  const flow = openFlowOf(model, flowId)!

  // The name is typed here and saved when the typing is done, so one renaming is one undo step.
  const { draft, setDraft } = useDraft(flow.name)
  // Store the dynamic record identity or static tip directly so button order is not duplicated and Record updates live.
  const [hint, setHint] = useState<{ hovered: FlowToolHint | null; focused: FlowToolHint | null }>({ hovered: null, focused: null })
  const activeTarget = hint.focused ?? hint.hovered
  const activeHint = activeTarget === null ? null : activeTarget.kind === 'record' ? (recording ? 'Stop recording' : 'Record steps') : activeTarget.tip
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
        <span
          className="flows__tools"
          onMouseOver={(event) => {
            const next = flowToolHintOf(event.target)
            setHint((prev) => (sameHint(prev.hovered, next) ? prev : { ...prev, hovered: next }))
          }}
          onMouseLeave={() => setHint((prev) => (prev.hovered === null ? prev : { ...prev, hovered: null }))}
          // A pointer press leaves keyboard mode, including clicking the already-focused button.
          onPointerDown={() => setHint((prev) => (prev.focused === null ? prev : { ...prev, focused: null }))}
          onFocus={(event) => {
            const next = flowToolHintOf(event.target)
            if (next === null) return
            const button = event.target instanceof Element ? event.target.closest('button[data-tip]') : null
            let visible = true
            try { visible = button?.matches(':focus-visible') ?? false } catch { visible = true }
            if (visible) setHint((prev) => (sameHint(prev.focused, next) ? prev : { ...prev, focused: next }))
          }}
          onBlur={(event) => {
            if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
            setHint((prev) => (prev.focused === null ? prev : { ...prev, focused: null }))
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setHint((prev) => (prev.focused === null ? prev : { ...prev, focused: null }))
          }}
        >
          <IconButton
            label={recording ? 'Stop recording' : 'Record: click blocks on the canvas, in order, to add steps'}
            tip={recording ? 'Stop recording' : 'Record steps'}
            pressed={recording}
            onClick={() => (recording ? void stopRecording() : useUi.getState().setRecording(true))}
          >
            <Circle size={16} fill={recording ? 'currentColor' : 'none'} />
          </IconButton>
          {!away && (
            <>
              <IconButton label="Present this scenario" tip="Present scenario" disabled={steps.length === 0} onClick={() => present(flow.id)}>
                <Play size={16} />
              </IconButton>
              {/* The sequence is read from the steps each time the sheet opens, so it cannot disagree with them (spec 12). */}
              <IconButton label="Show as a sequence" tip="Show sequence" disabled={steps.length === 0} onClick={() => useUi.getState().setSequencing(true)}>
                <Rows3 size={16} />
              </IconButton>
              <IconButton label="Make a variant: the same steps, then a different ending" tip="Make a variant" onClick={branch}>
                <GitBranch size={16} />
              </IconButton>
              <IconButton label="Make a copy of this scenario" tip="Duplicate scenario" onClick={() => duplicateFlow(flow.id)}>
                <CopyPlus size={16} />
              </IconButton>
              <IconButton label="Delete this scenario. The diagram is not changed." tip="Delete scenario" onClick={() => removeFlow(flow.id)}>
                <Trash2 size={16} />
              </IconButton>
            </>
          )}
        </span>
        {!away && (
          <div className="flows__actions">
            {/* Visual hint mirrors each icon's short tip in the empty space left of Copy context without obscuring controls. */}
            <span className="flows__hint" aria-hidden="true">{activeHint}</span>
            {/* A visible word separates clipboard context from duplicating a scenario (#1362), reusing #977's CopyAgentContext words mode. */}
            <CopyAgentContext
              words="Copy context"
              gather={async () => {
                const current = await currentAgentContext(model)
                return current ? current.context.flowAgentContext(model, useDiagram.getState().packs, flow.id, current.above, openId) : null
              }}
            />
          </div>
        )}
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

      {/* While recording inside another diagram the store edits that diagram, and this scenario belongs to the one at home. */}
      {!away && <ExternalLinksSection target={{ kind: 'flow', id: flow.id }} />}
    </section>
  )
}
