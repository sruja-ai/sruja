import { ChevronDown, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import type { ReactNode } from 'react'

/**
 * A section that folds. What it holds decides whether it stands open at first: a section with
 * something in it is open, an empty one starts put away, and either is the person's to fold.
 */
export function FoldingSection({
  id,
  title,
  count,
  defaultOpen = false,
  children,
}: {
  /** The id of the heading, where something else has to find it. */
  id?: string
  title: string
  /** How many the section holds, said on its header where there are any. */
  count?: number
  defaultOpen?: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <section className="form-section form-section--folding">
      <button id={id} type="button" className="form-section__fold" aria-expanded={open} onClick={() => setOpen((shown) => !shown)}>
        {open ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
        {title}
        {count !== undefined && count > 0 && <span className="questions__count">{count}</span>}
      </button>
      {open && children}
    </section>
  )
}
