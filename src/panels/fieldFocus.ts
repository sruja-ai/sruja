import { flushSync } from 'react-dom'

const CONTROL = 'input, textarea, select, [role="switch"], [role="radio"][aria-checked="true"], [role="checkbox"]'

/**
 * Runs a change made from a field's own Reset or Clear button, then focuses the field's control. The
 * button goes away with the value it acts on, which would leave the keyboard with nothing focused.
 * The change is drawn first, so a screen reader reads the new value as the control takes the focus.
 */
export function changeAndFocusField(button: Element, change: () => void): void {
  const field = button.closest('.field') ?? button.closest('.field-with-evidence')
  flushSync(change)
  const control = field?.querySelector<HTMLElement>(CONTROL) ?? field?.querySelector<HTMLElement>('[role="radio"]')
  control?.focus()
}
