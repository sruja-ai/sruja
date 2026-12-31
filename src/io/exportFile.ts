import { GROUP_KINDS } from '../model/groups.ts'
import type { GroupKind } from '../model/groups.ts'
import { EXPORT_MAX_MS, PLAYER_HOLD_FLOOR_MS } from '../model/scenarioTimeline.ts'
import type { Flow, Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { mermaidOf, svgOf } from './exports.ts'
import type { ExportColours, ExportOptions } from './exports.ts'
import type { SequenceScope } from '../model/sequence.ts'
import type { SequenceNames } from './sequence.ts'
import type { ScenarioLook } from './scenarioSvg.ts'
import { downloadBlob, fileStem } from './importExport.ts'

/*
 * The browser's part of exporting: reading the theme's colours, turning the picture into pixels
 * for a PNG, and handing the result over as a file. What the exports contain is decided in
 * `exports.ts`, which needs nothing from the browser.
 */

export type ExportFormat = 'mermaid' | 'svg' | 'png' | 'animated-svg'
export type ExportLook = ExportOptions['look']

const EXTENSIONS: Record<ExportFormat, string> = { mermaid: 'mmd', svg: 'svg', png: 'png', 'animated-svg': 'svg' }
const TYPES: Record<ExportFormat, string> = { mermaid: 'text/vnd.mermaid', svg: 'image/svg+xml', png: 'image/png', 'animated-svg': 'image/svg+xml' }

/** The longest side a picture may have, so a large diagram at a high scale cannot exhaust the memory. */
const PIXEL_LIMIT = 8192

/** The colours and the lettering of a theme, read from the design tokens. "current" is the theme now in use. */
export function coloursOf(theme: 'light' | 'dark' | 'current'): ExportColours {
  // Where there is no browser to read the tokens from — a page drawn without one, as the tests draw
  // each sheet — the light theme's colours stand in, so a picture is still made.
  if (typeof document === 'undefined') return FALLBACK_COLOURS
  // A hidden element carrying the theme's attribute is enough: the tokens are declared for any element with it.
  const probe = document.createElement('div')
  probe.style.display = 'none'
  if (theme !== 'current') probe.dataset.theme = theme
  document.body.append(probe)
  const style = getComputedStyle(probe)
  const token = (name: string) => style.getPropertyValue(name).trim()
  const colours = {
    canvas: token('--canvas'),
    panel: token('--panel'),
    ink: token('--ink-900'),
    inkSoft: token('--ink-500'),
    linkWords: token('--ink-700'),
    line: token('--line-strong'),
    link: token('--link'),
    accent: token('--accent'),
    accentSoft: token('--accent-soft'),
    font: token('--font-sans'),
    groups: Object.fromEntries(GROUP_KINDS.map((kind) => [kind, token(`--group-${kind}`)])) as Record<GroupKind, string>,
  }
  probe.remove()
  return colours
}

/** The light theme's colours, for a picture drawn where no browser has said what its theme is. */
const FALLBACK_COLOURS: ExportColours = {
  canvas: '#f7f7f5',
  panel: '#ffffff',
  ink: '#1c1c1a',
  inkSoft: '#6b6b66',
  linkWords: '#444440',
  line: '#d0cfcb',
  link: '#0b6a80',
  accent: '#0b6a80',
  accentSoft: '#e6f2f5',
  font: 'system-ui, sans-serif',
  groups: Object.fromEntries(GROUP_KINDS.map((kind) => [kind, '#0d8096'])) as Record<GroupKind, string>,
}

/** Offers the diagram as a file in the format asked for. */
export async function exportDiagram(
  model: Model,
  packs: readonly PackManifest[],
  format: ExportFormat,
  options: ExportOptions,
  name?: string,
  insides?: ReadonlySet<string>,
): Promise<void> {
  if (format === 'animated-svg') throw new Error('An animated SVG is saved by the scenario export, not here.')
  const filename = `${fileStem(name)}.${EXTENSIONS[format]}`

  if (format === 'mermaid') {
    downloadBlob(new Blob([mermaidOf(model, packs)], { type: TYPES.mermaid }), filename)
    return
  }

  // For a PNG the scale is left to the canvas, which draws the picture as large as asked without losing any sharpness.
  // A transparent picture is coloured like the theme now in use, with nothing painted behind it.
  const colours = coloursOf(options.look === 'transparent' ? 'current' : options.look)
  const svg = svgOf(model, packs, { ...options, scale: format === 'png' ? 1 : options.scale }, colours, insides)
  if (format === 'svg') {
    downloadBlob(new Blob([svg], { type: TYPES.svg }), filename)
    return
  }
  downloadBlob(await pngFrom(svg, options.scale), filename)
}

/** Offers a scenario's sequence as a file: the Mermaid text, or the picture of lifelines as an SVG or a PNG. */
export async function exportSequence(
  model: Model,
  flow: Flow,
  format: ExportFormat,
  options: ExportOptions,
  name?: string,
  names?: SequenceNames,
  scope?: SequenceScope,
): Promise<void> {
  // Only the sequence sheet needs this renderer. Keep it out of ordinary export preloading.
  const { mermaidSequenceOf, sequenceSvgOf } = await import('./sequence.ts')
  const filename = `${fileStem(name)}-sequence.${EXTENSIONS[format]}`
  if (format === 'mermaid') {
    downloadBlob(new Blob([mermaidSequenceOf(model, flow, names, scope)], { type: TYPES.mermaid }), filename)
    return
  }
  const colours = coloursOf(options.look === 'transparent' ? 'current' : options.look)
  const svg = sequenceSvgOf(model, flow, { ...options, scale: 1, names: names ?? { block: (id) => id, diagram: () => '' }, ...(scope ? { scope } : {}) }, colours)
  if (format === 'svg') {
    downloadBlob(new Blob([svg], { type: TYPES.svg }), filename)
    return
  }
  downloadBlob(await pngFrom(svg, options.scale), filename)
}

/** Offers a scenario as one animated SVG file that plays by itself. */
export async function exportScenarioSvg(
  model: Model,
  homeId: string,
  packs: readonly PackManifest[],
  flow: Flow,
  options: { look: ScenarioLook; scale: number; legend?: boolean },
  name?: string,
): Promise<void> {
  // Only the export sheet needs this emitter. Keep it out of ordinary export preloading.
  const { scenarioSvgOf } = await import('./scenarioSvg.ts')
  // The auto look is drawn in the light colours with the dark ones beside it, so a dark-mode viewer reads the file too.
  const colours = coloursOf(options.look === 'dark' ? 'dark' : 'light')
  const dark = options.look === 'auto' ? coloursOf('dark') : null
  const svg = scenarioSvgOf(model, homeId, packs, flow, { ...options, floorMs: PLAYER_HOLD_FLOOR_MS, maxMs: EXPORT_MAX_MS }, colours, dark)
  downloadBlob(new Blob([svg], { type: TYPES['animated-svg'] }), `${fileStem(name)}-${fileStem(flow.name)}.svg`)
}

/** Draws the picture on a canvas at the scale asked for, and reads the pixels back as a PNG. */
async function pngFrom(svg: string, scale: number): Promise<Blob> {
  const picture = new Image()
  picture.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  await picture.decode()

  // The scale is kept down if the picture would otherwise be too large to draw.
  const fit = Math.min(scale, PIXEL_LIMIT / Math.max(picture.width, picture.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(picture.width * fit))
  canvas.height = Math.max(1, Math.round(picture.height * fit))

  const drawing = canvas.getContext('2d')
  if (!drawing) throw new Error('This browser could not make a picture.')
  drawing.drawImage(picture, 0, 0, canvas.width, canvas.height)

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('This browser could not make a picture.'))), 'image/png')
  })
}
