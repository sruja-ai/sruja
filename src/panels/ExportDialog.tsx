import { Check, Copy, Download } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { coloursOf, exportDiagram, exportScenarioSvg } from '../io/exportFile.ts'
import type { ExportFormat, ExportLook } from '../io/exportFile.ts'
import { mermaidOf, svgOf } from '../io/exports.ts'
import type { ScenarioLook } from '../io/scenarioSvg.ts'
import { stepsOf } from '../model/flows.ts'
import { EXPORT_MAX_MS, PLAYER_HOLD_FLOOR_MS, timelineOf } from '../model/scenarioTimeline.ts'
import type { ScenarioTimeline } from '../model/scenarioTimeline.ts'
import { copyText } from '../io/systemClipboard.ts'
import { useDiagram } from '../state/store.ts'
import { diagramsKept, useDiagrams } from '../state/diagrams.ts'
import type { StoredDiagram } from '../io/storage.ts'
import { prefersReducedMotion } from '../state/playback.ts'
import { resolvedTheme, systemPrefersDark } from '../state/theme.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'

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

/** The fourth format, offered beside the others when a scenario of the diagram has something to play. */
const SCENARIO_FORMAT: { value: ExportFormat; label: string } = { value: 'animated-svg', label: 'Animated SVG' }

const LOOKS: readonly { value: ExportLook; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'transparent', label: 'Transparent' },
]

/** The looks of a file that plays by itself: it can be drawn for the viewer's own appearance, and it is never clear. */
const SCENARIO_LOOKS: readonly { value: ScenarioLook; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'auto', label: 'Auto' },
]

const SCALES = [1, 2, 3]

/** What the timeline of the chosen scenario says worth telling, before anything is saved: the steps another diagram plays, and a scenario the minute of the file trims. */
function warningsOf(timeline: ScenarioTimeline): string[] {
  const said: string[] = []
  if (timeline.elsewhere > 0) {
    said.push(
      timeline.elsewhere === 1
        ? '1 step happens in another diagram and is shown as words.'
        : `${timeline.elsewhere} steps happen in another diagram and are shown as words.`,
    )
  }
  if (timeline.trimmed) said.push(`Long scenario: the file shows the first ${timeline.trimmed.kept} of ${timeline.trimmed.total} steps (60 s).`)
  return said
}

function ExportForm() {
  const model = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const name = useDiagrams((state) => state.name)
  const homeId = useDiagrams.getState().id
  const [format, setFormat] = useState<ExportFormat>('svg')
  // The picture starts in the theme the app is in.
  const [look, setLook] = useState<ExportLook>(() => (resolvedTheme(useUi.getState().theme, systemPrefersDark()) === 'dark' ? 'dark' : 'light'))
  // How the file is coloured for whoever opens it: by default it follows their own appearance.
  const [scenarioLook, setScenarioLook] = useState<ScenarioLook>('auto')
  // Which scenario the file plays, as its place among those with something to play. Kept while the sheet is open.
  const [scenario, setScenario] = useState(0)
  const [scale, setScale] = useState(2)
  // Whether the picture carries its key. What was chosen last time is kept.
  const [legend, setLegend] = useState(() => useUi.getState().legendInExport)
  const [working, setWorking] = useState(false)
  // What came of the last copy: nothing yet, it worked, or the browser would not allow it.
  const [copying, setCopying] = useState<'idle' | 'copied' | 'refused'>('idle')
  const close = () => useUi.getState().setExporting(false)

  // A scenario is offered only where one has something to play.
  const playable = useMemo(() => (model.flows ?? []).filter((flow) => stepsOf(model, flow).length > 0), [model])
  const flow = playable[Math.min(scenario, playable.length - 1)]
  const isScenario = format === 'animated-svg'
  const formats = playable.length > 0 ? [...FORMATS, SCENARIO_FORMAT] : FORMATS
  const reducedMotion = prefersReducedMotion()

  // A look at what comes out, made the way the file is made: the Mermaid text itself, or the drawing that an SVG or a PNG is made from.
  const mermaid = useMemo(() => mermaidOf(model, packs), [model, packs])
  const drawing = useMemo(() => {
    if (isScenario || model.nodes.length === 0) return null
    const colours = coloursOf(look === 'transparent' ? 'current' : look)
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgOf(model, packs, { look, scale: 1, legend }, colours))}`
  }, [model, packs, look, legend, isScenario])
  // The scenario on the clock the file keeps, or its still where the reader has asked for less motion. The
  // emitter is fetched for this format alone, so the rest of the sheet never carries it.
  const [scenarioPreview, setScenarioPreview] = useState<string | null>(null)
  useEffect(() => {
    if (!isScenario || flow === undefined) return
    let live = true
    void import('../io/scenarioSvg.ts').then(({ scenarioStillSvgOf, scenarioSvgOf }) => {
      if (!live) return
      const colours = coloursOf(scenarioLook === 'dark' ? 'dark' : 'light')
      const dark = scenarioLook === 'auto' ? coloursOf('dark') : null
      const svg = reducedMotion
        ? scenarioStillSvgOf(model, homeId, packs, flow, { look: scenarioLook, scale: 1, legend }, colours, dark)
        : scenarioSvgOf(model, homeId, packs, flow, { look: scenarioLook, scale: 1, legend, floorMs: PLAYER_HOLD_FLOOR_MS, maxMs: EXPORT_MAX_MS }, colours, dark)
      setScenarioPreview(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`)
    })
    return () => {
      live = false
    }
  }, [isScenario, flow, model, homeId, packs, scenarioLook, legend, reducedMotion])
  const warnings = useMemo(
    () => (isScenario && flow !== undefined ? warningsOf(timelineOf(model, homeId, flow, { floorMs: PLAYER_HOLD_FLOOR_MS, maxMs: EXPORT_MAX_MS, finalHoldMs: 0 })) : []),
    [isScenario, flow, model, homeId],
  )

  useEffect(() => {
    if (copying !== 'copied') return
    const timer = setTimeout(() => setCopying('idle'), COPIED_FOR)
    return () => clearTimeout(timer)
  }, [copying])

  const download = async () => {
    setWorking(true)
    try {
      if (isScenario && flow !== undefined) {
        await exportScenarioSvg(model, homeId, packs, flow, { look: scenarioLook, scale, legend }, name)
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
      useUi.getState().toast('error', 'The picture could not be made. An SVG or Mermaid may still work.')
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
              {isScenario && flow !== undefined && (
                <label className="field">
                  <span className="field__label">Scenario</span>
                  <select id="export-scenario" className="text-input" value={Math.min(scenario, playable.length - 1)} onChange={(event) => setScenario(Number(event.target.value))}>
                    {playable.map((own, index) => (
                      <option key={own.id} value={index}>
                        {own.name}
                      </option>
                    ))}
                  </select>
                  {warnings.map((words) => (
                    <span key={words} className="field__hint">
                      {words}
                    </span>
                  ))}
                </label>
              )}
              <label className="field">
                <span className="field__label">Background</span>
                <select
                  id="export-background"
                  className="text-input"
                  value={isScenario ? scenarioLook : look}
                  onChange={(event) => (isScenario ? setScenarioLook(event.target.value as ScenarioLook) : setLook(event.target.value as ExportLook))}
                >
                  {(isScenario ? SCENARIO_LOOKS : LOOKS).map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                {isScenario && scenarioLook === 'auto' && (
                  <span className="field__hint">Auto follows the viewer's system appearance, not the web page's own theme.</span>
                )}
              </label>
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
              <label className="choice">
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
              </label>
            </>
          )}
        </div>

        {!isPicture ? (
          <pre className="export__code" tabIndex={0} aria-label="The Mermaid text">
            {mermaid}
          </pre>
        ) : isScenario ? (
          scenarioPreview && (
            <>
              <figure className="export__preview">
                <div className="export__picture">
                  <img src={scenarioPreview} alt="Preview of the scenario as it will be saved" />
                </div>
                <figcaption className="export__caption">The scenario as it will play.</figcaption>
              </figure>
              <p className="panel-hint">A viewer who has turned on reduced motion may still see it move when it is shown as an image; a page can inline the SVG to respect it.</p>
            </>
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
          <button type="button" className="button" onClick={close}>
            Cancel
          </button>
          <button type="button" className="button button--primary" disabled={working} onClick={() => void download()}>
            <Download size={14} aria-hidden="true" />
            {working ? 'Making it…' : `Download .${extension}`}
          </button>
        </div>
      </div>
    </Dialog>
  )
}
