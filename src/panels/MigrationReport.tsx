import { dismissMigrationReport, pageStorage } from '../io/storage.ts'
import { Dialog } from './Dialog.tsx'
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
  const listing = useDiagrams((state) => state.listing)
  const kept = keptSaved(listing).diagrams
  if (asked === null) return null

  // A link's end is said by the tree as it stands now; gone, by the name the migration knew it by;
  // never by the bare id, which says nothing to anyone reading.
  const nameOf = (id: string, then?: string): string => kept.find((diagram) => diagram.id === id)?.name ?? asked.report.dropped.find((link) => link.from === id)?.fromName ?? asked.report.dropped.find((link) => link.to === id)?.toName ?? then ?? id
  const dismiss = () => {
    dismissMigrationReport(pageStorage())
    useUi.getState().setMigrationReport(null)
  }

  const settled = asked.report.systems.filter((system: { id: string }) => !asked.report.standalone.some((one) => one.id === system.id))
  // The report is old by the time it is read: the tree has been lived in since. One of the standalone
  // ones is asked again only while it still stands alone — its system holding it and nothing else —
  // by the tree as it stands now. One moved or gone since is not.
  const standalone = asked.report.standalone.filter((one) => {
    const systemId = kept.find((diagram) => diagram.id === one.id)?.systemId
    return systemId !== undefined && kept.filter((diagram) => diagram.systemId === systemId).length === 1
  })

  return (
    // Closing takes the report away for good, and only it lists the links that were dropped.
    <Dialog title="The report of the migration" onClose={dismiss} staysOpen>
      <div className="migration">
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
                {nameOf(link.from, link.fromName)} &rarr; {nameOf(link.to, link.toName)}: {reasonOf[link.reason]}.
              </li>
            ))}
          </ul>
        </section>
      )}
      <button type="button" className="button button--primary" onClick={dismiss}>
        Done
      </button>
      </div>
    </Dialog>
  )
}
