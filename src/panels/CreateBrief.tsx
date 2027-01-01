import { useState } from 'react'
import { SCENE_PURPOSES } from '../model/types.ts'
import type { Flow } from '../model/types.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'

export function CreateBrief({ flows, current }: { flows: Flow[]; current?: Flow }) {
  const [source, setSource] = useState(current?.brief ? '' : current?.id ?? '')
  const [prompts, setPrompts] = useState(true)
  const [creating, setCreating] = useState(false)
  const recording = useUi((state) => state.recording)
  if (recording) return null
  if (!creating) return <button type="button" className="link-button" onClick={() => setCreating(true)}>Create product brief</button>
  return (
    <section className="flows__editor" aria-label="Create product brief">
      <label className="field">Start from
        <select name="brief-source" className="text-input" value={source} onChange={(event) => setSource(event.target.value)}>
          <option value="">Current diagram</option>
          {flows.filter((flow) => !flow.brief).map((flow) => <option key={flow.id} value={flow.id}>{flow.name}</option>)}
        </select>
      </label>
      <label className="choice"><input name="brief-prompts" type="checkbox" checked={prompts} onChange={(event) => setPrompts(event.target.checked)} />Include story prompts</label>
      <p className="panel-hint">{SCENE_PURPOSES.join(' · ')}. You can change or remove any scene. The source stays intact.</p>
      <div className="brief-actions">
        <button type="button" className="button button--primary" onClick={() => {
          const id = useDiagram.getState().addBrief(source || undefined, prompts)
          useUi.getState().setFlow(id)
          useUi.getState().setStep(useDiagram.getState().model.flows?.at(-1)?.steps[0]?.id ?? null)
        }}>Create brief</button>
        <button type="button" className="button" onClick={() => setCreating(false)}>Cancel</button>
      </div>
    </section>
  )
}
