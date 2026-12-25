import { useEffect, useState } from 'react'
import { shareRefusalReason } from '../io/shareRequest.ts'
import { DeltaGroups } from './DeltaGroups.tsx'
import { fetchVersionChanges } from './versionComparison.ts'
import type { DiagramChange } from './versionComparison.ts'

type Props = { share: string; from: number; to: number }

/** A button that shows what changed between two versions of a link. They are fetched only when it is pressed. */
export function VersionChanges({ share, from, to }: Props) {
  const [isOpen, setIsOpen] = useState(false)
  return (
    <div className="version-review__changes">
      <button type="button" className="button" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>What changed since version {from}</button>
      {isOpen && <Changes share={share} from={from} to={to} />}
    </div>
  )
}

function Changes({ share, from, to }: Props) {
  const [found, setFound] = useState<Awaited<ReturnType<typeof fetchVersionChanges>> | null>(null)
  const [tries, setTries] = useState(0)
  useEffect(() => {
    let isOpen = true
    void fetchVersionChanges(share, from, to).catch(() => ({ refusal: 'unreadable' as const })).then((next) => { if (isOpen) setFound(next) })
    return () => { isOpen = false }
  }, [share, from, to, tries])

  if (found === null) return <p className="share__note" role="status">Comparing version {to} with version {from}…</p>
  if ('refusal' in found) {
    const { refusal } = found
    return (
      <>
        <p className="share__note is-warning" role="status">
          {refusal === 'unreadable' ? 'These versions could not be compared here. Open each of them to see what changed.' : refusal === 'signed-out' ? 'Sign in again to see what changed.' : shareRefusalReason(refusal, 'open')}
        </p>
        <button type="button" className="button" onClick={() => { setFound(null); setTries(tries + 1) }}>Compare again</button>
      </>
    )
  }
  if (found.changes.length === 0) {
    return (
      <p className="share__note" role="status">
        {found.isSame ? `Version ${to} is the same as version ${from}.` : 'The blocks, connections and settings are the same. Something else is different, such as the layout, a comment or a flow.'}
      </p>
    )
  }
  return found.changes.map((change) => <DiagramChanges key={change.id} change={change} isOnly={found.changes.length === 1} />)
}

function DiagramChanges({ change: { name, kind, delta }, isOnly }: { change: DiagramChange; isOnly: boolean }) {
  if (delta === undefined) return <p className="share__note">The diagram “{name}” was {kind}.</p>
  return (
    <section className="review-changes" aria-label={name || 'The diagram'}>
      {!isOnly && <h4 className="version-review__diagram">{name || 'The main diagram'}</h4>}
      <DeltaGroups delta={delta} />
    </section>
  )
}
