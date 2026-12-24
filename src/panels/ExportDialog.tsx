import { Check, Copy, Download } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { coloursOf, exportDiagram } from '../io/exportFile.ts'
import type { ExportFormat, ExportLook } from '../io/exportFile.ts'
import { mermaidOf, svgOf } from '../io/exports.ts'
import { copyText } from '../io/systemClipboard.ts'
import { useDiagram } from '../state/store.ts'
import { diagramsKept, useDiagrams } from '../state/diagrams.ts'
import type { StoredDiagram } from '../io/storage.ts'
import { resolvedTheme, systemPrefersDark } from '../state/theme.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'

/**
 * The sheet for keeping the diagram as something other than its file: a picture, or Mermaid text.
 * It shows what comes out before anything is saved: the text itself, or the drawing the picture is
 * made from. What is said about a copy is said here, where the person is looking, and not in a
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

const LOOKS: readonly { value: ExportLook; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'transparent', label: 'Transparent' },
]

const SCALES = [1, 2, 3]

function ExportForm() {
  const model = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const name = useDiagrams((state) => state.name)
  const [format, setFormat] = useState<ExportFormat>('svg')
  // The picture starts in the theme the app is in.
  const [look, setLook] = useState<ExportLook>(() => (resolvedTheme(useUi.getState().theme, systemPrefersDark()) === 'dark' ? 'dark' : 'light'))
  const [scale, setScale] = useState(2)
  // Whether the picture carries its key. What was chosen last time is kept.
  const [legend, setLegend] = useState(() => useUi.getState().legendInExport)
  const [working, setWorking] = useState(false)
  // What came of the last copy: nothing yet, it worked, or the browser would not allow it.
  const [copying, setCopying] = useState<'idle' | 'copied' | 'refused'>('idle')
  const close = () => useUi.getState().setExporting(false)

  // A look at what comes out, made the way the file is made: the Mermaid text itself, or the drawing that an SVG or a PNG is made from.
  const mermaid = useMemo(() => mermaidOf(model, packs), [model, packs])
  const drawing = useMemo(() => {
    if (model.nodes.length === 0) return null
    const colours = coloursOf(look === 'transparent' ? 'current' : look)
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgOf(model, packs, { look, scale: 1, legend }, colours))}`
  }, [model, packs, look, legend])

  useEffect(() => {
    if (copying !== 'copied') return
    const timer = setTimeout(() => setCopying('idle'), COPIED_FOR)
    return () => clearTimeout(timer)
  }, [copying])

  const download = async () => {
    setWorking(true)
    try {
      // A block with a diagram inside it keeps the mark in the picture (the change, systems).
      const insides = new Set(
        diagramsKept()
          .filter((diagram: StoredDiagram) => diagram.parent?.diagramId === useDiagrams.getState().id)
          .map((diagram: StoredDiagram) => diagram.parent!.blockId),
      )
      await exportDiagram(model, packs, format, { look, scale, legend }, name, insides)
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
  const extension = format === 'mermaid' ? 'mmd' : format

  return (
    <Dialog title="Export" onClose={close} wide>
      <div className="export">
        <div className="export__options">
          <div className="field">
            <span className="field__label">Format</span>
            <span className="segmented" role="radiogroup" aria-label="Format">
              {FORMATS.map((option) => (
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
                  : 'A picture made of pixels, ready for a slide or a document.'}
            </span>
          </div>

          {isPicture && (
            <>
              <label className="field">
                <span className="field__label">Background</span>
                <select id="export-background" className="text-input" value={look} onChange={(event) => setLook(event.target.value as ExportLook)}>
                  {LOOKS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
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
