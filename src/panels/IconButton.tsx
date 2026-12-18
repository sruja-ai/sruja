import type { ReactNode } from 'react'

/** A square icon button that explains itself on hover. */
export function IconButton({
  id,
  label,
  shortcut,
  disabled = false,
  pressed,
  hasPopup,
  expanded,
  onClick,
  children,
}: {
  label: string
  id?: string
  shortcut?: string
  disabled?: boolean
  /** For a button that stands for one of several choices: whether this one is in use. */
  pressed?: boolean
  /** For a button that opens a menu or dialog. */
  hasPopup?: 'dialog' | 'menu' | 'listbox'
  /** Whether the thing it opens is currently showing. */
  expanded?: boolean
  onClick: () => void
  children: ReactNode
}) {
  const className = ['icon-button', pressed === true ? 'is-active' : ''].filter(Boolean).join(' ')
  return (
    <button
      type="button"
      className={className}
      id={id}
      data-tip={shortcut ? `${label} (${shortcut})` : label}
      aria-label={label}
      aria-pressed={pressed === undefined ? undefined : pressed}
      aria-haspopup={hasPopup}
      aria-expanded={expanded}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  )
}
