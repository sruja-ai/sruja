import { useEffect, useId, useRef } from 'react'
import type { ChangeEvent } from 'react'
import { useDraft } from './useDraft.ts'

/**
 * Text saved when the typing is done, so one edit is one undo step. Escape puts the old text back.
 * One with several lines is as tall as what is written in it, and Enter saves where Shift+Enter starts a new line.
 */
export function DraftInput({
  value,
  placeholder,
  label,
  className = 'text-input',
  severalLines = false,
  onSave,
}: {
  value: string
  placeholder?: string
  label: string
  className?: string
  severalLines?: boolean
  onSave: (value: string) => void
}) {
  const { draft, setDraft } = useDraft(value)
  const field = useRef<HTMLTextAreaElement>(null)
  const id = useId()
  useEffect(() => {
    if (!field.current) return
    field.current.style.height = '0px'
    field.current.style.height = `${field.current.scrollHeight + 2}px`
  }, [draft, severalLines])

  const common = {
    className,
    'aria-label': label,
    value: draft,
    placeholder,
    onChange: (event: ChangeEvent<HTMLTextAreaElement | HTMLInputElement>) => setDraft(event.target.value),
    onBlur: () => {
      if (draft !== value) onSave(draft)
    },
  }
  if (severalLines) {
    return (
      <textarea
        ref={field}
        rows={1}
        id={id}
        {...common}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey) event.currentTarget.blur()
          if (event.key === 'Escape') setDraft(value)
        }}
      />
    )
  }
  return (
    <input
      id={id}
      {...common}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
        if (event.key === 'Escape') setDraft(value)
      }}
    />
  )
}
