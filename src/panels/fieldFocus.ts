import { flushSync } from 'react-dom'

const CONTROL = 'input, textarea, select, [role="switch"], [role="radio"][aria-checked="true"], [role="checkbox"]'

/** Focuses the control of a field: the first in it, or the chosen one of a set of radios. */
function focusControlIn(field: Element | null): void {
  const control = field?.querySelector<HTMLElement>(CONTROL) ?? field?.querySelector<HTMLElement>('[role="radio"]')
  control?.focus()
}

/** Focuses the control of the field that `part` belongs to, and changes no value. */
export function focusFieldOf(part: Element): void {
  focusControlIn(part.closest('.field'))
}

/**
 * Runs a change made from a field's own Reset or Clear button, then focuses the field's control. The
 * button goes away with the value it acts on, which would leave the keyboard with nothing focused.
 * The change is drawn first, so a screen reader reads the new value as the control takes the focus.
 */
export function changeAndFocusField(button: Element, change: () => void): void {
  const field = button.closest('.field') ?? button.closest('.field-with-evidence')
  flushSync(change)
  focusControlIn(field)
}
