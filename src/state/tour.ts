import { useUi } from './ui.ts'
import { useDiagrams } from './diagrams.ts'
import { systemsOf } from '../io/systemMap.ts'
import { LEVEL_LABEL } from '../model/levels.ts'
import { diagramsKept } from './diagrams.ts'

/*
 * A way in for a newcomer (spec 19, N.2b): when a system is opened from a link for the first time,
 * a small bar offers **Take the tour**. It steps through the map's tree, top to bottom, one diagram
 * at a time, with each diagram's name and level as the caption. The bar is put away for good with
 * its ×. Nothing is sent anywhere; the offer is remembered with the preferences.
 */

export type TourStep = { id: string; name: string; caption: string }
export type Tour = { steps: TourStep[]; at: number; started: boolean }

/** The tour of the system on show: its top first, then every diagram beneath it, one level at a time. */
export function tourOf(focusId: string | null): TourStep[] {
  const diagrams = diagramsKept()
  if (!focusId) return []
  const groups = systemsOf(diagrams)
  const group = groups.find((one) => one.members.some((member) => member.id === focusId)) ?? groups[0]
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
  const steps = tourOf(focus)
  // Only a system with more than one diagram is worth a tour.
  if (steps.length < 2) return
  useUi.setState({ tour: { steps, at: 0, started: false }, tourOffered: true })
}

/** Puts the tour away for good: it will not be offered again here. */
export function putTourAway(): void {
  useUi.setState({ tour: null, tourOffered: true })
}

/**
 * The one button of the tour: the first press opens the diagram it is on; after that each press
 * steps to the next, or ends the tour at the last one.
 */
export function stepTour(): void {
  const tour = useUi.getState().tour
  if (!tour) return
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
