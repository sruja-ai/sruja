import { X } from 'lucide-react'
import { useEffect } from 'react'
import type { KeyboardEvent, MouseEvent } from 'react'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { WALKTHROUGH_STAGES, useWalkthrough } from '../state/walkthrough.ts'
import { IconButton } from './IconButton.tsx'
import { tipsFor } from './tips.ts'
import { WALKTHROUGH_AWAY, WALKTHROUGH_OFFER, WALKTHROUGH_REFUSED, putTheWalkthroughAway, showWalkthroughQuestion, showWalkthroughTimeoutField, startOwnDiagramAfterWalkthrough, startWalkthrough, walkthroughConnection, walkthroughConnectionName, walkthroughStage, walkthroughStep, walkthroughWords } from './walkthrough.ts'
import './walkthrough.css'

/** Whether an activation came from the keys: a pointer's click has a count of its own, and the keys have none. */
const byKeys = (event: MouseEvent<HTMLButtonElement>) => event.detail === 0

/**
 * The bar of the first review (#243), in the row of the tips above the panels and the canvas, so it covers nothing and
 * nothing covers it. On a first visit it offers the walkthrough and opens nothing until it is chosen; chosen, it says one
 * step at a time how to resolve one question of the sample, moving on as the diagram shows a step done, and it can be put
 * away at any point. While a talk is on it is not on show, and it comes back as it was afterwards.
 */
export function WalkthroughBar() {
  const offered = useUi((state) => state.tips)
  const presenting = useUi((state) => state.presenting !== null)
  const at = useWalkthrough((state) => state.at)
  const sampleRefused = useWalkthrough((state) => state.sampleRefused)

  if (presenting || (at === null && !offered)) return null
  return (
    // The canvas leaves Escape to what is focused inside (canvas/keyboard.ts).
    <section className="tips walkthrough" aria-label="Walkthrough of a first review" data-handles-escape onKeyDown={putAwayOnEscape}>
      {at === null ? <WalkthroughOffer refused={sampleRefused} /> : <WalkthroughStep reached={at} />}
    </section>
  )
}

/** The offer: what the walkthrough is, the way to take it, and the way to put it away for good. */
function WalkthroughOffer({ refused }: { refused: boolean }) {
  return (
    <>
      <p className="walkthrough__text">{refused ? WALKTHROUGH_REFUSED : WALKTHROUGH_OFFER}</p>
      <div className="tips__end">
        <button type="button" className="button button--primary walkthrough__action" onClick={() => void startWalkthrough()}>
          Take the walkthrough
        </button>
        <button type="button" className="button" onClick={putTheWalkthroughAway}>
          Not now
        </button>
      </div>
    </>
  )
}

/** One step of the walkthrough: what to do, the way to be shown where, and the way out. */
function WalkthroughStep({ reached }: { reached: number }) {
  const model = useDiagram((state) => state.model)
  const findings = useDiagram((state) => state.findings)
  const selected = useUi((state) => state.selected)
  const tab = useUi((state) => state.tab)
  const paletteOpen = useUi((state) => state.paletteOpen)
  const viewOnly = useUi((state) => state.viewOnly)
  const openId = useDiagrams((state) => state.id)
  const sampleId = useWalkthrough((state) => state.sampleId)
  // What the diagram says is read only on the sample: another diagram on screen is not a step backwards.
  const connection = sampleId === openId ? walkthroughConnection(model) : null
  const stage = connection === null ? WALKTHROUGH_STAGES[reached]! : walkthroughStep(reached, walkthroughStage(model, selected, tab, connection))
  useEffect(() => useWalkthrough.getState().reach(stage), [stage])

  const done = stage === 'done'
  const said = done
    ? walkthroughWords('done', '', connection === null ? null : findings.length)
    : connection === null
      ? WALKTHROUGH_AWAY
      : walkthroughWords(stage, walkthroughConnectionName(model, connection), findings.length)
  const steps = WALKTHROUGH_STAGES.length - 1

  return (
    <>
      <p className="walkthrough__text" aria-live="polite">
        <span className="walkthrough__step">{done ? 'Done' : `Step ${WALKTHROUGH_STAGES.indexOf(stage) + 1} of ${steps}`}</span>
        {said}
      </p>
      {done && (
        <ul className="tips__list" aria-label="Where to go next">
          {tipsFor(paletteOpen, viewOnly).map(([name, text]) => (
            <li key={name} className="tips__item">
              <strong className="tips__name">{name}</strong> {text}
            </li>
          ))}
        </ul>
      )}
      <div className="tips__end">
        {done ? (
          <>
            <button type="button" className="button button--primary walkthrough__action" onClick={() => void startOwnDiagramAfterWalkthrough()}>
              Start my own diagram
            </button>
            <button type="button" className="button" onClick={putTheWalkthroughAway}>
              Done
            </button>
          </>
        ) : (
          <>
            {stage === 'timeout' ? (
              <button type="button" className="button walkthrough__action" onClick={(event) => showWalkthroughTimeoutField(byKeys(event))}>
                Show the Timeout field
              </button>
            ) : (
              <button type="button" className="button walkthrough__action" onClick={(event) => void showWalkthroughQuestion(byKeys(event))}>
                Show the question
              </button>
            )}
            <IconButton label="Put the walkthrough away" onClick={putTheWalkthroughAway}>
              <X size={16} />
            </IconButton>
          </>
        )}
      </div>
    </>
  )
}

/** Escape inside the bar puts it away; the canvas leaves the selection as it is. */
function putAwayOnEscape(event: KeyboardEvent<HTMLElement>) {
  if (event.key === 'Escape') putTheWalkthroughAway()
}
