import { dismissMigrationReport, pageStorage } from '../io/storage.ts'
import { keptSaved, useDiagrams } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'
import type { DropReason } from '../io/migrate.ts'

/*
 * The report a migration shows once (the systems change, phase 5B): what was gathered into systems,
 * and what it cost. The report may be old by the time it is read — the tree has been lived in since
 * — so the names of a link's ends are read from what is kept now, and what cannot be named any more
 * is said by what the report called it. Done takes the flag and the backup of that very moment away;
 * the Move offers are the same choosing the switcher offers later.
 */

/** Why a link could not stand, said the way the report says it to someone reading. */
const reasonOf: Record<DropReason, string> = {
  'missing-target': 'the diagram it opened is not kept',
  'duplicate-parent': 'another block opened the same diagram first',
  cycle: 'it closed a circle of diagrams',
  'self-link': 'it opened its own diagram',
}

export function MigrationReportSheet() {
  const asked = useUi((state) => state.migrationReport)
  const kept = useDiagrams((state) => state.listing)
  if (asked === null) return null

  const nameOf = (id: string): string => kept.find((diagram) => diagram.id === id)?.name ?? keptSaved(useDiagrams.getState().listing).diagrams.find((diagram) => diagram.id === id)?.name ?? id
  const dismiss = () => {
    dismissMigrationReport(pageStorage())
    useUi.getState().setMigrationReport(null)
  }

  const settled = asked.report.systems.filter((system: { id: string }) => !asked.report.standalone.some((one) => one.id === system.id))
  const standalone = asked.report.standalone

  return (
    <div className="migration" role="dialog" aria-modal="true" aria-label="The report of the migration">
      <h2 className="migration__title">Your diagrams are now grouped into systems.</h2>
      {settled.length > 0 && (
        <section className="migration__section">
          <h3 className="migration__heading">Systems</h3>
          <ul className="migration__list">
            {settled.map((system) => (
              <li key={system.id} className="migration__row">
                {system.name}
                <span className="migration__count">
                  {system.diagramCount} {system.diagramCount === 1 ? 'diagram' : 'diagrams'}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {standalone.length > 0 && (
        <section className="migration__section">
          <h3 className="migration__heading">Standalone diagrams</h3>
          <ul className="migration__list">
            {standalone.map((one) => (
              <li key={one.id} className="migration__row">
                {one.name}
                <button
                  type="button"
                  className="link-button"
                  onClick={() => useUi.getState().setMovingInto({ childId: one.id })}
                >
                  Move &ldquo;{one.name}&rdquo; into a system…
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {asked.report.dropped.length > 0 && (
        <section className="migration__section">
          <h3 className="migration__heading">Links that could not stand</h3>
          <ul className="migration__list">
            {asked.report.dropped.map((link, at) => (
              <li key={`${link.from}:${link.block}:${link.to}:${at}`} className="migration__dropped">
                {nameOf(link.from)} &rarr; {nameOf(link.to)}: {reasonOf[link.reason]}.
              </li>
            ))}
          </ul>
        </section>
      )}
      <button type="button" className="button button--primary" onClick={dismiss}>
        Done
      </button>
    </div>
  )
}
