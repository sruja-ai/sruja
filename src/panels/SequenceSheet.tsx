import { Check, Copy, Download } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { exportSequence, coloursOf } from '../io/exportFile.ts'
import type { ExportFormat, ExportLook } from '../io/exportFile.ts'
import { mermaidSequenceOf, sequenceSvgOf } from '../io/sequence.ts'
import { openFlowOf } from '../state/playback.ts'
import { copyText } from '../io/systemClipboard.ts'
import { useDiagram } from '../state/store.ts'
import { diagramsWithLive, useDiagrams, useDiagramsKept } from '../state/diagrams.ts'
import type { SequenceScope } from '../model/sequence.ts'
import { resolvedTheme, systemPrefersDark } from '../state/theme.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'

/**
 * A scenario drawn as lifelines, read from the Flows tab (spec 12). Nothing here is written to the
 * file: the sequence is read from the scenario again each time the sheet is opened, so it cannot
 * disagree with it. The talk stays on the canvas — the sheet is for looking and for keeping.
 */

/** How long the Copy button says it has copied. */
const COPIED_FOR = 2000

export function SequenceSheet() {
  const open = useUi((state) => state.sequencing)
  if (!open) return null
  return <SequenceForm />
}

function SequenceForm() {
  const model = useDiagram((state) => state.model)
  const flowId = useUi((state) => state.flowId)
  const openId = useDiagrams((state) => state.id)
  const name = useDiagrams((state) => state.name)
  const listing = useDiagrams((state) => state.listing)
  // The scenario open in the Flows tab, by the same rule that tab opens one by, so the sheet never shows another.
  const flow = openFlowOf(model, flowId)
  const keptDiagrams = useDiagramsKept()
  const kept = useMemo(() => (openId === '' ? [] : diagramsWithLive(openId, model, keptDiagrams, name)), [openId, model, keptDiagrams, name])
  const scope = useMemo<SequenceScope | undefined>(
    () => (openId === '' ? undefined : { homeId: openId, diagrams: new Map(kept.map((own) => [own.id, own.model])) }),
    [openId, kept],
  )
  // What each block and each diagram a step goes into is called, in the words of this drawing.
  const names = useMemo(
    () => ({
      block: (id: string, diagramId?: string) => {
        const target = diagramId !== undefined ? kept.find((own) => own.id === diagramId)?.model : model
        return target?.nodes.find((node) => node.id === id)?.name ?? model.nodes.find((node) => node.id === id)?.name ?? id
      },
      diagram: (id: string) => kept.find((own) => own.id === id)?.name ?? listing.find((own) => own.id === id)?.name ?? 'Another diagram',
    }),
    [model, kept, listing],
  )
  // The picture starts in the theme the app is in.
  const [look] = useState<ExportLook>(() => (resolvedTheme(useUi.getState().theme, systemPrefersDark()) === 'dark' ? 'dark' : 'light'))
  const [working, setWorking] = useState(false)
  const source = useRef<HTMLDetailsElement>(null)
  const [copying, setCopying] = useState<'idle' | 'copied' | 'refused'>('idle')
  const close = () => useUi.getState().setSequencing(false)

  const mermaid = useMemo(() => (flow ? mermaidSequenceOf(model, flow, names, scope) : ''), [model, flow, names, scope])
  const picture = useMemo(() => {
    if (!flow || flow.steps.length === 0) return null
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sequenceSvgOf(model, flow, { look, scale: 1, names, ...(scope ? { scope } : {}) }, coloursOf('current')))}`
  }, [model, flow, names, scope, look])

  useEffect(() => {
    if (copying !== 'copied') return
    const timer = setTimeout(() => setCopying('idle'), COPIED_FOR)
    return () => clearTimeout(timer)
  }, [copying])

  const keep = async (format: ExportFormat) => {
    if (!flow) return
    setWorking(true)
    try {
      await exportSequence(model, flow, format, { look, scale: 2 }, `${name} - ${flow.name}`, names, scope)
    } catch {
      useUi.getState().toast('error', 'The sequence could not be kept. The Mermaid text may still be copied.')
    }
    setWorking(false)
  }

  const copy = async () => {
    const copied = await copyText(mermaid)
    if (!copied && source.current) source.current.open = true
    setCopying(copied ? 'copied' : 'refused')
  }

  return (
    <Dialog title={flow ? `Sequence — ${flow.name}` : 'Sequence'} onClose={close} wide>
      {!flow ? (
        <p className="dialog__text">There is no scenario open. Choose one on the Flows tab, and show it here.</p>
      ) : flow.steps.length === 0 ? (
        <p className="dialog__text">Nothing recorded yet. Record the scenario's steps, and show it here as a sequence.</p>
      ) : (
        <div className="sequence">
          <figure className="sequence__picture">
            <img src={picture ?? ''} alt={`The scenario "${flow.name}" drawn as lifelines`} />
          </figure>
          <details className="dialog__details" ref={source}>
            <summary>Mermaid source</summary>
            <pre className="export__code" tabIndex={0} aria-label="The Mermaid text of the sequence">
              {mermaid}
            </pre>
          </details>
          <div className="dialog__actions">
            <button type="button" className="button button--primary" onClick={() => void copy()}>
              {copying === 'copied' ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
              {copying === 'copied' ? 'Copied' : 'Copy Mermaid'}
            </button>
            <span className={copying === 'refused' ? 'export__note is-warning' : 'export__note'} role="status">
              {copying === 'copied' && 'The text is on the clipboard. Paste it anywhere that draws Mermaid.'}
              {copying === 'refused' && 'The browser would not let the text be copied. Select it in the box and copy it yourself, or download the file.'}
            </span>
            <span className="dialog__spacer" />
            <button type="button" className="button" disabled={working} onClick={() => void keep('mermaid')}>
              <Download size={14} aria-hidden="true" />
              Download .mmd
            </button>
            <button type="button" className="button" disabled={working} onClick={() => void keep('svg')}>
              <Download size={14} aria-hidden="true" />
              Download .svg
            </button>
            <button type="button" className="button" disabled={working} onClick={() => void keep('png')}>
              <Download size={14} aria-hidden="true" />
              Download .png
            </button>
          </div>
        </div>
      )}
    </Dialog>
  )
}
