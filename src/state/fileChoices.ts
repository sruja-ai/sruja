import { fileChoices } from '../model/fileLinks.ts'
import { publishBundleOf } from './diagrams.ts'
import { useDiagram } from './store.ts'

export function choicesOf(open: string) {
  try {
    return fileChoices(publishBundleOf(open, useDiagram.getState().model))
  } catch {
    return null
  }
}
