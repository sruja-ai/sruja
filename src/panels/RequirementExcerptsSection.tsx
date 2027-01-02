import { useMemo } from 'react'
import { excerptsAbout } from '../model/requirementExcerpts.ts'
import type { RequirementExcerpt } from '../model/types.ts'
import { safeHref } from '../model/about.ts'
import { useDiagram } from '../state/store.ts'
import { FormSection } from './fields.tsx'

/*
 * Requirement excerpts copied from a document kept elsewhere (spike for issue #1551): a labeled copy
 * shown where the drawing is read, so the reviewer meets the requirement beside the block it speaks
 * about. THROWAWAY PROTOTYPE for the three-arm validation test — not a shipped feature. The source
 * document stays authoritative; the copy says where it came from and when it was taken.
 */

/** The excerpts of one target — read-only, since in this spike a fixture or a text editor writes them. */
export function RequirementExcerptsSection({ target }: { target: string }) {
  // The store is asked only for the list it holds; the filter runs beside the render, as in DecisionsSection.
  const stored = useDiagram((state) => state.model.requirements)
  const excerpts = useMemo(() => excerptsAbout({ requirements: stored }, target), [stored, target])
  if (excerpts.length === 0) return null
  return (
    <FormSection title="Requirements">
      <p className="form__notice">Prototype: requirements copied from a document kept elsewhere. The source stays authoritative.</p>
      <ul className="decisions">
        {excerpts.map((excerpt) => (
          <ExcerptRow key={excerpt.id} excerpt={excerpt} />
        ))}
      </ul>
    </FormSection>
  )
}

function ExcerptRow({ excerpt }: { excerpt: RequirementExcerpt }) {
  const href = safeHref(excerpt.sourceUrl)
  return (
    <li className="decisions__one">
      <p className="decisions__statement">{excerpt.text}</p>
      {excerpt.sourceUrl === undefined && excerpt.sourceLabel === undefined ? (
        <p className="decisions__words">{excerpt.copiedAt !== undefined ? <>Source not recorded · copied {excerpt.copiedAt}</> : 'Source not recorded.'}</p>
      ) : (
        <p className="decisions__words">
          From{' '}
          {href !== null ? (
            <a className="decisions__link" href={href} target="_blank" rel="noopener noreferrer">
              {excerpt.sourceLabel ?? 'the source document'}
              <span className="visually-hidden">(opens in a new tab)</span>
            </a>
          ) : (
            excerpt.sourceLabel ?? 'the source document'
          )}
          {' · '}
          {excerpt.copiedAt !== undefined ? <>copied {excerpt.copiedAt}</> : 'revision not recorded'}
        </p>
      )}
    </li>
  )
}
