import { withInputWatched } from '../state/watchForInput.ts'
import { importDiagram } from '../io/importExport.ts'
import { MAX_RESOURCE_FILE_BYTES } from '../io/resources/resourceFile.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { openDescribedDeployed, openDescribedMermaid, openInPlaceOfBlank } from '../state/examples.ts'
import { useUi } from '../state/ui.ts'

/*
 * What the sheet that imports a system that exists already asks of the rest of the app: where the system will
 * be kept, said before anything is chosen; a diagram file opened the way the Library opens one; a flowchart or
 * a deployed file drawn the way a described system is. The readers are the ones already here.
 */

/** What a system that exists already can be brought in from: a diagram file, a flowchart in Mermaid's words, or a deployed config file. */
export type ImportSource = 'file' | 'mermaid' | 'deployed'

/** The ways to import a system, one tab each. */
export const IMPORT_TABS: readonly { source: ImportSource; label: string }[] = [
  { source: 'file', label: 'Sruja file' },
  { source: 'mermaid', label: 'Mermaid' },
  { source: 'deployed', label: 'Deployed file' },
]

/** What to choose or to write in each tab. */
export const IMPORT_HINTS: Record<ImportSource, string> = {
  file: 'Choose a diagram file saved by Sruja (.json). It is read in this browser and nothing is uploaded.',
  mermaid: 'Paste a flowchart. Its boxes become blocks and its arrows connections. The type of each is guessed from its name and shown before anything is drawn.',
  deployed: 'Choose a docker-compose.yml, Kubernetes manifest, or terraform show -json file. It is read in this browser and nothing is uploaded.',
}

/** The name a system brought in is given when the person leaves the name alone. */
export const IMPORTED_SYSTEM = 'Imported system'

const BESIDE_THE_REST = 'It opens beside the systems kept in this browser. Nothing you have drawn is changed.'

/**
 * Puts the focus on the drawing once something brought in is on screen. The button on the empty canvas that
 * started it is gone with the canvas, so left alone the focus would fall to the body with nothing saying
 * where the next key goes. It waits a moment, until the sheet is gone and has given up the focus itself.
 */
function focusTheDrawing(): void {
  if (typeof document === 'undefined') return
  setTimeout(() => document.querySelector<HTMLElement>('.app__canvas')?.focus({ preventScroll: true }), 0)
}

/**
 * Says where a system brought in from `source` will be kept, before anything is chosen. A diagram file always
 * opens beside what is here. A flowchart or a deployed file is drawn the way an example is, which takes the
 * place of a blank system that was never named, and opens beside the rest otherwise.
 */
export function importDestination(source: ImportSource): string {
  if (source === 'file') return openInPlaceOfBlank() ? 'It opens beside this blank system. Both are kept in this browser.' : BESIDE_THE_REST
  return openInPlaceOfBlank() ? 'It takes the place of this blank system, which has nothing in it. Your other diagrams are not changed.' : BESIDE_THE_REST
}

/** What came of opening a diagram file chosen in the sheet. `refusal` is what the sheet says itself; null when the store has said it over the page. */
export type FileOpened = { opened: true } | { opened: false; refusal: { message: string; detail?: string } | null }

/**
 * Opens a Sruja diagram file the way the Library's "Open a file…" does, beside what is kept here. The file is
 * read with the diagram reader first, so one that is not a diagram is refused here and its reasons handed back
 * to be said in the sheet: a message put on show would stand behind the sheet, which stays open to let another
 * file be chosen. Nothing kept changes when a file is refused.
 */
export async function openDiagramFile(file: File, preview?: (lines: string[]) => void): Promise<FileOpened> {
  return withInputWatched(isHeard => readDiagramFile(file, isHeard, preview))
}

async function readDiagramFile(file: File, isHeard: () => boolean, preview?: (lines: string[]) => void): Promise<FileOpened> {
  // Refused before its text is read, on the same bound the store's opening uses, so an oversized file is never read whole.
  if (file.size > MAX_RESOURCE_FILE_BYTES) {
    return { opened: false, refusal: { message: `"${file.name}" is larger than 5 MiB.`, detail: 'Open a smaller diagram.' } }
  }
  let text: string
  try {
    text = await file.text()
  } catch {
    return { opened: false, refusal: { message: `"${file.name}" could not be read in this browser.` } }
  }
  const read = await importDiagram(text)
  if (isHeard()) {
    return { opened: false, refusal: { message: 'You made a change while the file was loading. Choose the file again when you are ready.' } }
  }
  if (!read.ok) {
    const reasons = read.errors.slice(0, 4).map((reason) =>
      reason.includes('.props.interaction:') ? reason + ' Choose "writes" for a database write or "call" for a service request.' : reason,
    )
    return { opened: false, refusal: { message: `"${file.name}" is not a Sruja diagram. Nothing was changed.`, detail: reasons.join('\n') } }
  }
  if (preview) {
    const lines = [file.name, ...read.warnings]
    for (const { model, name } of [read, ...read.others]) {
      const names = new Map(model.nodes.map((node) => [node.id, node.name]))
      if (name) lines.push(name)
      for (const node of model.nodes) {
        lines.push(`${node.name} (${node.id}) · Owner ${String(node.props.owner ?? '').trim() || 'unknown'}`)
      }
      for (const { id, from, to, props } of model.edges) {
        const timeout = props.timeoutMs == null ? 'unknown' : `${props.timeoutMs} ms`
        lines.push(`${names.get(from)} → ${names.get(to)} (${id}) · Retries ${props.retries ?? 'unknown'} · Timeout ${timeout}`)
      }
    }
    preview(lines)
    return { opened: false, refusal: null }
  }
  // The store reads the file again and opens it. Where it does not, it has said why over the page, which the sheet
  // closes to show.
  if (await useDiagrams.getState().importFile(file)) {
    focusTheDrawing()
    return { opened: true }
  }
  return { opened: false, refusal: null }
}

/**
 * Draws the flowchart or the deployed file with the kinds the person confirmed, and closes the sheet once the
 * drawing is on screen. Throws with the reason when the text cannot be read; returns false when nothing was
 * opened because something was typed meanwhile, which the store has said over the page.
 */
export async function submitImported(source: 'mermaid' | 'deployed', text: string, filename: string, overrides: readonly string[], name: string): Promise<boolean> {
  const opened = source === 'mermaid'
    ? await openDescribedMermaid(text, overrides, name)
    : await openDescribedDeployed(text, filename, name)
  if (opened === 'refused') return false
  useUi.getState().setImporting(false)
  focusTheDrawing()
  return true
}
