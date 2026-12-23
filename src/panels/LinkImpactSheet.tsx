import { useMemo } from 'react'
import { linkImpactOf } from '../io/linkImpact.ts'
import type { LinkedPlace } from '../io/linkImpact.ts'
import { diagramsKeptWithLive, useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'
import { MissingDiagrams, PathGroup } from './ImpactPaths.tsx'
import { openLinkPlace } from './openLinkPlace.ts'

const close = () => useUi.getState().setLinkImpact(null)

/** Where a link is attached across the system, and apart from that, what depends on those places. */
export function LinkImpactSheet() {
  const link = useUi((state) => state.linkImpact)
  const model = useDiagram((state) => state.model)
  const openId = useDiagrams((state) => state.id)
  const impact = useMemo(() => (link === null ? null : linkImpactOf(diagramsKeptWithLive(openId, model), openId, link.url)), [link, openId, model])

  if (link === null || impact === null) return null
  const { linked, dependents, missing } = impact
  const direct = dependents.filter((path) => path.steps.length === 1)
  const indirect = dependents.filter((path) => path.steps.length > 1)
  const isOnDrawing = linked.some(({ target }) => target.kind === 'block' || target.kind === 'connection')

  return (
    <Dialog title="What this link touches" onClose={close} wide>
      <p className="impact__lead">
        Where <strong className="impact__link">{link.name}</strong> is attached in this system, and what depends on those blocks and connections. The second part is read from the diagram: it says how a change could travel, not that one will.
      </p>
      <LinkedPlaces places={linked} url={link.url} />
      {direct.length > 0 && <PathGroup title="Depends on them directly" paths={direct} onOpen={close} />}
      {indirect.length > 0 && <PathGroup title="Depends on them through other blocks" paths={indirect} onOpen={close} />}
      {dependents.length === 0 && (
        <p className="impact__empty">{isOnDrawing ? 'Nothing else in this system depends on them.' : 'The link is on no block or connection, so there is nothing to follow from it.'}</p>
      )}
      <MissingDiagrams missing={missing} />
    </Dialog>
  )
}

function LinkedPlaces({ places, url }: { places: readonly LinkedPlace[]; url: string }) {
  const inSeveralDiagrams = new Set(places.map((place) => place.diagramId)).size > 1
  return (
    <section className="impact__group">
      <h3 className="impact__heading">Attached to ({places.length})</h3>
      <ul className="impact__paths">
        {places.map(({ diagramId, diagramName, target, name }) => (
          <li key={`${diagramId}:${target.kind}:${target.kind === 'diagram' ? '' : target.id}`} className="impact__path">
            <button
              type="button"
              className="impact__open link-button"
              onClick={() => {
                close()
                void openLinkPlace(diagramId, target, url)
              }}
            >
              {name}
            </button>
            {inSeveralDiagrams && <span className="impact__reach">in {diagramName}</span>}
          </li>
        ))}
      </ul>
    </section>
  )
}
