import type { InputHTMLAttributes, ReactNode } from 'react'

/** A checkbox with its name and an optional explanation, as one target. */
export function OptionRow({ title, children, ...input }: Omit<InputHTMLAttributes<HTMLInputElement>, 'title'> & { title: ReactNode }) {
  return <label className="mcp-option">
    <input type="checkbox" {...input} />
    <span>
      <strong>{title}</strong>
      {children && <span className="mcp-option__detail">{children}</span>}
    </span>
  </label>
}
