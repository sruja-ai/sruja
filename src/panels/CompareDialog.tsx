import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { loadSaved, pageStorage } from '../io/storage.ts'
import { AccountPlans } from './AccountPlans.tsx'
import { savedPairs, type PlanPair } from '../io/targetHistory.ts'
import '../canvas/banner.css'
import '../canvas/comparison.css'
import { compareWith, markedBlocks } from '../canvas/comparisonMarks.ts'
import type { DiagramSummary } from '../io/storage.ts'
import type { Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { useDiagram } from '../state/store.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { sameValue } from '../io/designDiff.ts'
import type { PlanLabel } from '../state/uiCanvas.ts'
import { useUi } from '../state/ui.ts'
import type { CompareMode } from '../state/uiSheets.ts'
import { Dialog } from './Dialog.tsx'
import { lazyPart } from './lazyPart.ts'
import { TargetPicker } from './TargetPicker.tsx'
import { ComparisonResult } from './ComparisonResult.tsx'
import { AgentProposal, DiagramProposal } from './ProposedChange.tsx'
import { CompareDeployed } from './CompareDeployed.tsx'
import { comparableDiagrams } from './compareChoices.ts'
import { movedIndex, TAB_ARROWS } from './movedIndex.ts'

const CompareResources = lazyPart(() => import('./CompareResources.tsx').then((part) => ({ default: part.CompareResources })))

const COMPARE_TABS: readonly { mode: CompareMode; label: string }[] = [
  { mode: 'diagrams', label: 'Another diagram' },
  { mode: 'target', label: 'Current vs target' },
  { mode: 'deployed', label: 'What is deployed' },
  { mode: 'resources', label: 'Resource inventory' },
  { mode: 'proposal', label: 'Agent handoff' },
]

/**
 * The case for a change, said by the review itself (story 7): the open design against another one in
 * this browser, which is where the proposed design is drawn. The questions the change settles, the
 * ones both designs are asked, and the ones the change takes on — each with its strength and what it
 * is about.
 */

export function CompareDialog() {
  const open = useUi((state) => state.comparing)
  const id = useDiagrams(state => state.id)
  if (!open) return null
  return <CompareForm key={id} />
}

/** The saved drawing of a diagram in this browser, or null when it is no longer kept. */
function modelOf(id: string): Model | null {
  return loadSaved(pageStorage()).saved?.diagrams.find((diagram) => diagram.id === id)?.model ?? null
}

function CompareForm() {
  const guardRef = useRef<(() => boolean) | null>(null)
  const canLeave = () => guardRef.current?.() ?? true
  const mine = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const openId = useDiagrams((state) => state.id)
  const listing = useDiagrams((state) => state.listing)
  const mode = useUi((state) => state.compareMode)
  const openName = useDiagrams(state => state.name)
  const marked = useUi(state => state.comparisonShown)
  const markedId = marked?.otherId
  const [reverse, setReverse] = useState(marked?.openRole === 'target')
  const others = useMemo(() => comparableDiagrams(listing, loadSaved(pageStorage()).saved, openId, markedId), [listing, openId, markedId])
  // The design picked to compare against: its summary while it is only a name, its drawing once read back.
  // It opens on the design marked on the canvas, if there is one, so the banner leads back to the same comparison.
  const [picked, setPicked] = useState<DiagramSummary | null>(() => others.find((diagram) => diagram.id === markedId) ?? null)
  const [other, setOther] = useState<Model | null>(() => (picked ? modelOf(picked.id) : null))

  const pick = (summary: DiagramSummary) => {
    setPicked(summary)
    setOther(modelOf(summary.id))
  }

  const [plans, setPlans] = useState<PlanPair[]>([])
  const [refresh, setRefresh] = useState(0)
  useEffect(() => {
    if (mode !== 'target') return
    let active = true
    void savedPairs(openId).then(pairs => {
      if (!active) return
      const available = pairs.filter(pair => others.some(option => option.id === (pair.currentId === openId ? pair.targetId : pair.currentId)))
      setPlans(available)
      // Never replace a manual choice or a return from the comparison banner.
      if (!picked && available.length === 1) {
        const pair = available[0]!
        const reversed = pair.targetId === openId
        const choice = others.find(option => option.id === (reversed ? pair.currentId : pair.targetId))
        if (choice) {
          setPicked(choice)
          setOther(modelOf(choice.id))
          setReverse(reversed)
        }
      }
    }).catch(() => { if (active) setPlans([]) })
    return () => { active = false }
  }, [mode, openId, others, picked, refresh])

  const labels = marked?.plan?.base === mine && marked.otherId === picked?.id &&
    marked.openRole === (reverse ? 'target' : 'current') && sameValue(marked.plan.other, other)
    ? marked.plan.labels : undefined

  const showOnDiagram = (otherPacks: readonly PackManifest[], labels?: readonly PlanLabel[]) => {
    if (!picked || !other) return
    const ui = useUi.getState()
    const design = { model: other, packs: otherPacks }
    const marksFor = compareWith(design, mode === 'target')
    const openRole = mode === 'target' ? (reverse ? 'target' : 'current') : undefined
    ui.setComparisonShown({ otherId: picked.id, otherName: picked.name, marksFor, openRole,
      plan: labels?.length ? { base: mine, other, labels } : undefined })
    if (ui.overview) ui.setOverview(false)
    // A difference outside the view would be marked where nobody sees it, so the view moves when one is.
    const marked = markedBlocks(mine, marksFor({ model: mine, packs }))
    ui.setShowRequest(marked)
    ui.setComparing(false)
  }

  const pair = picked ? (reverse ? { currentId: picked.id, targetId: openId } : { currentId: openId, targetId: picked.id }) : undefined
  const showPlans = plans.some(link => link.currentId !== pair?.currentId || link.targetId !== pair?.targetId)
  return (
    <Dialog wide={mode === 'target'} title="Compare designs" onClose={() => { if (canLeave()) useUi.getState().setComparing(false) }}>
      <div className="compare">
        <CompareTabs mode={mode} canLeave={canLeave} />
        <div id="compare-tab-panel" role="tabpanel" aria-labelledby={`compare-tab-${mode}`}>
          {mode === 'target' ? (
            <AccountPlans guardRef={guardRef}>
              {showPlans && <label className="target-resume">Saved plans
                <select className="text-input" name="resume-plan" value="" onChange={event => {
                  const pair = plans[Number(event.target.value)]
                  if (!pair) return
                  const reversed = pair.targetId === openId
                  const choice = others.find(option => option.id === (reversed ? pair.currentId : pair.targetId))
                  if (choice) {
                    setReverse(reversed)
                    pick(choice)
                  }
                }}>
                  <option value="" disabled>Choose a saved plan</option>
                  {plans.map(({ currentId, targetId }, index) => {
                    const name = (id: string) => id === openId ? openName : others.find(option => option.id === id)?.name
                    return <option key={index} value={index}>{name(currentId)} → {name(targetId)}</option>
                  })}
                </select>
              </label>}
              <TargetPicker openName={openName} options={others} picked={picked} pick={pick} reverse={reverse} swap={() => setReverse(!reverse)} />
              {picked && !other && <p role="alert">This diagram is no longer available. Choose another diagram.</p>}
              {picked && other && (
                <ComparisonResult key={JSON.stringify([picked.id, reverse])} mine={mine} other={other} packs={packs}
                  otherName={picked.name} withDrawing onShow={showOnDiagram} evolution={{ openName, reverse, labels,
                    pair,
                    onSaved: () => {
                      if (marked?.openRole && marked.otherId === picked.id) useUi.getState().setComparisonShown(null)
                      setRefresh(value => value + 1)
                    } }} />
              )}
            </AccountPlans>
          ) : mode === 'proposal' ? (
            <AgentProposal key={openId} mine={mine} packs={packs} />
          ) : mode === 'resources' ? (
            <Suspense fallback={<p className="dialog__text" role="status">Loading inventory comparison…</p>}>
              <CompareResources key={openId} mine={mine} packs={packs} diagramId={openId} />
            </Suspense>
          ) : mode === 'deployed' ? (
            <CompareDeployed mine={mine} packs={packs} />
          ) : others.length === 0 ? (
            <div className="dialog__form">
              <p className="dialog__text">To compare two designs, duplicate this diagram in the Library and edit the copy.</p>
              <button type="button" className="button button--primary" onClick={() => {
                if (!canLeave()) return
                const ui = useUi.getState()
                ui.setComparing(false)
                ui.setLibrary(true)
              }}>Open Library</button>
            </div>
          ) : (
            <>
              <p className="dialog__text">Select a design to compare diagrams and review questions.</p>
              <ul className="compare__picker">
                {others.map((diagram) => (
                  <li key={diagram.id}>
                    <button type="button" className={picked?.id === diagram.id ? 'compare__choice is-picked' : 'compare__choice'} onClick={() => pick(diagram)}>
                      {diagram.name}
                    </button>
                  </li>
                ))}
              </ul>
              {/* A pick of its own is a result of its own: brought into view from the first, and again for the next pick. */}
              {picked && other && <DiagramProposal key={`proposal-${picked.id}`} mine={mine} other={other} packs={packs} name={picked.name} />}
              {picked && other && <ComparisonResult key={picked.id} mine={mine} other={other} packs={packs} otherName={picked.name} withDrawing onShow={showOnDiagram} />}
            </>
          )}
        </div>
      </div>
    </Dialog>
  )
}

function CompareTabs({ mode, canLeave }: { mode: CompareMode; canLeave: () => boolean }) {
  const choose = (tab: CompareMode) => {
    if (tab !== mode && !canLeave()) return false
    useUi.getState().setComparing(true, tab)
    return true
  }
  return (
    <div className="describe__tabs" role="tablist" aria-label="What to compare against">
      {COMPARE_TABS.map((tab, index) => (
        <button key={tab.mode} id={`compare-tab-${tab.mode}`} type="button" role="tab" aria-controls="compare-tab-panel"
          aria-selected={mode === tab.mode} tabIndex={mode === tab.mode ? 0 : -1}
          className={`describe__tab${mode === tab.mode ? ' is-chosen' : ''}`}
          onClick={() => choose(tab.mode)} onKeyDown={(event) => {
            const next = movedIndex(event.key, index, COMPARE_TABS.length, TAB_ARROWS)
            if (next === undefined) return
            event.preventDefault()
            const target = COMPARE_TABS[next]!.mode
            if (!choose(target)) return
            document.getElementById(`compare-tab-${target}`)?.focus()
          }}>
          {tab.label}
        </button>
      ))}
    </div>
  )
}

