import { useUi } from './ui.ts'

/** The nested drawing tools are needed only when opening detail or moving blocks. */
export async function loadDetail() {
  try {
    return await import('../model/detail.ts')
  } catch {
    useUi.getState().toast('error', 'Could not load the diagram tools. Check your connection and try again.')
    return null
  }
}
