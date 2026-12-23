import type { ReactNode } from 'react'

export function PolicyEditorField({ id, label, value, onChange, children, hint, problem }: {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  children?: ReactNode
  hint?: string
  problem?: string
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
        : <input id={id} {...control} type="text" onChange={(event) => onChange(event.target.value)} />}
      {(hint || problem) && <span id={`${id}-note`} className={problem ? 'field__problem' : 'field__hint'} role={problem ? 'alert' : undefined}>{problem ?? hint}</span>}
    </div>
  )
}
