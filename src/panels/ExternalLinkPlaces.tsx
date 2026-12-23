import { useReactFlow } from '@xyflow/react'
import { useId, useMemo } from 'react'
import { otherPlacesOfLink } from '../model/externalLinks.ts'
import type { ExternalLinkTarget } from '../model/externalLinks.ts'
import { useDiagram } from '../state/store.ts'
import { goToLinkPlace, showLinkPlaces } from './linkPlaces.ts'
import { useScrollCue } from './scrollCue.ts'

type Props = { url: string; name: string; target: ExternalLinkTarget }

/** The other places in the diagram with the same link, and the ways to them. Draws nothing when there are none. */
export function ExternalLinkPlaces({ url, name, target }: Props) {
  const model = useDiagram((state) => state.model)
  const flow = useReactFlow()
  const id = useId()
  const places = useMemo(() => otherPlacesOfLink(model, url, target), [model, url, target])
  const placesSignature = places
    .map((place) => `${place.target.kind}:${place.target.kind === 'diagram' ? 'diagram' : place.target.id}:${place.name}`)
    .join('\n')
  const cue = useScrollCue<HTMLUListElement>(placesSignature)

  if (places.length === 0) return null

  const drawn = [target, ...places.map((place) => place.target)].filter((one) => one.kind === 'block' || one.kind === 'connection')

  return (
    <div className="external-links__places">
      <p id={id}>
        Also linked from<span className="visually-hidden"> for {name}</span>
      </p>
      <div className={`external-links__places-scroll ${cue.className}`}>
        <ul ref={cue.ref} className="quiet-scroll" aria-labelledby={id}>
          {places.map((place) => (
            <li key={place.target.kind === 'diagram' ? 'diagram' : `${place.target.kind}:${place.target.id}`}>
              <button type="button" className="link-button" onClick={() => goToLinkPlace(place.target, url, flow, model)}>
                {place.name}
              </button>
            </li>
          ))}
        </ul>
      </div>
      {drawn.length > 1 && (
        <button type="button" className="button" aria-label={`Show all ${drawn.length} on the diagram, for ${name}`} onClick={() => showLinkPlaces(drawn, flow, model)}>
          Show all {drawn.length} on the diagram
        </button>
      )}
    </div>
  )
}
