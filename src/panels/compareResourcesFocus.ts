import { keepDialogFocus } from './keepDialogFocus.ts'

export function focusResourceResults(part: HTMLElement | null): void {
  part?.closest('.compare-resources')?.querySelector<HTMLElement>('#compare-resources-category')?.focus()
}

export function keepResourceFocus(part: HTMLElement | null): (() => void) | undefined {
  if (part === null) return
  const keepDialog = keepDialogFocus(part)
  return () => {
    if (!part.contains(document.activeElement)) return
    focusResourceResults(part)
    keepDialog?.()
  }
}
