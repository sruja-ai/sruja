import type { InputHTMLAttributes, ReactNode } from 'react'

type Named = { id: string; name?: string } | { id?: string; name: string }
type OptionRowProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'title' | 'id' | 'name'> & Named & { title: ReactNode }

/** A checkbox with its name and an optional explanation, as one target. */
export function OptionRow({ id, name, title, children, ...input }: OptionRowProps) {
  return <label className="mcp-option">
    <input id={id} name={name} type="checkbox" {...input} />
    <span>
      <strong>{title}</strong>
      {children && <span className="mcp-option__detail">{children}</span>}
    </span>
  </label>
}
