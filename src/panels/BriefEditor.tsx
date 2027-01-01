import { blankScene, focusPatch } from '../model/brief.ts'
import { focusLabel, linkWarning, outlineOf } from '../model/briefOutline.ts'
import { isNote } from '../model/notes.ts'
import { briefTimeline, EXPORT_MAX_MS } from '../model/scenarioTimeline.ts'
import { SCENE_PURPOSES } from '../model/types.ts'
import type { Flow, Model, Scene, Step } from '../model/types.ts'
import { narrowWindow } from '../state/layout.ts'
import { present } from '../state/playback.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { useDraft } from './useDraft.ts'

function Words({ label, value, save, multiline }: { label: string; value: string; save: (text: string) => void; multiline?: boolean }) {
  const { draft, setDraft, changed } = useDraft(value)
  const props = {
    'aria-label': label, className: 'text-input', value: draft,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft(event.target.value),
    onBlur: () => {
      if (!changed) return
      if (label === 'Brief name') setDraft(draft.trim() || value)
      save(draft)
    },
    onKeyDown: (event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (event.key === 'Escape') { event.stopPropagation(); setDraft(value) }
      if (!multiline && event.key === 'Enter') event.currentTarget.blur()
    },
  }
  return <label className="field"><span className="field__label">{label}</span>{multiline ? <textarea name={label} rows={4} {...props} /> : <input name={label} {...props} />}</label>
}

function Requirement({ model, flow, scene, save }: { model: Model; flow: Flow; scene: Scene; save: (scene: Scene) => void }) {
  const implementations = flow.steps.filter((step) => step.scene?.purpose === 'Implementation')
  const linked = scene.implementations ?? []
  const valid = linked.filter((id) => implementations.some((step) => step.id === id))
  const warning = linkWarning(flow, scene)
  return (
    <fieldset className="flows__editor">
      <legend>Implementation scenes</legend>
      {warning && <p className="form__notice" role="status">{warning}</p>}
      <label className="choice"><input name="brief-open" type="checkbox" checked={!!scene.open} onChange={() => save({ ...scene, open: scene.open ? undefined : true, implementations: [] })} />Open requirement</label>
      {implementations.map((step) => (
        <label className="choice" key={step.id}>
          <input name="brief-link" type="checkbox" checked={linked.includes(step.id)} onChange={() => save({
            ...scene, open: undefined, implementations: valid.includes(step.id) ? valid.filter((id) => id !== step.id) : [...valid, step.id],
          })} />
          <span>{flow.steps.indexOf(step) + 1}. {step.scene?.heading || step.caption || 'Implementation'} · {step.scene?.missingFocus ? 'Missing focus' : focusLabel(model, step) || 'Text only'}</span>
        </label>
      ))}
      {!implementations.length && <p className="panel-hint">Add a scene and choose Implementation.</p>}
    </fieldset>
  )
}

function SceneEditor({ model, flow, step }: { model: Model; flow: Flow; step: Step }) {
  const recording = useUi((state) => state.recording)
  const scene = step.scene!
  const patch = (change: Partial<Step>) => useDiagram.getState().updateStep(flow.id, step.id, change)
  const save = (next: Scene) => {
    if (!next.durationMs) delete next.durationMs
    if (!next.open) delete next.open
    if (!next.missingFocus) delete next.missingFocus
    patch({ scene: next })
  }
  const focus = focusLabel(model, step)
  const duration = useDraft(scene.durationMs ? String(scene.durationMs / 1000) : '')
  return (
    <>
      <label className="field">Purpose
        <select name="brief-purpose" className="text-input" value={scene.purpose} onChange={(event) => {
          const { open: _open, implementations: _links, ...rest } = scene
          save({ ...rest, purpose: event.target.value as Scene['purpose'] })
        }}>
          {SCENE_PURPOSES.map((purpose) => <option key={purpose}>{purpose}</option>)}
        </select>
      </label>
      <Words label="Heading" value={scene.heading} save={(heading) => save({ ...scene, heading })} />
      <Words label="Caption" value={step.caption} multiline save={(caption) => patch({ caption })} />
      {(step.caption.length > 110 || scene.heading.length > 32) && <p role="status" className="form__notice">Long text expands the frame. Shorten it for easier reading on phones.</p>}
      {scene.purpose === 'Requirement' && <Requirement model={model} flow={flow} scene={scene} save={save} />}
      <label className="field">Seconds · 2–60 or blank for automatic
        <input name="brief-duration" type="number" className="text-input" placeholder="Auto" min="2" max="60" step="0.1" value={duration.draft}
          onChange={(event) => duration.setDraft(event.target.value)}
          onBlur={(event) => {
            if (!duration.changed) return
            if (!event.target.validity.valid) return duration.setDraft(scene.durationMs ? String(scene.durationMs / 1000) : '')
            save({ ...scene, durationMs: duration.draft ? Math.round(Number(duration.draft) * 1000) : undefined })
          }} />
      </label>
      <strong>Focus · {focus || 'Text only'}</strong>
      {scene.missingFocus && <p className="form__notice" role="status">Missing focus. Choose a replacement or use text only.</p>}
      <div className="brief-actions">
        <button type="button" className="button" aria-pressed={recording} onClick={() => {
          useUi.getState().setFlow(flow.id)
          useUi.getState().setStep(step.id)
          useUi.getState().setRecording(!recording)
          if (!recording && narrowWindow()) useUi.setState({ panelOpen: false })
        }}>{recording ? 'Finish focus' : 'Pick on canvas'}</button>
        <button type="button" className="button" onClick={() => patch(focusPatch(step))}>Text only</button>
      </div>
      <select name="brief-focus" aria-label="Choose focus" className="text-input" value="" onChange={(event) => {
        const [kind, id] = [event.target.value[0], event.target.value.slice(1)]
        if (kind === 'e') patch(focusPatch(step, undefined, id))
        else {
          const nodes = step.nodes ?? []
          patch(focusPatch(step, nodes.includes(id) ? nodes.filter((node) => node !== id) : [...nodes, id]))
        }
      }}>
        <option value="" disabled>Add or remove blocks, or choose a connection</option>
        {model.nodes.filter((node) => !isNote(node)).map((node) => <option key={node.id} value={'n'+node.id}>{step.nodes?.includes(node.id) ? 'Remove' : 'Add'} {node.name} ({node.id})</option>)}
        {model.edges.map((edge) => <option key={'edge-'+edge.id} value={'e'+edge.id}>{focusLabel(model, { id: '', type: 'message', caption: '', edge: edge.id })} ({edge.id})</option>)}
      </select>
    </>
  )
}

export function BriefEditor({ model, flow }: { model: Model; flow: Flow }) {
  const chosen = useUi((state) => state.stepId)
  const step = flow.steps.find((own) => own.id === chosen) ?? flow.steps[0]
  const index = step ? flow.steps.indexOf(step) : -1
  const { steps, totalMs } = briefTimeline(model, flow)
  const store = useDiagram.getState()
  const choose = (id: string | null) => {
    useUi.getState().setFlow(flow.id)
    useUi.getState().setStep(id)
  }
  return (
    <section className="flows__editor brief" aria-label="Product brief">
      <Words label="Brief name" value={flow.name} save={(name) => store.renameFlow(flow.id, name)} />
      <strong>{totalMs / 1000} s · {steps.length} scenes</strong>
      {totalMs > EXPORT_MAX_MS && <p role="status" className="form__notice">{(totalMs - EXPORT_MAX_MS) / 1000} s over the 60 s limit. Shorten scenes before exporting.</p>}
      <div className="brief-actions">
        <button type="button" className="button button--primary" disabled={!step} onClick={() => present(flow.id, undefined, index)}>{step ? `Preview from ${index + 1}` : 'Preview'}</button>
        <button type="button" className="button" disabled={!step || totalMs > EXPORT_MAX_MS} onClick={() => {
          choose(step!.id)
          useUi.getState().setExporting(true)
        }}>Animated SVG</button>
      </div>
      <ol className="flows__list" aria-label="Scenes">
        {steps.map(({ frame, holdMs, index: at }) => {
          const own = frame.step!
          const scene = own.scene!
          return (
            <li key={own.id}>
              <button type="button" className={step === own ? 'flows__pick is-active' : 'flows__pick'} aria-pressed={step === own} onClick={() => choose(own.id)}>
                <span>{at + 1}. {scene.heading || scene.purpose} · {holdMs / 1000} s</span>
                <span className="flows__pick-detail">{scene.missingFocus ? 'Missing focus' : linkWarning(flow, scene) || focusLabel(model, own) || (own.caption ? 'Text only' : 'Write a caption')}</span>
              </button>
            </li>
          )
        })}
      </ol>
      {step && <strong aria-live="polite">Scene {index + 1} · {step.scene!.purpose}</strong>}
      <div className="brief-actions">
        <button type="button" className="button" onClick={() => choose(store.addStep(flow.id, blankScene('Implementation'), index + 1))}>Add scene</button>
        {step && <>
          <button type="button" className="button" disabled={!index} onClick={() => { choose(step.id); store.moveStep(flow.id, step.id, -1) }}>Move up</button>
          <button type="button" className="button" disabled={index === steps.length - 1} onClick={() => { choose(step.id); store.moveStep(flow.id, step.id, 1) }}>Move down</button>
          <button type="button" className="button" onClick={() => { choose(flow.steps[index + 1]?.id ?? flow.steps[index - 1]?.id ?? null); store.removeStep(flow.id, step.id) }}>Remove scene</button>
        </>}
      </div>
      {step && <SceneEditor key={step.id} model={model} flow={flow} step={step} />}
      <p className="panel-hint">Highlights explain your claims. They do not verify them.</p>
      <details><summary>Plain-text outline</summary><textarea name="brief-outline" className="text-input" aria-label="Plain-text outline" readOnly rows={10} value={outlineOf(model, flow)} /></details>
      <div className="brief-actions">
        <button type="button" className="button" onClick={() => store.duplicateFlow(flow.id)}>Duplicate brief</button>
        <button type="button" className="button" onClick={() => { choose(null); store.removeFlow(flow.id) }}>Delete brief</button>
      </div>
    </section>
  )
}
