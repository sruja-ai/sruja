/** The ref of a message that appears under the control that was pressed, which can be below the visible part of its dialog. */
export function scrollMessageIntoView(message: HTMLElement | null): void {
  message?.scrollIntoView({ block: 'nearest' })
}
