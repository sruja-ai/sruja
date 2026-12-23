import { ExternalLink } from 'lucide-react'
import type { ReactNode } from 'react'
import { findGuides, guideAddress } from './guides.ts'

export type HelpGuidesProps = {
  query: string
  /** What to say where no guide matches either, or null where a shortcut does. */
  nothing: ReactNode
}

/** The guides that match what is looked for in the Help sheet. */
export function HelpGuides({ query, nothing }: HelpGuidesProps) {
  const guides = findGuides(query)
  if (guides.length === 0) return nothing
  return (
    <section aria-label="Guides">
      <h3 className="help__heading">Guides</h3>
      <ul className="help__shortcuts">
        {guides.map((guide) => (
          <li key={guide.path} className="help__row">
            <a className="help__guide" href={guideAddress(guide)} target="_blank" rel="noopener noreferrer">
              {guide.title}
              <ExternalLink size={12} aria-hidden="true" />
              <span className="visually-hidden">(opens in a new tab)</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}
