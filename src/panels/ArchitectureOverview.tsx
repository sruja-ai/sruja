import { useEffect, useMemo, useState } from 'react'
import { assumptionCount } from '../canvas/factState.ts'
import { questionWords } from '../io/reviewCounts.ts'
import type { StoredDiagram } from '../io/storage.ts'
import type { SystemReview } from '../io/systemReview.ts'
import { counted } from '../model/notes.ts'
import type { Model } from '../model/types.ts'
import { keptSaved, useDiagrams } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'
import { ArrowRight } from 'lucide-react'
import { openOverviewTab } from './overviewTabs.ts'
import { DiagramActions } from './ChangesPanel.tsx'
import { comparableDiagrams } from './compareChoices.ts'
import { jumpTo } from './overviewJump.ts'
import { evidenceWordOf, questionRowsOf } from './overviewOps.ts'
import { overviewMaturity } from './overviewMaturity.ts'
import './architectureOverview.css'

type Props = {
  review: SystemReview
  members: readonly StoredDiagram[]
  openId: string
  openName: string
  model: Model
}

/** Use the same question order and target keys as Review. Only the actions on the right use the open diagram. */
export function ArchitectureOverview({ review, members, openId, openName, model }: Props) {
  const first = useMemo(() => questionRowsOf(review.diagrams, members).find(row => row.targets.length), [review, members])
  const target = first?.targets[0]
  const evidence = first && target && evidenceWordOf(members, first.diagramId, target.targetId)
  const listing = useDiagrams(state => state.listing)
  const choices = useMemo(() => comparableDiagrams(listing, keptSaved(listing), openId), [listing, openId])
  const comparing = useUi(state => state.comparing)
  const [planRead, setPlanRead] = useState<{ choices: typeof choices; count: number }>()
  const planCount = planRead?.choices === choices ? planRead.count : 0
  useEffect(() => {
    if (comparing) return
    let active = true
    void import('../io/targetHistory.ts').then(module => module.savedPairs(openId)).then(pairs => {
      const ids = new Set(choices.map(choice => choice.id))
      const count = pairs.filter(pair => ids.has(pair.currentId === openId ? pair.targetId : pair.currentId)).length
      if (active) setPlanRead({ choices, count })
    }).catch(() => { if (active) setPlanRead(undefined) })
    return () => { active = false }
  }, [comparing, openId, choices])
  const planLabel = planCount ? planCount + (planCount === 1 ? ' saved plan' : ' saved plans')
    : choices.length ? 'Choose a saved design' : 'How to create a target'
  const { blocks } = counted(model.nodes)
  const assumptions = assumptionCount(model)
  const [refresh, setRefresh] = useState(0)
  const maturity = useMaturitySummary(openId, model, refresh)
  if (!blocks && !first) return null
  return <section className="architecture-overview" aria-label="Architecture overview">
    <div className="architecture-priority">
      <div className="architecture-kicker">System review · {questionWords(review.counts)}</div>
      {first && target ? <>
        <h3>{first.question}</h3>
        <p>
          {first.diagramId !== openId && first.diagramName + ' · '}{target.name}
          {evidence === 'unconfirmed' && ' · Unconfirmed'}
          {evidence === 'unknown' && ' · Unknown'}
        </p>
        <div className="architecture-links">
          <button type="button" className="button button--primary" onClick={event =>
            void jumpTo(first.diagramId, target.targetId, target.key, members, event.detail > 0)}>Review now</button>
          <button type="button" className="button" onClick={() => openOverviewTab('review')}>All questions</button>
        </div>
      </> : review.total ? <>
        <h3>Open questions across this system</h3>
        <div className="architecture-links">
          <button type="button" className="button button--primary" onClick={() => openOverviewTab('review')}>All questions</button>
        </div>
      </> : <>
        <h3>No open questions</h3>
        <p>Check the drawing against your source files before relying on it.</p>
      </>}
    </div>
    <div className="architecture-tools">
      <div className="architecture-tools__heading">
        <h3>Open diagram · {openName}</h3>
        <button type="button" onClick={() => openOverviewTab('changes')}>All changes <ArrowRight size={16} aria-hidden="true" /></button>
      </div>
      <p>{blocks} {blocks === 1 ? 'block' : 'blocks'} · {model.edges.length} {model.edges.length === 1 ? 'connection' : 'connections'} · {assumptions} {assumptions === 1 ? 'item' : 'items'} with assumptions</p>
      <DiagramActions onAssessed={() => setRefresh(value => value + 1)} maturity={maturity} target={planLabel} />
    </div>
  </section>
}

function useMaturitySummary(id: string, model: Model, generation: number) {
  const [read, setRead] = useState<{ id: string; model: Model; label: string }>()
  useEffect(() => {
    let active = true
    async function refresh() {
      const [{ maturityHistory }, { draftRevision }] = await Promise.all([
        import('../io/maturityHistory.ts'), import('../io/proposedChange.ts'),
      ])
      const [history, revision] = await Promise.all([maturityHistory(id), draftRevision(model)])
      return overviewMaturity(history, revision)
    }
    void refresh().catch(() => 'Local history unavailable').then(label => {
      if (active) setRead({ id, model, label })
    })
    return () => { active = false }
  }, [id, model, generation])
  return read?.id === id && read.model === model ? read.label : 'Reading local history…'
}
