import type { ReactNode } from 'react'

export function PolicyEditorField({ id, label, value, onChange, children, hint, problem, multiline, date }: {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  children?: ReactNode
  hint?: string
  problem?: string
  /** Whether the value may have line breaks: a text area keeps them, where an input drops them at the first change. */
  multiline?: boolean
  /** Whether the value is a calendar date, chosen with the date control of the browser. */
  date?: boolean
}) {
  const control = {
    value, className: 'text-input',
    'aria-invalid': !!problem,
    'aria-describedby': hint || problem ? `${id}-note` : undefined,
  }
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>{label}</label>
      {children ? <select id={id} {...control} onChange={(event) => onChange(event.target.value)}>{children}</select>
        : multiline ? <textarea id={id} {...control} className="text-input text-area" rows={2} onChange={(event) => onChange(event.target.value)} />
        : <input id={id} {...control} type={date ? 'date' : 'text'} onChange={(event) => onChange(event.target.value)} />}
      {(hint || problem) && <span id={`${id}-note`} className={problem ? 'field__problem' : 'field__hint'} role={problem ? 'alert' : undefined}>{problem ?? hint}</span>}
    </div>
  )
}
