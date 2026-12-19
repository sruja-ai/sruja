import { useUi } from './ui.ts'
import { diagramsKept, useDiagrams } from './diagrams.ts'
import { systemsOf } from '../io/systemMap.ts'
import { LEVEL_LABEL } from '../model/levels.ts'
import { playableOf, present, presentationOrigin } from './playback.ts'

/*
 * A way in for a newcomer (spec 19, N.2b): when a system is opened from a link for the first time,
 * a small bar offers **Take the tour**. When the top diagram has a scenario, it plays that first
 * scenario (going down levels where its steps do). Without a scenario, it steps through the map's
 * tree, top to bottom, one diagram at a time, with each diagram's name and level as the caption.
 * The bar is put away for good with its ×. Nothing is sent anywhere; the offer is remembered with
 * the preferences.
 */

export type TourStep = { id: string; name: string; caption: string }
export type Tour = { steps: TourStep[]; at: number; started: boolean; scenario?: { diagramId: string; flowId: string; name: string } }

function systemFor(focusId: string | null) {
  const diagrams = diagramsKept()
  if (!focusId) return undefined
  const groups = systemsOf(diagrams)
  return groups.find((one) => one.members.some((member) => member.id === focusId)) ?? groups[0]
}

/** The tour of the system on show: its top first, then every diagram beneath it, one level at a time. */
export function tourOf(focusId: string | null): TourStep[] {
  const group = systemFor(focusId)
  if (!group) return []
  return group.members.map((diagram) => ({
    id: diagram.id,
    name: diagram.name,
    caption: diagram.model.level === undefined ? diagram.name : `${diagram.name} · ${LEVEL_LABEL[diagram.model.level]}`,
  }))
}

/** Offers the tour once, when a system is opened from a link and this browser has not been here before. */
export function offerTourIfNew(): void {
  const ui = useUi.getState()
  if (ui.tourOffered || ui.tour !== null) return
  const focus = useDiagrams.getState().id
  if (!focus) return
  const group = systemFor(focus)
  if (!group) return
  const steps = tourOf(focus)
  const top = group.members[0]
  const firstFlow = top ? playableOf(top.model)[0] : undefined
  // Only a system with a scenario or more than one diagram is worth a tour.
  if (!firstFlow && steps.length < 2) return
  useUi.setState({
    tour: {
      steps,
      at: 0,
      started: false,
      ...(top && firstFlow ? { scenario: { diagramId: top.id, flowId: firstFlow.id, name: firstFlow.name } } : {}),
    },
    tourOffered: true,
  })
}

/** Puts the tour away for good: it will not be offered again here. */
export function putTourAway(): void {
  useUi.setState({ tour: null, tourOffered: true })
}

/**
 * The one button of the tour: when the system has a scenario, starts playing it; otherwise the
 * first press opens the diagram it is on and each press steps to the next until the end.
 */
export function stepTour(): void {
  const tour = useUi.getState().tour
  if (!tour) return
  if (tour.scenario) {
    const { diagramId, flowId } = tour.scenario
    useUi.setState({ tour: null })
    void (async () => {
      const origin = presentationOrigin()
      if (origin.diagramId !== diagramId) await useDiagrams.getState().open(diagramId, { history: 'none' })
      if (useDiagrams.getState().id === diagramId) present(flowId, origin)
    })()
    return
  }
  if (!tour.started) {
    useUi.setState({ tour: { ...tour, started: true } })
    const step = tour.steps[tour.at]
    if (step) void useDiagrams.getState().open(step.id)
    return
  }
  const next = tour.at + 1
  if (next >= tour.steps.length) {
    useUi.setState({ tour: null })
    return
  }
  useUi.setState({ tour: { ...tour, at: next } })
  const step = tour.steps[next]
  if (step) void useDiagrams.getState().open(step.id)
}

/** Opens the diagram the tour is on. */
export function tourHere(): void {
  const tour = useUi.getState().tour
  const step = tour?.steps[tour.at]
  if (step) void useDiagrams.getState().open(step.id)
}
