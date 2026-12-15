import { useEffect, useMemo, useRef, useState } from 'react'
import { aboutOf, compareDesigns } from '../io/compare.ts'
import { loadSaved, pageStorage } from '../io/storage.ts'
import { otherPacksOf } from '../io/compare.ts'
import type { Model } from '../model/types.ts'
import { packsOfModel } from '../packs/registry.ts'
import type { PackManifest } from '../packs/types.ts'
import { severityLabel } from '../rules/severity.ts'
import { askedKey } from '../rules/engine.ts'
import type { Asked } from '../rules/engine.ts'
import { useDiagram } from '../state/store.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'
import type { DiagramSummary } from '../io/storage.ts'
import { Dialog } from './Dialog.tsx'

/**
 * The case for a change, said by the review itself (story 7): the open design against another one in
 * this browser, which is where the proposed design is drawn. The questions the change settles, the
 * ones both designs are asked, and the ones the change takes on — each with its strength and what it
 * is about.
 */

export function CompareDialog() {
  const open = useUi((state) => state.comparing)
  if (!open) return null
  return <CompareForm />
}

function CompareForm() {
  const mine = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const openId = useDiagrams((state) => state.id)
  const listing = useDiagrams((state) => state.listing)
  const others = listing.filter((diagram) => diagram.id !== openId)
  // The design picked to compare against: its summary while it is only a name, its drawing once read back.
  const [picked, setPicked] = useState<DiagramSummary | null>(null)
  const [other, setOther] = useState<Model | null>(null)

  const pick = (summary: DiagramSummary) => {
    const saved = loadSaved(pageStorage()).saved
    const found = saved?.diagrams.find((diagram) => diagram.id === summary.id)
    setPicked(summary)
    setOther(found?.model ?? null)
  }

  return (
    <Dialog title="Compare designs" onClose={() => useUi.getState().setComparing(false)}>
      <div className="compare">
        {others.length === 0 ? (
          <p className="dialog__text">
            There is no other diagram here yet. Draw the proposed design as its own diagram, and compare against it from here.
          </p>
        ) : (
          <>
            <p className="dialog__text">Pick the design to compare against. The review runs on both, and says what the change settles, keeps and adds.</p>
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
            {picked && other && <ComparisonResult key={picked.id} mine={mine} other={other} packs={packs} otherName={picked.name} />}
          </>
        )}
      </div>
    </Dialog>
  )
}

/** One group of the comparison: its heading says what the group means for the change, and its questions are said in the names of the design the review asked them of — this one for what it settles and keeps, the other for what it adds. */
function ComparisonGroup({ title, asked, names, empty }: { title: string; asked: readonly Asked[]; names: Model; empty: string }) {
  return (
    <section className="compare__group" aria-label={title}>
      <h3 className="compare__group-title">
        {title} <span className="compare__group-count">{asked.length === 0 ? 'nothing' : asked.length}</span>
      </h3>
      {asked.length === 0 ? (
        <p className="compare__empty">{empty}</p>
      ) : (
        <ul className="compare__list">
          {asked.map((question) => (
            <li key={askedKey(question)} className="compare__row">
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

export function ComparisonResult({ mine, other, packs, otherName }: { mine: Model; other: Model; packs: readonly PackManifest[]; otherName: string }) {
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
  const said = useMemo(() => compareDesigns(mine, other, packs, otherPacks), [mine, other, packs, otherPacks])
  const at = useRef<HTMLDivElement>(null)
  // The result is drawn below the list, out of sight once the list fills the sheet: a pick brings it into view,
  // and the focus stays in the list, so whoever picked with the keys keeps their place in it.
  useEffect(() => {
    const shown = at.current
    if (!shown) return
    shown.scrollIntoView({ block: 'nearest' })
  }, [])
  return (
    <div className="compare__result" ref={at}>
      <ComparisonGroup title={`Settled by ${otherName}`} asked={said.settled} names={mine} empty="Nothing is settled: every question this design is asked, the other is asked too." />
      <ComparisonGroup title="Asked by both designs" asked={said.kept} names={mine} empty="The change answers none of the questions that stay." />
      <ComparisonGroup title={`Added by ${otherName}`} asked={said.added} names={other} empty="The change asks nothing new." />
    </div>
  )
}
