import { useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useDiagrams } from '../state/diagrams.ts'

/** Private addresses enter the page only when the person sharing asks to inspect them. */
export function ExternalLinksOmitted() {
  const urls = useDiagrams(useShallow((state) => state.omittedExternalUrls()))
  const [shown, setShown] = useState(false)
  if (!urls.length) return null
  return (
    <div className="dialog__text">
      Links to outside records are left out of the shared copy.{' '}
      <button type="button" className="link-button" aria-expanded={shown} onClick={() => setShown(!shown)}>
        {shown ? 'Hide' : 'Show'} {urls.length} {urls.length === 1 ? 'address' : 'addresses'}
      </button>
      {shown && (
        <ul className="share__omitted" aria-label="Addresses left out">
          {urls.map(url => <li key={url}><bdi>{url}</bdi></li>)}
        </ul>
      )}
    </div>
  )
}
