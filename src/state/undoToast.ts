import { useDiagram } from './store.ts'
import { useUi } from './ui.ts'

/**
 * Shows a message about the change just made, with a button that undoes it. The message goes when the diagram
 * changes again, because Undo would then reverse that later change instead.
 */
export function toastWithUndo(message: string): void {
  const { toast, dismissToast } = useUi.getState()
  toast('info', message, { action: { label: 'Undo', run: () => useDiagram.getState().undo() } })
  const id = useUi.getState().toasts.find((shown) => shown.message === message)?.id
  if (id === undefined) return
  const stopWatching = useDiagram.subscribe((state, before) => {
    if (state.model === before.model) return
    stopWatching()
    dismissToast(id)
  })
}
