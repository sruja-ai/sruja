import { useMemo } from 'react'
import { excerptsAbout } from '../model/requirementExcerpts.ts'
import type { RequirementExcerpt } from '../model/types.ts'
import { safeHref } from '../model/about.ts'
import { useT } from '../i18n/useT.ts'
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
  const t = useT()
  // The store is asked only for the list it holds; the filter runs beside the render, as in DecisionsSection.
  const stored = useDiagram((state) => state.model.requirements)
  const excerpts = useMemo(() => excerptsAbout({ requirements: stored }, target), [stored, target])
  if (excerpts.length === 0) return null
  return (
    <FormSection title={t('excerpts.heading')}>
      <p className="form__notice">{t('excerpts.prototype')}</p>
      <ul className="decisions">
        {excerpts.map((excerpt, index) => (
          <ExcerptRow key={`${excerpt.id}:${index}`} excerpt={excerpt} />
        ))}
      </ul>
    </FormSection>
  )
}

function ExcerptRow({ excerpt }: { excerpt: RequirementExcerpt }) {
  const t = useT()
  const href = safeHref(excerpt.sourceUrl)
  return (
    <li className="decisions__one">
      <p className="decisions__statement">{excerpt.text}</p>
      {excerpt.sourceUrl === undefined && excerpt.sourceLabel === undefined ? (
        <p className="decisions__words">
          {excerpt.copiedAt !== undefined ? t('context.requirement.noSourceCopied', { date: excerpt.copiedAt }) : t('context.requirement.noSource')}
        </p>
      ) : (
        <p className="decisions__words">
          {t('context.requirement.from')}{' '}
          {href !== null ? (
            <a className="decisions__link" href={href} target="_blank" rel="noopener noreferrer">
              {excerpt.sourceLabel ?? t('context.requirement.sourceFallback')}
              <span className="visually-hidden">{t('context.requirement.newTab')}</span>
            </a>
          ) : (
            excerpt.sourceLabel ?? t('context.requirement.sourceFallback')
          )}
          {' · '}
          {excerpt.copiedAt !== undefined ? t('context.requirement.copied', { date: excerpt.copiedAt }) : t('context.requirement.noRevision')}
        </p>
      )}
    </li>
  )
}
