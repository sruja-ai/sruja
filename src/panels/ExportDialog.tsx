import { Check, Copy, Download } from 'lucide-react'
import { Suspense, useEffect, useMemo, useState } from 'react'
import { coloursOf, exportDiagram } from '../io/exportFile.ts'
import type { ExportFormat, ExportLook } from '../io/exportFile.ts'
import { mermaidOf, svgOf } from '../io/exports.ts'
import type { ScenarioLook } from '../io/scenarioSvg.ts'
import { stepsOf } from '../model/flows.ts'
import { copyText } from '../io/systemClipboard.ts'
import { useDiagram } from '../state/store.ts'
import { diagramsKept, useDiagrams } from '../state/diagrams.ts'
import type { StoredDiagram } from '../io/storage.ts'
import { resolvedTheme, systemPrefersDark } from '../state/theme.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'
import { downloadFailedWords } from './exportWords.ts'
import { lazyPart } from './lazyPart.ts'

/**
 * The sheet for keeping the diagram as something other than its file: a picture, an animated scenario, or
 * Mermaid text. It shows what comes out before anything is saved: the text itself, or the drawing the
 * picture is made from. What is said about a copy is said here, where the person is looking, and not in a
 * message behind the sheet.
 */

/** How long the Copy button says it has copied. */
const COPIED_FOR = 2000

export function ExportDialog() {
  const open = useUi((state) => state.exporting)
  // Each time it opens, it starts again with the usual choices.
  if (!open) return null
  return <ExportForm />
}

const FORMATS: readonly { value: ExportFormat; label: string }[] = [
  { value: 'svg', label: 'SVG' },
  { value: 'png', label: 'PNG' },
  { value: 'mermaid', label: 'Mermaid' },
]

/** The fourth format, offered beside the others whether or not the diagram has a scenario to play. */
const SCENARIO_FORMAT: { value: ExportFormat; label: string } = { value: 'animated-svg', label: 'Animated SVG' }

const LOOKS: readonly { value: ExportLook; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'transparent', label: 'Transparent' },
]

const SCALES = [1, 2, 3]

// The controls of the animated format are their own fetch: the scenario picker, the notes, the warnings and
// the preview's emitter stay out of the sheet, and arrive only when the format is chosen.
const ExportScenarioControls = lazyPart(() => import('./ExportScenarioControls.tsx').then((module) => ({ default: module.ExportScenarioControls })))

function ExportForm() {
  const model = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const name = useDiagrams((state) => state.name)
  const homeId = useDiagrams.getState().id
  const playable = useMemo(() => (model.flows ?? []).filter((flow) => stepsOf(model, flow).length > 0), [model])
  const ui = useUi.getState()
  const brief = playable.findIndex((flow) => flow.brief && ui.tab === 'flows' && flow.id === ui.flowId)
  const [format, setFormat] = useState<ExportFormat>(brief >= 0 ? 'animated-svg' : 'svg')
  // The picture starts in the theme the app is in.
  const [look, setLook] = useState<ExportLook>(() => (resolvedTheme(useUi.getState().theme, systemPrefersDark()) === 'dark' ? 'dark' : 'light'))
  // How the file is coloured for whoever opens it: by default it follows their own appearance.
  const [scenarioLook, setScenarioLook] = useState<ScenarioLook>('auto')
  // Which scenario the file plays, as its place among those with something to play. Kept while the sheet is open.
  const [scenario, setScenario] = useState(Math.max(0, brief))
  const [scale, setScale] = useState(2)
  // Whether the picture carries its key. What was chosen last time is kept.
  const [legend, setLegend] = useState(() => useUi.getState().legendInExport)
  const [working, setWorking] = useState(false)
  // What came of the last copy: nothing yet, it worked, or the browser would not allow it.
  const [copying, setCopying] = useState<'idle' | 'copied' | 'refused'>('idle')
  // Undefined while loading, null when unavailable, otherwise the preview URL.
  const [scenarioPreview, setScenarioPreview] = useState<string | null | undefined>(undefined)
  // The download of the animated file, handed back by the controls once its preview — and with it the warnings —
  // is on screen. Nothing until then, so the Download button stands closed while they are on their way.
  const [scenarioDownload, setScenarioDownload] = useState<{ download: () => Promise<void> } | null>(null)
  const close = () => useUi.getState().setExporting(false)
  /** Closes the sheet and opens the Flows tab, where a scenario is recorded. Creates nothing. */
  const addScenario = () => {
    const ui = useUi.getState()
    ui.setExporting(false)
    if (!ui.panelOpen) ui.togglePanel()
    ui.setTab('flows')
    // Closed with the keys, the sheet gives the focus back to More, and from there Tab goes through the canvas controls
    // that the open panel covers on a phone. The next frame has the Flows tab drawn, and takes the focus there.
    requestAnimationFrame(() => document.getElementById('tab-flows')?.focus())
  }

  const isScenario = format === 'animated-svg'
  const formats = [...FORMATS, SCENARIO_FORMAT]
  // True when the animated format is chosen and no scenario has a step: nothing can be shown, controlled or saved.
  const nothingToPlay = isScenario && playable.length === 0

  // A look at what comes out, made the way the file is made: the Mermaid text itself, or the drawing that an SVG or a PNG is made from.
  const mermaid = useMemo(() => mermaidOf(model, packs), [model, packs])
  const drawing = useMemo(() => {
    if (isScenario || model.nodes.length === 0) return null
    const colours = coloursOf(look === 'transparent' ? 'current' : look)
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgOf(model, packs, { look, scale: 1, legend }, colours))}`
  }, [model, packs, look, legend, isScenario])

  useEffect(() => {
    if (copying !== 'copied') return
    const timer = setTimeout(() => setCopying('idle'), COPIED_FOR)
    return () => clearTimeout(timer)
  }, [copying])

  const download = async () => {
    // The animated file is saved only through the download the controls handed over, and never once no scenario has a
    // step. That holds for a download handed over before the last step went, which stays with the sheet after the
    // controls unmount.
    const animated = isScenario ? scenarioDownload : null
    if (isScenario && (nothingToPlay || !animated)) return
    setWorking(true)
    try {
      if (animated) {
        await animated.download()
      } else {
        // A block with a diagram inside it keeps the mark in the picture (the change, systems).
        const insides = new Set(
          diagramsKept()
            .filter((diagram: StoredDiagram) => diagram.parent?.diagramId === useDiagrams.getState().id)
            .map((diagram: StoredDiagram) => diagram.parent!.blockId),
        )
        await exportDiagram(model, packs, format, { look, scale, legend }, name, insides)
      }
    } catch {
      // The sheet stays open, so another format is one press away instead of a reopened sheet.
      useUi.getState().toast('error', downloadFailedWords(format))
      setWorking(false)
      return
    }
    setWorking(false)
    close()
  }

  const copy = async () => {
    setCopying((await copyText(mermaid)) ? 'copied' : 'refused')
  }

  const isPicture = format !== 'mermaid'
  const extension = format === 'mermaid' ? 'mmd' : format === 'animated-svg' ? 'svg' : format

  return (
    <Dialog title="Export" onClose={close} wide>
      <div className="export">
        <div className="export__options">
          <div className="field">
            <span className="field__label">Format</span>
            <span className="segmented" role="radiogroup" aria-label="Format">
              {formats.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={option.value === format}
                  className={option.value === format ? 'segmented__option is-active' : 'segmented__option'}
                  onClick={() => setFormat(option.value)}
                >
                  {option.label}
                </button>
              ))}
            </span>
            <span className="field__hint">
              {format === 'mermaid'
                ? 'Text that anything drawing Mermaid can show, such as GitHub or a wiki. Groups are kept; layers are left out.'
                : format === 'svg'
                  ? 'A picture that stays sharp at any size.'
                  : format === 'png'
                    ? 'A picture made of pixels, ready for a slide or a document.'
                    : 'A scenario that plays by itself. For GitHub READMEs, docs and web pages; not for X, LinkedIn or Slack.'}
            </span>
          </div>

          {isPicture && (
            <>
              {isScenario ? (
                nothingToPlay ? (
                  // Nothing to control, so the controls are not mounted and the emitter is never fetched.
                  <>
                    <p className="panel-hint">An animation needs a scenario with at least one step.</p>
                    <button type="button" className="button" onClick={addScenario}>Add a scenario</button>
                  </>
                ) : (
                  // The controls stand here while they load; until then only the marker of their mount shows.
                  <Suspense fallback={<span data-scenario-controls="" hidden />}>
                    <ExportScenarioControls
                      model={model}
                      homeId={homeId}
                      packs={packs}
                      playable={playable}
                      scenario={scenario}
                      onScenarioChange={setScenario}
                      scenarioLook={scenarioLook}
                      onScenarioLookChange={setScenarioLook}
                      scale={scale}
                      legend={legend}
                      name={name}
                      onPreview={setScenarioPreview}
                      onDownloadChange={setScenarioDownload}
                    />
                  </Suspense>
                )
              ) : (
                <label className="field">
                  <span className="field__label">Background</span>
                  <select
                    id="export-background"
                    className="text-input"
                    value={look}
                    onChange={(event) => setLook(event.target.value as ExportLook)}
                  >
                    {LOOKS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="field">
                <span className="field__label">Scale</span>
                <select id="export-scale" className="text-input" value={scale} onChange={(event) => setScale(Number(event.target.value))}>
                  {SCALES.map((option) => (
                    <option key={option} value={option}>
                      {option}×
                    </option>
                  ))}
                </select>
                <span className="field__hint">{format === 'png' ? 'Larger stays sharp on a projector. 2× is usually enough.' : 'The size the picture opens at. It can be resized later.'}</span>
              </label>
              {!(isScenario && playable[scenario]?.brief) && <label className="choice">
                <input
                  id="export-legend"
                  type="checkbox"
                  checked={legend}
                  onChange={(event) => {
                    setLegend(event.target.checked)
                    useUi.getState().setLegendInExport(event.target.checked)
                  }}
                />
                <span>Legend: what each colour stands for, under the picture.</span>
              </label>}
            </>
          )}
        </div>

        {!isPicture ? (
          <pre className="export__code" tabIndex={0} aria-label="The Mermaid text">
            {mermaid}
          </pre>
        ) : nothingToPlay ? (
          // No scenario has a step, so nothing is on its way and no place is kept for a preview.
          null
        ) : isScenario ? (
          scenarioPreview === null ? null : scenarioPreview ? (
            <figure className="export__preview">
              <div className="export__picture">
                <img src={scenarioPreview} alt="Preview of the scenario as it will be saved" />
              </div>
              <figcaption className="export__caption">The scenario as it will play.</figcaption>
            </figure>
          ) : (
            // The picture is asked for as its own fetch. Its room is kept, and says so, until the picture
            // arrives, so the sheet neither collapses and jumps back nor shows nothing where it will be.
            <div className="export__preview" role="status">
              <div className="export__picture export__picture--waiting">Making the preview…</div>
            </div>
          )
        ) : drawing ? (
          // The drawing stands on checks when nothing is painted behind it, so clear space can be told from white.
          <figure className={look === 'transparent' ? 'export__preview export__preview--transparent' : 'export__preview'}>
            <div className="export__picture">
              <img src={drawing} alt="Preview of the picture as it will be saved" />
            </div>
            <figcaption className="export__caption">
              {format === 'png' ? `Saved as pixels at ${scale}×. This is the same drawing.` : 'The picture as it will be saved.'}
              {look === 'transparent' && ' The checks stand for clear space.'}
            </figcaption>
          </figure>
        ) : (
          <p className="panel-hint">There is nothing to draw yet. Add a block first.</p>
        )}

        <div className="dialog__actions">
          {!isPicture && (
            <>
              <button type="button" className="button" onClick={() => void copy()}>
                {copying === 'copied' ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                {copying === 'copied' ? 'Copied' : 'Copy'}
              </button>
              {/* Read out as it changes, so the result of the copy is known without looking for it. */}
              <span className={copying === 'refused' ? 'export__note is-warning' : 'export__note'} role="status">
                {copying === 'copied' && 'The text is on the clipboard. Paste it anywhere that draws Mermaid.'}
                {copying === 'refused' && 'The browser would not let the text be copied. Select it in the box and copy it yourself, or download the file.'}
              </span>
            </>
          )}
          <span className="dialog__spacer" />
          <button type="button" className="button button--quiet" onClick={close}>
            Cancel
          </button>
          <button type="button" className="button button--primary" disabled={working || (isScenario && (nothingToPlay || !scenarioDownload))} onClick={() => void download()}>
            <Download size={14} aria-hidden="true" />
            {working ? 'Making it…' : `Download .${extension}`}
          </button>
        </div>
      </div>
    </Dialog>
  )
}
