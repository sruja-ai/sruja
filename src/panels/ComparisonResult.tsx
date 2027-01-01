import type { PlanPair } from '../io/targetHistory.ts'
import { DecisionChanges } from './DecisionChanges.tsx'
import { useEffect, useMemo, useState } from 'react'
import { aboutOf, compareDesigns } from '../io/compare.ts'
import type { Model } from '../model/types.ts'
import { otherPacksOf, packsOfModel } from '../packs/appRegistry.ts'
import type { PackManifest } from '../packs/types.ts'
import { severityLabel } from '../rules/severity.ts'
import { presentationKey } from '../rules/engine.ts'
import type { Question } from '../rules/engine.ts'
import type { PlanLabel } from '../state/uiCanvas.ts'
import { TargetPlan } from './TargetPlan.tsx'
import { DrawingDifferences } from './DrawingDifferences.tsx'

/*
 * What a comparison reads out (story 7): the questions the change settles, the ones both designs are
 * asked, and the ones it adds — each said in the names of the design the review asked it of, and
 * shared by the two ways of comparing: another diagram, and what is deployed.
 */

/** One group of the comparison: its heading says what the group means for the change, and its questions are said in the names of the design the review asked them of — this one for what it settles and keeps, the other for what it adds. */
function ComparisonGroup({ title, questions, names, empty }: { title: string; questions: readonly Question[]; names: Model; empty: string }) {
  return (
    <section className="compare__group" aria-label={title}>
      <h3 className="compare__group-title">
        {title} <span className="compare__group-count">{questions.length === 0 ? 'nothing' : questions.length}</span>
      </h3>
      {questions.length === 0 ? (
        <p className="compare__empty">{empty}</p>
      ) : (
        <ul className="compare__list">
          {questions.map((question) => (
            <li key={presentationKey(question)} className="compare__row">
              <span className={`compare__severity is-${question.severity}`}>{severityLabel(question.severity)}</span>
              <span className="compare__question">
                {question.question}
                <span className="compare__about"> — {aboutOf(names, question)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

type ComparisonResultProps = {
  mine: Model
  other: Model
  packs: readonly PackManifest[]
  otherName: string
  /** Lists the blocks and connections that differ above the questions. Left off for deployed files, which have a list of their own to accept from. */
  withDrawing?: boolean
  evolution?: { openName: string; reverse: boolean; labels?: readonly PlanLabel[]; pair?: PlanPair; onSaved?: () => void }
  /** Marks the differences on the open diagram. It is given the packs the other design was read with. */
  onShow?: (otherPacks: readonly PackManifest[], labels?: readonly PlanLabel[]) => void
}

export function ComparisonResult({ mine, other, packs, otherName, withDrawing = false, onShow, evolution }: ComparisonResultProps) {
  // The other design is asked with the packs it reads — those of its list, and one made up for the block types it
  // defines. The packs of the build are read the first time something asks for one, so they are asked for here: the
  // drawing on screen may never have asked, and the other design is still read as it lists its packs.
  const [otherPacks, setOtherPacks] = useState<readonly PackManifest[]>(() => packsOfModel(other))
  useEffect(() => {
    let live = true
    void otherPacksOf(other)
      .then((read) => {
        if (live) setOtherPacks(read)
      })
      .catch(() => {
        // The packs of the build could not be read: the comparison stands on what this drawing can name, which is core alone.
      })
    return () => {
      live = false
    }
  }, [other])
  const reverse = evolution?.reverse
  const current = reverse ? other : mine
  const target = reverse ? mine : other
  const currentPacks = reverse ? otherPacks : packs
  const targetPacks = reverse ? packs : otherPacks
  const said = useMemo(() => compareDesigns(current, target, currentPacks, targetPacks), [current, target, currentPacks, targetPacks])
  return (
    <div className="compare__result">
      {evolution && <TargetPlan current={{ model: current, packs: currentPacks }} target={{ model: target, packs: targetPacks }}
        currentName={reverse ? otherName : evolution.openName} targetName={reverse ? evolution.openName : otherName}
        pair={evolution.pair} onSaved={evolution.onSaved} reverse={evolution.reverse} labels={evolution.labels} onShow={onShow && (labels => onShow(otherPacks, labels))} />}
      {withDrawing && !evolution && <DrawingDifferences mine={mine} other={other} packs={packs} otherPacks={otherPacks} otherName={otherName} onShow={onShow && (() => onShow(otherPacks))} />}
      {withDrawing && said.decisions && <DecisionChanges changes={said.decisions} />}
      {withDrawing && said.policies && (
        <section className="compare__group" aria-label="Policy changes">
          <h3 className="compare__group-title">Policy changes</h3>
          <ul className="compare__list">
            {said.policies.map((line, index) => <li key={index} className="compare__difference">{line}</li>)}
          </ul>
        </section>
      )}
      {said.withdrawn && (
        <>
          <ComparisonGroup title="Hidden by review changes" questions={said.withdrawn} names={current} empty="" />
          <p className="compare__about">These questions still apply under the earlier settings. Check for removed policies, changed rules or dismissals.</p>
        </>
      )}
      {evolution && <ComparisonGroup title="New in target" questions={said.added} names={target} empty="No new questions." />}
      {said.unverified.length > 0 && (
        <ComparisonGroup title={evolution ? 'Unverified in target · retry count missing' : `Unverified in ${otherName}: a retry count is not recorded`} questions={said.unverified} names={current} empty="" />
      )}
      <ComparisonGroup title={evolution ? 'No longer raised in target' : `Settled by ${otherName}`} questions={said.settled} names={current}
        empty={evolution ? 'No questions in this group.' : said.unverified.length > 0 || said.withdrawn ? 'Nothing is settled.' : 'Nothing is settled: every question this design is asked, the other is asked too.'} />
      <ComparisonGroup title="Asked by both designs" questions={said.kept} names={current} empty={evolution ? 'No shared questions.' : 'The change answers none of the questions that stay.'} />
      {!evolution && <ComparisonGroup title={`Added by ${otherName}`} questions={said.added} names={other} empty="The change asks nothing new." />}
    </div>
  )
}
