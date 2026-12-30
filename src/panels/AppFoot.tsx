import { Suspense } from 'react'
import { lazyPart } from './lazyPart.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useTeamLinkRevision } from '../state/publishOffer.ts'
import { teamHolderOf } from '../state/teamOrigin.ts'
import { useUi } from '../state/ui.ts'
import { BrowserReviewStatus } from './BrowserReviewAsk.tsx'
import { StatusBar } from './StatusBar.tsx'
import { VersionBarFor } from './VersionBar.tsx'

const LiveBar = import.meta.env.VITE_LIVE_SESSIONS === '1' ? lazyPart(() => import('../live/LiveBar.tsx').then(part => ({ default: part.LiveBar }))) : null

/**
 * The foot of the page: what a copy of a team link is told of a newer version, over the line of status of the drawing.
 * The notice is the same one on the drawing and on the Overview, so moving between them asks the service nothing again.
 */
export function AppFoot() {
  const openId = useDiagrams((state) => state.id)
  const presenting = useUi((state) => state.presenting !== null)
  const overview = useUi((state) => state.overview)
  useTeamLinkRevision()
  if (presenting) return <BrowserReviewStatus />
  const holder = teamHolderOf(openId)
  return (
    <div className="app__foot">
      <BrowserReviewStatus />
      {/* Kept while moving inside a copy, so what it asked of the service stands. */}
      <VersionBarFor key={holder?.id ?? openId} />
      {LiveBar && holder?.id === openId && !overview && <Suspense fallback={null}><LiveBar key={openId} id={openId} /></Suspense>}
      {!overview && <StatusBar />}
    </div>
  )
}
