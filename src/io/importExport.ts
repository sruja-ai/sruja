import type { Model } from '../model/types.ts'
import { packRegistry } from '../packs/appRegistry.ts'
import type { Registry } from '../packs/registry.ts'
import type { StoredDiagram, SystemRecord } from './storage.ts'
import { useUi } from '../state/ui.ts'
import { parseDrawing } from './parseDrawing.ts'
import type { DrawingOptions, ImportResult } from './parseDrawing.ts'
import { CUSTOM_BLOCK_LIMIT } from '../model/defaults.ts'
import { withReadableResourceMatches } from '../model/resourceMatches.ts'

export type { ImportResult }

/**
 * Reads the text of a .json file as a diagram, against the packs this copy of the app ships with.
 * The reading itself is `parseDrawing`, which takes its registry, so it works without the app.
 */
export async function importDiagram(text: string, registry: Registry = packRegistry, options?: DrawingOptions): Promise<ImportResult> {
  return parseDrawing(text, registry, options)
}

/** Tells what a file named that is not in the diagram, so what is missing from the canvas is no surprise. */
export function tellLeftOut(source: string, warnings: readonly string[]): void {
  if (warnings.length === 0) return
  const one = warnings.length === 1
  // A toast is only so tall: three lines fit, and the rest are counted.
  const shown = warnings.slice(0, 3)
  const rest = warnings.length - shown.length
  useUi.getState().toast('info', `"${source}" names ${warnings.length} ${one ? 'thing that is' : 'things that are'} not in the diagram, so ${one ? 'it was' : 'they were'} ignored.`, {
    detail: [...shown, ...(rest > 0 ? [`… and ${rest} more.`] : [])].join('\n'),
  })
}

/** Says that a diagram kept with more block types than the limit has to be reduced before a downloaded copy of it opens. */
export function tellOverBlockLimit(name: string, model: Model): void {
  const defined = model.blocks?.length ?? 0
  if (defined <= CUSTOM_BLOCK_LIMIT) return
  useUi.getState().toast('info', `"${name}" defines ${defined} custom block types, over the limit of ${CUSTOM_BLOCK_LIMIT}. All of them are kept here.`, {
    detail: `A downloaded copy opens again only once ${defined - CUSTOM_BLOCK_LIMIT} are removed.`,
  })
}

/** The name of a downloaded diagram: its name made safe for a file name, or else the moment it was made. */
export function diagramFilename(name?: string, date: Date = new Date()): string {
  return `${fileStem(name, date)}.json`
}

/** The part of a file's name before the dot: the diagram's name, made safe, or else a date and time. */
export function fileStem(name?: string, date: Date = new Date()): string {
  const slug = name
    ?.trim()
    .toLowerCase()
    // Letters and digits of any script, with spaces as dashes; nothing else.
    .replace(/[^\p{L}\p{N} -]+/gu, '')
    .replace(/ +/g, '-')
    .replace(/^-+|-+$/g, '')
  if (slug) return slug

  const two = (n: number) => String(n).padStart(2, '0')
  return `diagram-${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}-${two(date.getHours())}${two(date.getMinutes())}`
}

/** Offers a file to be saved, under the name given. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  // The file has been handed over by now; keeping the address would keep the file in memory.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Offers the diagram as a pretty-printed .json file. */
export function downloadDiagram(model: Model, name?: string): void {
  downloadBlob(new Blob([`${JSON.stringify(model, null, 2)}\n`], { type: 'application/json' }), diagramFilename(name))
}

/**
 * The text of a file holding these diagrams. One is written on its own, as it always was, so every
 * reader of the file still knows it. Several, which happens when blocks in one open another, are
 * written together with their names, so the links between them survive the file. A diagram can be one that was never
 * opened here, so its saved resource matches are checked as they are on opening.
 */
export function bundleText(stored: readonly StoredDiagram[], systems: readonly SystemRecord[] = []): string {
  const diagrams = stored.map((one) => ({ ...one, model: withReadableResourceMatches(one.model) }))
  const [only] = diagrams
  if (diagrams.length === 1 && only) return `${JSON.stringify(only.model, null, 2)}\n`
  return `${JSON.stringify(
    {
      version: 2,
      systems,
      diagrams: diagrams.map(({ id, name, systemId, parent, model }) => ({ id, name, systemId, parent, model })),
    },
    null,
    2,
  )}\n`
}

/** Offers the diagram, with every diagram its blocks open, as a .json file. */
export function downloadDiagrams(diagrams: readonly StoredDiagram[], name?: string, systems: readonly SystemRecord[] = []): void {
  downloadBlob(new Blob([bundleText(diagrams, systems)], { type: 'application/json' }), diagramFilename(name))
}
