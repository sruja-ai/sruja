import type { openFindingProperties } from './reviewFocus.ts'
import type { Translate } from '../i18n/catalog.ts'
import { X } from 'lucide-react'
import { useEffect } from 'react'
import type { MouseEvent } from 'react'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { useViewOnlyChrome } from '../state/editingLock.ts'
import { WALKTHROUGH_STAGES, useWalkthrough } from '../state/walkthrough.ts'
import { IconButton } from './IconButton.tsx'
import { tipsFor } from './tips.ts'
import { showWalkthroughQuestion, showWalkthroughTimeoutField, walkthroughConnection, walkthroughConnectionName, walkthroughStage, walkthroughStep, walkthroughWords } from './walkthrough.ts'

/** Whether an activation came from the keys: a pointer's click has a count of its own, and the keys have none. Where nothing is given, the keys are assumed, as a sheet drawn plainly has no event to go by. */
const byKeys = (event?: MouseEvent<HTMLButtonElement>) => (event?.detail ?? 0) === 0

/** One step of the walkthrough, in the language of the screen: what to do, the way to be shown where, and the way out. */
export function WalkthroughStep({ reached, dismiss, startOwn, openProperties, t }: { openProperties: typeof openFindingProperties; startOwn: () => Promise<void>; reached: number; dismiss: (event?: MouseEvent<HTMLButtonElement>) => void; t: Translate }) {
  // The action only exists once this part has loaded.
  useEffect(() => {
    requestAnimationFrame(() => document.querySelector<HTMLElement>('.walkthrough__action')?.focus())
  }, [])
  const model = useDiagram((state) => state.model)
  const findings = useDiagram((state) => state.findings)
  const selected = useUi((state) => state.selected)
  const tab = useUi((state) => state.tab)
  const paletteOpen = useUi((state) => state.paletteOpen)
  const viewOnly = useViewOnlyChrome()
  const openId = useDiagrams((state) => state.id)
  const sampleId = useWalkthrough((state) => state.sampleId)
  // What the diagram says is read only on the sample: another diagram on screen is not a step backwards.
  const connection = sampleId === openId ? walkthroughConnection(model) : null
  const stage = connection === null ? WALKTHROUGH_STAGES[reached]! : walkthroughStep(reached, walkthroughStage(model, selected, tab, connection))
  useEffect(() => useWalkthrough.getState().reach(stage), [stage])

  const done = stage === 'done'
  const said = done
    ? walkthroughWords(t, 'done', '', connection === null ? null : findings.length)
    : connection === null
      ? t('walkthrough.away')
      : walkthroughWords(t, stage, walkthroughConnectionName(model, connection), findings.length)
  const steps = WALKTHROUGH_STAGES.length - 1

  return (
    <>
      <p className="walkthrough__text" aria-live="polite">
        <span className="walkthrough__step">{done ? t('walkthrough.done') : t('walkthrough.step', { step: WALKTHROUGH_STAGES.indexOf(stage) + 1, total: steps })}</span>
        {said}
      </p>
      {done && (
        <ul className="tips__list" aria-label={t('walkthrough.whereNext')}>
          {tipsFor(t, paletteOpen, viewOnly).map(([name, text]) => (
            <li key={name} className="tips__item">
              <strong className="tips__name">{name}</strong> {text}
            </li>
          ))}
        </ul>
      )}
      <div className="tips__end">
        {done ? (
          <>
            <button type="button" className="button button--primary walkthrough__action" onClick={() => void startOwn()}>
              {t('walkthrough.startOwn')}
            </button>
            <button type="button" className="button" onClick={dismiss}>
              {t('walkthrough.done')}
            </button>
          </>
        ) : (
          <>
            {stage === 'timeout' ? (
              <button type="button" className="button walkthrough__action" onClick={(event) => void showWalkthroughTimeoutField(byKeys(event), openProperties)}>
                {t('walkthrough.showTimeoutField')}
              </button>
            ) : (
              <button type="button" className="button walkthrough__action" onClick={(event) => void showWalkthroughQuestion(byKeys(event))}>
                {t('walkthrough.showQuestion')}
              </button>
            )}
            <IconButton label={t('walkthrough.putAway')} onClick={dismiss}>
              <X size={16} />
            </IconButton>
          </>
        )}
      </div>
    </>
  )
}
