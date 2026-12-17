import { downloadDiagram } from '../io/importExport.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'

/**
 * Offers the open diagram as it stands this moment, read straight from the stores: they live
 * outside the page's tree, so a crash in the drawing cannot take what is drawn with it.
 */
export function downloadOpenDiagram(): void {
  downloadDiagram(useDiagram.getState().model, useDiagrams.getState().name)
}
