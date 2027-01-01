import { ChevronLeft, ChevronRight, CornerUpLeft, Crosshair, Expand, Layers, Pause, Play, RotateCcw, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flowsOf, stepsOf } from '../model/flows.ts'
import { stepContextOf } from '../io/stepContext.ts'
import { toggleAutoPlay, useAutoPlay } from '../state/autoPlay.ts'
import { fillScreen, goToStep, leaveDiagram, presentFlow, stageWhileAway, stepPresentation, stopPresenting, useStage } from '../state/playback.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { usePresentFocus } from '../canvas/presentFocus.ts'
import { IconButton } from './IconButton.tsx'
import './present.css'

/**
 * What the presenter and the audience see while a scenario plays: the step's words to read, and one
 * compact row to play the talk with — the scenario chosen, the way along it, the whole architecture
 * on demand, and the way out. It floats at the foot of the canvas, and while it is there nothing
 * else of the editor is on show.
 *
 * The scenario can go into the diagram a block opens. The row then says which diagram is on screen,
 * and offers the presenter the way back to the step.
 */
export function PresentBar() {
  const model = useDiagram((state) => state.model)
  const follow = useUi((state) => state.followCamera)
  const presenting = useUi((state) => state.presenting)
  // Where the presentation is, and the diagram its scenario belongs to.
  const diagramName = useDiagrams((state) => state.name)
  const trail = useDiagrams((state) => state.trail)
  const home = trail.at(-1)?.name ?? ''
  const where = [...trail.map((stop) => stop.name), diagramName].join(' › ')
  // In a diagram the presentation went into, the step is read without the diagram the scenario belongs to.
  const stage = useStage() ?? (presenting ? stageWhileAway(presenting) : null)
  const flows = useMemo(() => flowsOf(model), [model])
  // The presenter went into this diagram by hand, so the step itself did not ask for it: the way back is offered.
  const wandered = presenting?.away?.by === 'presenter'
  const count = stage ? stepsOf(model, stage.flow).length : 0
  const index = stage?.index ?? 0
  const frame = stage?.frame
  // Whether the presenter has the whole architecture on, instead of the steps' own part of the diagram.
  const fullView = usePresentFocus((state) => state.full)
  // While the talk plays, a timer moves it on; any step taken by hand pauses it.
  useAutoPlay(stage)
  const playing = presenting?.playing === true
  const captionRef = useRef<HTMLDivElement>(null)
  const barRef = useRef<HTMLElement>(null)
  // The control that started the talk leaves the page with the rest of the editor. The bar takes the focus as a whole, not one
  // of its buttons, so Space plays or pauses and Enter still goes to the next step.
  const talk = presenting?.generation
  useEffect(() => {
    if (talk !== undefined) barRef.current?.focus({ preventScroll: true })
  }, [talk])
  const textRef = useRef<HTMLParagraphElement>(null)
  // Keep the live region mounted, but start each new caption at its first line.
  useLayoutEffect(() => {
    if (captionRef.current) captionRef.current.scrollTop = 0
  }, [stage?.flow.id, index])
  // After the last step the whole diagram is shown, and the scenario is over.
  const ended = frame?.step === undefined && index >= count

  // A talk started from a link, or one the browser would not give the screen to, runs in the window. The bar is its way to
  // the screen, where the browser has one to ask for: a phone's has not.
  const canFill = typeof document !== 'undefined' && typeof document.documentElement.requestFullscreen === 'function'
  const [filling, setFilling] = useState(() => typeof document !== 'undefined' && document.fullscreenElement !== null)
  useEffect(() => {
    const told = () => setFilling(document.fullscreenElement !== null)
    document.addEventListener('fullscreenchange', told)
    return () => document.removeEventListener('fullscreenchange', told)
  }, [])

  // What is read when the step says nothing: it is past the end, or its caption is still to be written.
  const caption = frame?.caption || (ended ? `The end of "${stage?.flow.name ?? ''}".` : 'No caption written yet for this step.')
  // What the step lights, read from the drawing (roadmap #176): owners, docs, decisions, what is out of action.
  const step = stage ? stepsOf(model, stage.flow)[index] : undefined
  const context = useMemo(() => (step === undefined || step.scene ? [] : stepContextOf(model, step)), [step, model])

  // WebKit needs an explicit tab stop to scroll a clipped caption with the keyboard.
  const [overflow, setOverflow] = useState(false)
  useLayoutEffect(() => {
    const el = captionRef.current
    if (!el) return
    const measure = () => setOverflow(el.scrollHeight > el.clientHeight)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    for (const child of el.children) observer.observe(child)
    return () => observer.disconnect()
  }, [caption, context, frame?.actor, step?.scene])

  return (
    <section className="present" aria-label="Presenting" aria-describedby="present-caption" ref={barRef} tabIndex={-1}>
      <div className="present__row">
        {presenting?.away ? (
          // The scenario belongs to a diagram that is not on screen, so its other scenarios are not on offer here.
          <span className="present__flow">
            <span className="visually-hidden">Scenario</span>
            <span className="present__name">{stage?.flow.name}</span>
            <nav className="present__where" aria-label="Where the scenario is">
              {where}
            </nav>
          </span>
        ) : (
          <label className="present__flow">
            <span className="visually-hidden">Scenario</span>
            <select id="present-scenario" className="text-input" value={stage?.flow.id ?? ''} disabled={flows.length < 2} onChange={(event) => void presentFlow(event.target.value)}>
              {flows
                .filter((own) => stepsOf(model, own).length > 0)
                .map((own) => (
                  <option key={own.id} value={own.id}>
                    {own.name}
                  </option>
                ))}
            </select>
            {trail.length > 0 && (
              <nav className="present__where" aria-label="Where the scenario is">
                {where}
              </nav>
            )}
          </label>
        )}
        <span className="present__tools">
          <IconButton
            label={follow ? 'The view follows each step. Click to keep it still.' : 'The view stays still. Click to have it follow each step.'}
            pressed={follow}
            onClick={() => useUi.getState().setFollowCamera(!follow)}
          >
            <Crosshair size={16} />
          </IconButton>
          <IconButton label="Show the whole architecture" shortcut="A" tip={fullView ? 'Focus on this step (A)' : undefined} pressed={fullView} onClick={() => usePresentFocus.getState().showFull(!fullView)}>
            <Layers size={16} aria-hidden="true" />
          </IconButton>
          {canFill && !filling && (
            <IconButton label="Fill the screen" onClick={fillScreen}>
              <Expand size={16} />
            </IconButton>
          )}
          <IconButton label="Stop presenting" shortcut="Esc" onClick={() => void stopPresenting().catch(() => undefined)}>
            <X size={16} />
          </IconButton>
        </span>
      </div>

      {/* Read out by screen readers as each step comes up. */}
      <div
        id="present-caption"
        className="present__caption"
        aria-live="polite"
        ref={captionRef}
        tabIndex={overflow ? 0 : undefined}
        onKeyDown={(event) => {
          if (!overflow || !textRef.current || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
          // Touch WebKit can focus a scroller without scrolling it on arrow keys.
          event.preventDefault()
          const line = parseFloat(getComputedStyle(textRef.current).lineHeight)
          event.currentTarget.scrollTop += event.key === 'ArrowDown' ? line : -line
        }}
      >
        {step?.scene && <strong className="present__actor">{step.scene.heading || step.scene.purpose}</strong>}
        {frame?.actor && <span className="present__actor">{frame.actor}</span>}
        <p className="present__text" ref={textRef}>
          {caption.split('\n').map((line, at) => (
            <span key={at} className="present__line">
              {line}
            </span>
          ))}
        </p>
        {context.length > 0 && (
          <ul className="present__context">
            {context.map((line, at) => (
              <li key={at}>{line}</li>
            ))}
          </ul>
        )}
      </div>

      {/* Every caption of the scenario in its order, for a reader who wants the whole of it as text. */}
      {stage && (
        <ol className="present__transcript visually-hidden" aria-label="Transcript">
          {stepsOf(model, stage.flow).map((own, at) => (
            <li key={own.id} aria-current={at === index ? 'step' : undefined}>
              {own.scene && `${own.scene.heading || own.scene.purpose}. `}
              {[own, ...(own.parallel ?? [])].map((part) => part.caption).join(' ') || 'No caption written yet for this step.'}
            </li>
          ))}
        </ol>
      )}

      <div className="present__row">
        {wandered && (
          <button type="button" className="button present__return" onClick={() => void leaveDiagram()}>
            <CornerUpLeft size={16} aria-hidden="true" />
            <span>Back to “{home}”</span>
          </button>
        )}
        {stage?.flow.brief && <IconButton label="Restart brief" onClick={() => void goToStep(0)}><RotateCcw size={16} /></IconButton>}
        <div className="present__transport">
          <IconButton label="Back" shortcut="←" disabled={index <= 0} onClick={() => void stepPresentation('back')}>
            <ChevronLeft size={16} aria-hidden="true" />
          </IconButton>
          <IconButton label={playing ? 'Pause' : 'Play'} shortcut="Space" pressed={playing} onClick={() => void toggleAutoPlay()}>
            {playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
          </IconButton>
          <IconButton label={ended ? 'Start again' : 'Next'} shortcut="→" onClick={() => void (ended ? goToStep(0) : stepPresentation('next'))}>
            {ended ? <RotateCcw size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
          </IconButton>
        </div>
        {/* One mark for each step, and one for the end: a way to jump straight to any of them. The mark of the end is drawn apart from the others, since the count never reaches it as a step. */}
        <div className="present__ticks" role="group" aria-label="Go to a step">
          {Array.from({ length: count + 1 }, (_, at) => (
            <button
              key={at}
              type="button"
              className={['present__tick', at === count && 'present__tick--end', at === index && 'is-here'].filter(Boolean).join(' ')}
              aria-label={at === count ? 'The end' : `Step ${at + 1}`}
              aria-current={at === index ? 'step' : undefined}
              title={at === count ? 'The end' : `Step ${at + 1}`}
              onClick={() => goToStep(at)}
            />
          ))}
        </div>
        <span className="present__shortcuts" aria-hidden="true"><span>A {fullView ? 'Focus step' : 'Full view'}</span><span>Esc Exit</span></span>
        <span className="present__count">
          {index >= count ? count : index + 1} / {count}
        </span>
      </div>
    </section>
  )
}
