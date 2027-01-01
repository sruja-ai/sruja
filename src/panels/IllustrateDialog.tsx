import { useEffect, useMemo, useRef, useState } from 'react'
import { Download, RotateCcw } from 'lucide-react'
import { illustrateDiagram, visibleBlocks } from '../io/illustrate/diagram.ts'
import { illustrateRetries } from '../io/illustrate/retries.ts'
import { fileStem, downloadBlob } from '../io/importExport.ts'
import { retryBound } from '../rules/types.ts'
import { useDiagram } from '../state/store.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'
import './illustrate.css'

/** Keep SVGs in the browser's image context. Never insert user content into the editor DOM. */
function Preview({ svg, alt }: { svg: string; alt: string }) {
  const image = useRef<HTMLImageElement>(null)
  const [loadError, setLoadError] = useState(false)
  useEffect(() => {
    const src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
    if (image.current) image.current.src = src
    return () => URL.revokeObjectURL(src)
  }, [svg])
  if (loadError) return <p role="alert">The preview could not load. Try another view or reopen Illustrate.</p>
  return <img className="illustration__image" alt={alt} ref={image} onError={() => setLoadError(true)} />
}

export function IllustrateDialog() {
  const model = useDiagram((s) => s.model)
  const packs = useDiagram((s) => s.packs)
  const findings = useDiagram((s) => s.findings)
  const home = useDiagrams((s) => s.id)
  const name = useDiagrams((s) => s.name)
  const target = useUi((s) => s.illustration?.target)
  const retries = useMemo(() => findings.filter((f) => f[retryBound]), [findings])
  const names = useMemo(() => new Map(model.nodes.map((node) => [node.id, node.name])), [model])
  const [choice, setChoice] = useState(() =>
    target !== undefined ? 'retry:' + target : retries.length ? 'retry:' + retries[0]!.targetId : 'map',
  )
  const [moving, setMoving] = useState(true)
  const [replay, setReplay] = useState(0)
  const [error, setError] = useState(false)
  const finding = retries.find((f) => 'retry:' + f.targetId === choice)
  const flow = model.flows?.find((f) => 'flow:' + f.id === choice)
  const result = useMemo(() => {
    if (finding) return illustrateRetries(model, packs, finding, moving)
    if (choice === 'map' || flow) return illustrateDiagram(model, home, name, flow, moving)
  }, [model, home, name, packs, choice, finding, flow, moving])
  const close = () => useUi.getState().setExporting(false)
  const download = () => {
    if (!result) return
    try {
      downloadBlob(new Blob([result.svg], { type: 'image/svg+xml' }), fileStem(name) + '-illustration.svg')
      setError(false)
    } catch {
      setError(true)
    }
  }
  return (
    <Dialog title="Illustrate" wide onClose={close}>
      {!visibleBlocks(model).length ? (
        <p>Add a block to the diagram to create an isometric illustration.</p>
      ) : (
        <>
          <div className="illustration__controls">
            <label className="illustration__choice">
              <span className="field__label">Show</span>
              <select
                data-first
                name="illustration"
                value={choice}
                className="text-input"
                onChange={(event) => setChoice(event.target.value)}
              >
                <option value="map">Whole diagram</option>
                {retries.map((f) => {
                  const edge = model.edges.find((e) => e.id === f.targetId)
                  return (
                    <option key={f.targetId} value={'retry:' + f.targetId}>
                      Stacked retries · {names.get(edge?.from ?? '')} → {names.get(edge?.to ?? '')}
                    </option>
                  )
                })}
                {model.flows
                  ?.filter((f) => f.steps.length || f.base)
                  .map((f) => (
                    <option key={f.id} value={'flow:' + f.id}>
                      Scenario · {f.name}
                    </option>
                  ))}
              </select>
            </label>
            <div className="segmented" role="group" aria-label="Playback">
              {[true, false].map((on) => (
                <button
                  key={String(on)}
                  type="button"
                  className={'segmented__option' + (moving === on ? ' is-active' : '')}
                  aria-pressed={moving === on}
                  onClick={() => setMoving(on)}
                >
                  {on ? 'Animated' : 'Still'}
                </button>
              ))}
            </div>
          </div>
          {result ? (
            <Preview key={JSON.stringify([choice, moving, replay])} svg={result.svg} alt={result.description} />
          ) : (
            <p role="status">
              {finding
                ? 'This path has no finite retry comparison. Choose Whole diagram.'
                : 'Choose a scenario within this diagram that lasts up to 60 seconds, or select Whole diagram.'}
            </p>
          )}
          <p className="illustration__hint">
            {finding
              ? 'This compares possible requests on one path. Your diagram stays unchanged.'
              : flow
                ? 'Shows the blocks in this scenario. Long captions may be shortened.'
                : 'Shows blocks and connections. Notes and group boundaries are omitted.'}
          </p>
          <div className="illustration__actions">
            {result && result.seconds > 0 && (
              <button type="button" className="button" onClick={() => setReplay((i) => i + 1)}>
                <RotateCcw size={16} aria-hidden="true" />
                Replay · {Math.ceil(result.seconds)}s
              </button>
            )}
            <button className="button button--primary" type="button" disabled={!result} onClick={download}>
              <Download size={16} aria-hidden="true" />
              Download SVG
            </button>
          </div>
          {error && <p role="alert">Could not save the SVG. Check browser permissions and try again.</p>}
        </>
      )}
    </Dialog>
  )
}
