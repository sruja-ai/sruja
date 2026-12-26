import type { ReactNode, SyntheticEvent } from 'react'

/** Marks a button that Tab has brought the focus to. Only the style sheet reads the mark, so it is not kept as state. */
const markTabFocus = (event: SyntheticEvent<HTMLElement>, reached: boolean) => event.currentTarget.toggleAttribute('data-tab-focus', reached)

/**
 * A square icon button that explains itself on hover, and when Tab brings the focus to it. Focus given by code, as a sheet
 * gives it back to its button when it closes, shows the focus ring alone: the tooltip would cover the controls below.
 */
export function IconButton({
  id,
  label,
  tip,
  shortcut,
  disabled = false,
  pressed,
  hasPopup,
  expanded,
  onClick,
  children,
}: {
  label: string
  /** Optional shorter hover/focus label when the accessible name includes a long value. */
  tip?: string
  id?: string
  shortcut?: string
  disabled?: boolean
  /** For a button that stands for one of several choices: whether this one is in use. */
  pressed?: boolean
  /** For a button that opens a menu or dialog. */
  hasPopup?: 'dialog' | 'menu' | 'listbox'
  /** Whether the thing it opens is currently showing. */
  expanded?: boolean
  onClick: React.MouseEventHandler<HTMLButtonElement>
  children: ReactNode
}) {
  const className = ['icon-button', pressed === true ? 'is-active' : ''].filter(Boolean).join(' ')
  return (
    <button
      type="button"
      className={className}
      id={id}
      data-tip={tip ?? (shortcut ? `${label} (${shortcut})` : label)}
      aria-label={label}
      aria-pressed={pressed === undefined ? undefined : pressed}
      aria-haspopup={hasPopup}
      aria-expanded={expanded}
      disabled={disabled}
      // Tab is released on the control it came to. Any key after that uses the button or leaves it.
      onKeyUp={(event) => {
        if (event.key === 'Tab') markTabFocus(event, true)
      }}
      onKeyDown={(event) => markTabFocus(event, false)}
      onBlur={(event) => markTabFocus(event, false)}
      onClick={onClick}
    >
      {children}
    </button>
  )
}
