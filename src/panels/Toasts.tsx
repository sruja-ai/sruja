import { CircleCheck, CircleExclamationPoint, Info, X } from 'lucide-react'
import { useEffect } from 'react'
import { onDrawingClearIncomplete } from '../io/drawingResume.ts'
import { useUi } from '../state/ui.ts'
import type { Toast } from '../state/ui.ts'

/**
 * Messages at the bottom of the screen. They go away on their own unless something went wrong. While an audience is
 * watching, none is on show: a talk is the diagram and its caption. What was unread is there again when the talk is over.
 */
export function Toasts() {
  const toasts = useUi((state) => state.toasts)
  const presenting = useUi((state) => state.presenting !== null)
  // Always mounted at app root, so sign-out cleanup warnings appear even when DrawingChat is closed.
  useEffect(() => onDrawingClearIncomplete(() => {
    useUi.getState().toast('info', 'Could not clear chat storage. Close this tab to finish.')
  }), [])
  if (presenting) return null
  return (
    <div className="toasts" role="region" aria-label="Messages">
      {/* An error interrupts what a screen reader is saying, and the rest wait for it to finish. Both parts are on the page from the
          start, because a part that arrives with its words already in it is not said by every screen reader. */}
      <ToastList live="polite" toasts={toasts.filter((toast) => toast.tone !== 'error')} />
      <ToastList live="assertive" toasts={toasts.filter((toast) => toast.tone === 'error')} />
    </div>
  )
}

function ToastList({ live, toasts }: { live: 'polite' | 'assertive'; toasts: Toast[] }) {
  return (
    <div className="toasts__list" aria-live={live}>
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} />
      ))}
    </div>
  )
}

function ToastItem({ toast }: { toast: Toast }) {
  const dismiss = () => {
    useUi.getState().dismissToast(toast.id)
    toast.onDismiss?.()
    if (toast.returnFocusTo) document.querySelector<HTMLElement>(toast.returnFocusTo)?.focus()
  }

  // A message about a problem stays until it is read; the rest go away after a few seconds.
  useEffect(() => {
    if (toast.tone === 'error') return
    const timer = setTimeout(() => useUi.getState().dismissToast(toast.id), 6000)
    return () => clearTimeout(timer)
  }, [toast])

  return (
    <div className={`toast is-${toast.tone}`}>
      {toast.tone === 'error' ? (
        <CircleExclamationPoint size={16} className="toast__icon" aria-hidden="true" />
      ) : toast.tone === 'success' ? (
        <CircleCheck size={16} className="toast__icon" aria-hidden="true" />
      ) : (
        <Info size={16} className="toast__icon" aria-hidden="true" />
      )}
      <div className="toast__body">
        <p className="toast__message">
          {toast.tone === 'error' && <span className="visually-hidden">Error: </span>}
          {toast.message}
        </p>
        {/* What went wrong can be longer than its box, so the keys can reach it to scroll it. */}
        {toast.detail && (
          <div className="toast__detail" {...(toast.tone === 'error' ? { role: 'group', 'aria-label': 'What went wrong', tabIndex: 0 } : {})}>
            {toast.detail}
          </div>
        )}
        {[toast.action, toast.otherAction].map((action) => action && (
          <button
            key={action.label}
            type="button"
            className="toast__action"
            onClick={() => {
              action.run()
              dismiss()
            }}
          >
            {action.label}
          </button>
        ))}
      </div>
      <button type="button" className="toast__close" aria-label="Dismiss this message" onClick={dismiss}>
        <X size={14} />
      </button>
    </div>
  )
}
