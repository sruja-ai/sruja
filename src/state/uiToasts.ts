import type { StateCreator } from 'zustand'
import type { UiState } from './ui.ts'

/* The messages that stand over the page while the work goes on. */

type Tone = 'info' | 'success' | 'error'

type ToastAction = { label: string; run: () => void }

export type Toast = {
  id: number
  tone: Tone
  message: string
  /** A second line, for example the first things wrong with a file. */
  detail?: string
  action?: ToastAction
  /** A second choice beside `action`. Pressing either one dismisses the message. */
  otherAction?: ToastAction
  /** Called when the person closes the message or presses its action. */
  onDismiss?: () => void
  /** Kept when another diagram goes on screen: for what is about the browser itself, and not about a diagram. */
  stays?: boolean
  dismissOnInspect?: boolean
  /** A selector for the control that gets the focus when the message is dismissed, so whoever it told can try again. */
  returnFocusTo?: string
}

export function toastsWhileInspecting(toasts: Toast[]): Toast[] {
  return toasts.some((toast) => toast.dismissOnInspect) ? toasts.filter((toast) => !toast.dismissOnInspect) : toasts
}

let nextToastId = 1

export type ToastsSlice = {
  toasts: Toast[]
  /** A message that is already on show is not put on show again: the one that came later takes its place. */
  toast: (tone: Tone, message: string, options?: Omit<Toast, 'id' | 'tone' | 'message'>) => void
  dismissToast: (id: number) => void
  /** Takes away every message but those about the browser itself. Another diagram is going on screen: what was said about this one goes with it. */
  clearToasts: () => void
}

export const createToastsSlice: StateCreator<UiState, [], [], ToastsSlice> = (set) => ({
  toasts: [],
  toast: (tone, message, options) =>
    set((state) => {
      const next: Toast = { id: nextToastId++, tone, message, ...options }
      // The same message, come again, stands in for the one before it: it keeps the earlier one's place and its time on screen
      // start again, and its action is the later one's.
      const earlier = state.toasts.findIndex((toast) => toast.tone === tone && toast.message === message && toast.detail === next.detail)
      if (earlier === -1) return { toasts: [...state.toasts, next] }
      return { toasts: state.toasts.map((toast, at) => (at === earlier ? { ...next, id: toast.id } : toast)) }
    }),
  dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),
  clearToasts: () => set((state) => ({ toasts: state.toasts.filter((toast) => toast.stays === true) })),
})
