import { useEffect, useState } from 'react'
import { outlineOf } from '../model/briefOutline.ts'
import { useUi } from '../state/ui.ts'
import { coloursOf } from '../io/exportFile.ts'
import { exportScenarioSvg } from '../io/exportScenario.ts'
import type { Flow, Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import type { ScenarioLook } from '../io/scenarioSvg.ts'

/**
 * The scenario controls of the Export sheet: the picker, the notes, the warnings and the animated preview
 * are fetched only when the Animated SVG format is chosen, so the rest of the sheet never carries them.
 * They hand the preview picture back to the sheet's own <img>, and its download to the sheet's own
 * Download button, which stands closed until the picture — and with it the warnings — is on screen.
 * Both go when the choices they were made for move, when the fetch goes without result, or when no
 * scenario remains.
 */

/** Whether the reader has asked for less motion, read from the browser the way the player reads it. */
const reducedMotionNow = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** The looks of a file that plays by itself: it can be drawn for the viewer's own appearance, and it is never clear. */
const SCENARIO_LOOKS: readonly { value: ScenarioLook; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'auto', label: 'Auto' },
]

/** The address of a picture made of the drawing itself, the way the sheet shows what comes out. */
const previewUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`

export type ExportScenarioControlsProps = {
  model: Model
  homeId: string
  packs: readonly PackManifest[]
  playable: readonly Flow[]
  scenario: number
  onScenarioChange: (next: number) => void
  scenarioLook: ScenarioLook
  onScenarioLookChange: (next: ScenarioLook) => void
  scale: number
  legend: boolean
  name?: string
  /** Undefined while loading, null if unavailable, otherwise the preview URL. */
  onPreview: (url: string | null | undefined) => void
  /** Hands the download of the animated file to the sheet's button, or takes it back while nothing is on screen. */
  onDownloadChange: (handed: { download: () => Promise<void> } | null) => void
}

export function ExportScenarioControls({ model, homeId, packs, playable, scenario, onScenarioChange, scenarioLook, onScenarioLookChange, scale, legend, name, onPreview, onDownloadChange }: ExportScenarioControlsProps) {
  // Which scenario the file plays, as its place among those with something to play.
  const flow = playable[Math.min(scenario, playable.length - 1)]
  // The wish can change while the sheet is open, so the browser is asked once and then followed, rather than
  // asked at every draw: a sheet left open over a change of the setting would otherwise keep the old answer.
  const [reducedMotion, setReducedMotion] = useState(reducedMotionNow)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const follow = (): void => setReducedMotion(query.matches)
    query.addEventListener('change', follow)
    return () => query.removeEventListener('change', follow)
  }, [])
  // The outcome of the last fetch of the emitter, with the choices it was fetched for. The choices on the
  // sheet stand for nothing while the fetch for them is still on its way: an older picture does not show,
  // and an older "could not be loaded" does not stay.
  const [brought, setBrought] = useState<{ inputs: unknown[]; outcome: { url: string; warnings: string[] } | null } | null>(null)
  const inputs = [flow, model, homeId, packs, scenarioLook, scale, legend, reducedMotion]
  const settled = brought !== null && brought.inputs.length === inputs.length && brought.inputs.every((own, at) => Object.is(own, inputs[at]))
  const preview = settled ? brought.outcome : null
  const loadError = settled && brought.outcome === null
  const warnings = preview?.warnings ?? []

  // The picture on the sheet belongs to the choices it was drawn for. When they move, or when no scenario
  // remains, the sheet's old picture goes at once, before anything new is asked for.
  useEffect(() => {
    onPreview(flow === undefined ? null : undefined)
  }, [flow, model, homeId, packs, scenarioLook, scale, legend, reducedMotion, onPreview])

  // The emitter is fetched for this format alone, so the rest of the sheet never carries it, and the picture and
  // its warnings arrive together when it does. The download is handed to the sheet only then, so nothing is saved
  // before the warnings are on screen; while the emitter is on its way, or when it does not arrive, the sheet
  // holds nothing to save and says so.
  useEffect(() => {
    if (flow === undefined) {
      // No scenario to show or save: nothing is handed to the sheet's button, so it stands closed.
      onDownloadChange(null)
      return
    }
    // The choices the fetch is made for, held beside its outcome, so the sheet can tell an older outcome from
    // the choices now on it.
    const choices = [flow, model, homeId, packs, scenarioLook, scale, legend, reducedMotion]
    let live = true
    onDownloadChange(null)
    void import('../io/scenarioSvg.ts')
      .then(({ scenarioPreviewOf }) => {
        if (!live) return
        const colours = coloursOf(scenarioLook === 'dark' ? 'dark' : 'light')
        const dark = scenarioLook === 'auto' ? coloursOf('dark') : null
        const { svg, warnings: found } = scenarioPreviewOf(model, homeId, packs, flow, { look: scenarioLook, scale: flow.brief ? scale : 1, legend }, colours, dark, reducedMotion)
        const url = svg ? previewUrl(svg) : ''
        setBrought({ inputs: choices, outcome: { url, warnings: found } })
        if (!svg) return onPreview(null)
        onPreview(url)
        onDownloadChange({ download: () => exportScenarioSvg(model, homeId, packs, flow, { look: scenarioLook, scale, legend }, name) })
      })
      .catch(() => {
        // The picture goes and the download stays closed; the sheet says the fetch went without result.
        if (!live) return
        setBrought({ inputs: choices, outcome: null })
        onPreview(null)
        onDownloadChange(null)
      })
    return () => {
      live = false
    }
  }, [flow, model, homeId, packs, scenarioLook, scale, legend, reducedMotion, name, onPreview, onDownloadChange])

  return (
    <>
      {flow !== undefined && (
        <label className="field">
          <span className="field__label">Scenario</span>
          <select id="export-scenario" className="text-input" value={Math.min(scenario, playable.length - 1)} onChange={(event) => onScenarioChange(Number(event.target.value))}>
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
      {flow?.brief && <>
        {preview?.url === '' && <button type="button" className="button" onClick={() => {
          const ui = useUi.getState()
          ui.setExporting(false)
          ui.setFlow(flow.id)
          ui.setTab('flows')
          useUi.setState({ panelOpen: true })
        }}>Edit scenes</button>}
        {reducedMotion && <p className="panel-hint">Reduced motion shows the closing scene here. The download includes the full animation.</p>}
        <details><summary>Plain-text outline</summary><textarea name="export-outline" className="text-input" aria-label="Plain-text outline" readOnly value={outlineOf(model, flow)} /></details>
      </>}
      {loadError && (
        <p className="panel-hint" role="status">The preview could not be loaded. Check the connection and choose the scenario again.</p>
      )}
      <label className="field">
        <span className="field__label">Background</span>
        <select id="export-background" className="text-input" value={scenarioLook} onChange={(event) => onScenarioLookChange(event.target.value as ScenarioLook)}>
          {SCENARIO_LOOKS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        {scenarioLook === 'auto' && (
          <span className="field__hint">Auto follows the viewer's system appearance, not the web page's own theme.</span>
        )}
      </label>
      <p className="panel-hint">A viewer who has turned on reduced motion may still see it move when it is shown as an image; a page can inline the SVG to respect it.</p>
    </>
  )
}
