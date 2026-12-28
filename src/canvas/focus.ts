import { designFindings } from './designFindings.ts'
import { headRoom, roomAtTheFoot, roomAtTheHead, roomAtTheSide, roomForWindow, roomTrimmedTo } from './fitPadding.ts'
import { bannerBox, canvasElement, feet, floatingPanelBox, flowElement, FOOT_GAP, footStand, headStand, sideStand } from './overlays.ts'
import { getViewportForBounds } from '@xyflow/react'
import type { FitViewOptions, ReactFlowInstance, Viewport } from '@xyflow/react'
import { rectOf, type Rect } from '../model/groups.ts'
import type { Point } from '../model/ops.ts'
import type { Model } from '../model/types.ts'
import { movePassing } from './passingMove.ts'
import { presentationKey, questionsAbout } from '../rules/engine.ts'
import { narrowWindow, phoneWindow, compactReviewWindow } from '../state/layout.ts'
import { reducedMotion } from '../state/navMove.ts'
import { useDiagram } from '../state/store.ts'
import { useUi, type BadgeTarget } from '../state/ui.ts'

/** The room a fit leaves on every side of what it shows. */
export const FIT_ROOM = 80

/** Between a badge and the list of its questions. */
const TIP_GAP = 6

/** Between the list of a badge's questions and the edge of the canvas. */
const TIP_EDGE = 8

/**
 * Where a list `size` big stands beside a badge on a canvas `canvas` big, both placed from its top-left corner:
 * under the badge, the middle of the list over the middle of the badge, or over it where there is no room under it,
 * and never past the sides of the canvas.
 */
export function beside(badge: Rect, canvas: { w: number; h: number }, size: { w: number; h: number }): Point {
  const far = Math.max(TIP_EDGE, canvas.w - TIP_EDGE - size.w)
  const x = Math.min(far, Math.max(TIP_EDGE, badge.x + badge.w / 2 - size.w / 2))
  const under = badge.y + badge.h + TIP_GAP
  const y = under + size.h > canvas.h - TIP_EDGE ? Math.max(TIP_EDGE, badge.y - TIP_GAP - size.h) : under
  return { x, y }
}

/** Reserve space for floating controls without exhausting the canvas. */
export function withFootRoom(padding: FitViewOptions['padding']): FitViewOptions['padding'] {
  // When Play moves right on a short screen, fit between it and the zoom controls.
  const surface = canvasElement()
  if (padding === FIT_ROOM && surface && surface.clientWidth >= 500 && surface.clientHeight < 300 &&
      compactReviewWindow() && !sideStand() && !headStand() && !surface.querySelector('.legend, .react-flow__minimap') &&
      useUi.getState().presenting === null) {
    const play = surface.querySelector('.canvas-play')?.getBoundingClientRect()
    const controls = surface.querySelector('.react-flow__controls')?.getBoundingClientRect()
    const area = surface.getBoundingClientRect()
    if (play && controls && play.left > area.left + area.width / 2 && play.left - controls.right > 100) {
      return roomTrimmedTo({ left: controls.right - area.left + 8, right: area.right - play.left + 8, top: 12, bottom: 12 }, { w: area.width, h: area.height })
    }
  }
  const roomed = roomAtTheHead(roomAtTheFoot(roomAtTheSide(roomForWindow(padding, phoneWindow()), sideStand()), footStand()), headStand())
  return surface ? roomTrimmedTo(roomed, { w: surface.clientWidth, h: surface.clientHeight }) : roomed
}

/** The options of a fit, with room left for what stands at the foot of the canvas. */
export function roomFor(options: FitViewOptions): FitViewOptions {
  return options.padding === undefined ? options : { ...options, padding: withFootRoom(options.padding) }
}

/** The middle of what is on show, in canvas units: of the canvas less the review panel, while that floats over its right. */
export function centreOfView(flow: ReactFlowInstance): { x: number; y: number } {
  const bounds = flowElement()?.getBoundingClientRect() ?? { left: 0, top: 0, width: 0, height: 0 }
  return flow.screenToFlowPosition({ x: bounds.left + Math.max(0, bounds.width - sideStand()) / 2, y: bounds.top + bounds.height / 2 })
}

/**
 * Selects a block or a connection the way a click on the canvas does, so that it is picked out, and leaves open
 * the tab that is open: a question shows what it is about without taking away the review it was read in, which then
 * offers the properties. If the target is not fully on screen, the view moves so that it is, without zooming in.
 */
export function revealTarget(targetId: string, flow: ReactFlowInstance, model: Model, { fromReview = false } = {}): void {
  const node = model.nodes.find((candidate) => candidate.id === targetId)
  const edge = node ? undefined : model.edges.find((candidate) => candidate.id === targetId)
  const blocks = node ? [node.id] : edge ? [edge.from, edge.to] : undefined
  if (!blocks) return

  useUi.getState().select(node ? { nodes: [node.id] } : { edges: [targetId] }, { keepTab: true, fromReview })

  if (!fullyOnScreen(flow, blocks, 48)) {
    fitWithoutZoomingIn(flow, fromReview && reducedMotion() ? 0 : 350, FIT_ROOM, blocks)
  }
}

/**
 * Presses the badge of a block or a connection, which carries how many open questions there are about it: the review
 * opens at the cards the badge stands for, and the block or connection is picked out, as a card does from the other
 * side. The view stays where it is, for the badge is pressed where the person is looking already. `byKeys` says the
 * keys pressed it, so that the focus follows to the first card.
 */
export function pressBadge(target: BadgeTarget, byKeys = false): void {
  const { findings } = useDiagram.getState()
  const id = 'node' in target ? target.node : target.edge
  useUi.getState().showQuestions(target, questionsAbout(designFindings(findings), id).map(presentationKey), byKeys)
  // A tap leaves the focus on the badge, which keeps its list up. Where the review opens over the canvas, that list would cover its cards.
  if (narrowWindow()) useUi.getState().leaveBadge(id)
}

/**
 * Shows the blocks named when a change has moved any of them off screen: the view then fits the
 * whole diagram, without zooming in. Nothing happens while they are all in view.
 */
export function showMoved(flow: ReactFlowInstance, nodeIds: readonly string[]): void {
  if (fullyOnScreen(flow, nodeIds, 24)) return
  fitWithoutZoomingIn(flow, 350, FIT_ROOM)
}

/**
 * Shows the blocks named, and only those, when any of them is off screen, without zooming in and without keeping the
 * move as the diagram's view. It zooms out as far as they need, past what the zoom buttons reach.
 */
export function lookAtBlocks(flow: ReactFlowInstance, nodeIds: readonly string[]): void {
  const element = flowElement()
  if (!element || nodeIds.length === 0 || fullyOnScreen(flow, nodeIds, 24)) return
  const viewport = getViewportForBounds(flow.getNodesBounds([...nodeIds]), element.clientWidth, element.clientHeight, 0, flow.getZoom(), withFootRoom(FIT_ROOM) ?? FIT_ROOM)
  void movePassing(() => flow.setViewport(viewport, { duration: reducedMotion() ? 0 : 350 }))
}

/**
 * True when a box on the canvas lies wholly inside a canvas `size` wide and high, as the view `viewport` shows it, give or take
 * a margin in pixels. Whatever else is drawn over the canvas is not asked about.
 */
export function inCanvas(box: { x: number; y: number; width: number; height: number }, viewport: Viewport, size: { w: number; h: number }, margin: number): boolean {
  const { x, y, zoom } = viewport
  const shown = {
    left: (-x + margin) / zoom,
    top: (-y + margin) / zoom,
    right: (-x + size.w - margin) / zoom,
    bottom: (-y + size.h - margin) / zoom,
  }
  return box.x >= shown.left && box.y >= shown.top && box.x + box.width <= shown.right && box.y + box.height <= shown.bottom
}

/** True when every block named is within the canvas, give or take a margin in pixels, whatever else is drawn over it. */
export function whollyInView(flow: ReactFlowInstance, nodeIds: readonly string[], margin: number): boolean {
  const element = flowElement()
  if (!element) return true
  return inCanvas(flow.getNodesBounds([...nodeIds]), flow.getViewport(), { w: element.clientWidth, h: element.clientHeight }, margin)
}

/** True when every drawn block lies inside the canvas edges at the given viewport (or the current one). */
export function diagramWhollyInView(flow: ReactFlowInstance, viewport?: Viewport): boolean {
  const ids = flow.getNodes().map((node) => node.id)
  const element = flowElement()
  if (!element || ids.length === 0) return true
  return inCanvas(flow.getNodesBounds(ids), viewport ?? flow.getViewport(), { w: element.clientWidth, h: element.clientHeight }, 0)
}

/**
 * Says whether the view goes on following the whole diagram, for one that has just gone on screen: one that opens on a fit
 * follows, and so does one whose saved view has the whole diagram in it, for a fit is saved as the view. One moved by hand
 * has part of the diagram off screen, and is left as it was left.
 */
export function followFromOpening(flow: ReactFlowInstance, ids: readonly string[], saved: boolean): void {
  if (!ids.length || !flowElement()) return
  useUi.getState().setViewFollows(!saved || whollyInView(flow, ids, 0))
}

/**
 * Keeps the whole diagram on show while the canvas changes size, as the legend does when switched on: where every block
 * was inside a canvas the size it was, the view fits all of it again in the canvas as it is now, moving for `duration`
 * milliseconds. A view already looking at part of it is left; whether it goes on following is the canvas's to say.
 */
export function keepWhole(flow: ReactFlowInstance, before: { w: number; h: number }, duration: number): void {
  const ids = flow.getNodes().map((node) => node.id)
  if (ids.length === 0) return
  if (!inCanvas(flow.getNodesBounds(ids), flow.getViewport(), before, 0)) return
  fitViewNow(flow, { ...wholeFit(), duration })
}

/**
 * True when every block named is fully on screen, give or take a margin in pixels. What stands over the canvas
 * — the legend, the small map and the zoom buttons at its foot, the banner of a comparison, and the review panel while it floats over the
 * right of it — is not on show, though it is in view.
 */
export function fullyOnScreen(flow: ReactFlowInstance, nodeIds: readonly string[], margin: number): boolean {
  if (!whollyInView(flow, nodeIds, margin)) return false
  const standing = [...feet(), floatingPanelBox(), bannerBox()].filter((box): box is Rect => box !== null)
  if (standing.length === 0) return true
  const bounds = flow.getNodesBounds([...nodeIds])
  const { x, y, zoom } = flow.getViewport()
  // Each thing standing there, in canvas units.
  return standing.every((thing) => {
    const left = (-x + thing.x) / zoom
    const top = (-y + thing.y) / zoom
    const right = (-x + thing.x + thing.w) / zoom
    const bottom = (-y + thing.y + thing.h) / zoom
    return bounds.x + bounds.width <= left || bounds.x >= right || bounds.y + bounds.height <= top || bounds.y >= bottom
  })
}

/**
 * How far a thing `wide` must move along one side to be on show, `room` in from the edge of a canvas
 * `across` wide that it stands `at` pixels into: by as much as brings it in from the edge it is past,
 * and nothing while both its edges are that far in. Where there is not the room on both sides it
 * goes to the middle of what there is; where it is as wide as the canvas, it is shown from its left
 * edge, or from its top, since that is where its name stands.
 */
function bringIn(at: number, wide: number, across: number, room: number): number {
  if (wide > across) return -at
  const side = Math.min(room, (across - wide) / 2)
  return at + wide > across - side ? across - side - (at + wide) : at < side ? side - at : 0
}

/**
 * How far the view must move, in pixels, for a thing drawn on the canvas to be on show: `room` in
 * from every edge of a canvas `size` across, and clear of what stands at the foot of it. Nothing
 * to move when it already is. Where the canvas has not the room, it is shown whole from the middle
 * of what there is, and as much of it as the canvas holds where it is as big as the canvas.
 */
export function shiftToShow(shown: Rect, size: { w: number; h: number }, room: number, atFoot: readonly Rect[] = []): Point {
  const right = shown.x + shown.w
  const bottom = shown.y + shown.h
  const x = bringIn(shown.x, shown.w, size.w, room)
  // What stands at the foot of the canvas takes the place of its bottom edge, under the thing once it has moved sideways.
  const under = atFoot.filter((thing) => shown.x + x < thing.x + thing.w + FOOT_GAP && thing.x < right + x + FOOT_GAP && bottom > thing.y - FOOT_GAP)
  const fromEdge = bringIn(shown.y, shown.h, size.h, room)
  return { x, y: Math.min(fromEdge, ...under.map((thing) => thing.y - FOOT_GAP - bottom)) }
}

/**
 * Pans the view, without zooming, to bring an off-screen box into view with `FIT_ROOM` margin
 * and clear of what stands at the foot of the canvas. Nothing happens while it is already on show.
 */
function panBoxIntoView(flow: ReactFlowInstance, box: { x: number; y: number; w: number; h: number }, duration: number): void {
  const element = flowElement()
  if (!element) return
  const { x, y, zoom } = flow.getViewport()
  // The width a pan keeps to is the canvas less the review panel, while that floats over it.
  const across = Math.max(0, element.clientWidth - sideStand())
  // The canvas is taken to start under the banner of a comparison.
  const head = headStand()
  const under = feet().map((thing) => ({ ...thing, y: thing.y - head }))
  const shift = shiftToShow({ x: box.x * zoom + x, y: box.y * zoom + y - head, w: box.w * zoom, h: box.h * zoom }, { w: across, h: element.clientHeight - head }, FIT_ROOM, under)
  if (shift.x === 0 && shift.y === 0) return
  void flow.setViewport({ x: x + shift.x, y: y + shift.y, zoom }, { duration })
}

/**
 * Moves the view, without zooming, when a block just added is not fully on show: by as much as
 * brings it in, with the room a fit leaves and clear of what stands at the foot of the canvas.
 * Nothing happens while it is already on show.
 */
export function showAdded(flow: ReactFlowInstance, id: string, insideFrame = false): void {
  if (!canvasElement()) return
  const { model } = useDiagram.getState()
  // On a phone the starter frame is wider than the screen. Reveal its title and boundary too.
  if (insideFrame && phoneWindow()) {
    const parent = model.nodes.find((node) => node.id === id)?.parent
    if (parent && rectOf(model, parent).w * flow.getZoom() > window.innerWidth) {
      return fitWithoutZoomingIn(flow, reducedMotion() ? 0 : 250, 24, [parent])
    }
  }
  const box = rectOf(model, id)
  panBoxIntoView(flow, box, 250)
}

/**
 * Brings a block chosen from search or "Appears in" into view without changing the current zoom
 * unless the block itself is larger than the canvas.
 */
export function showBlock(flow: ReactFlowInstance, id: string, duration = 250): void {
  const element = flowElement()
  if (!element || !flow.getNode(id)) return
  const bounds = flow.getNodesBounds([id])
  const { zoom } = flow.getViewport()
  if (bounds.width * zoom > element.clientWidth || bounds.height * zoom > element.clientHeight) {
    fitViewNow(flow, { nodes: [{ id }], padding: withFootRoom(FIT_ROOM), ...withoutZoomingIn(zoom), duration })
    return
  }
  panBoxIntoView(flow, { x: bounds.x, y: bounds.y, w: bounds.width, h: bounds.height }, duration)
}

/** The smallest fit that keeps the labels readable — the floor a first fit keeps on a desk, and the line under which a phone opens the overview instead of the drawing. */
export const READABLE_FIT = 0.6

/**
 * The fit a diagram gets when it has never been seen. The labels stay readable, so the fit has a
 * floor of 0.6 under it — a big drawing is better panned than shrunk into illegibility — and the
 * usual ceiling of 1 over it. A talk keeps its own room, with no floor of its own. Only the
 * automatic first fit takes the floor: a view the person saved is theirs, at whatever zoom.
 * On a phone the floor would crop the drawing, so there it is none, as it is for Fit View.
 */
export function firstFitOptions(presenting: boolean, phone = compactReviewWindow()): FitViewOptions {
  // The room is asked for as the fit runs, when the key and the small map are on the page.
  return presenting
    ? roomFor(WHOLE_VIEW)
    : { get padding() { return withFootRoom(FIT_ROOM) }, maxZoom: 1, minZoom: phone ? 0 : READABLE_FIT }
}

/**
 * The zoom a whole fit of the diagram would take in the canvas as it is sized now, with the room a first fit leaves and the
 * usual ceiling of 1 over it. Under `READABLE_FIT` it is a fit the desk floor would stop, and one a phone opens the overview
 * rather than draw. Nothing while nothing is drawn or no canvas is on the page (as in a test).
 */
export function fitZoomOfWhole(flow: ReactFlowInstance): number | null {
  const ids = flow.getNodes().map((node) => node.id)
  const element = flowElement()
  if (!element || ids.length === 0) return null
  return getViewportForBounds(flow.getNodesBounds(ids), element.clientWidth, element.clientHeight, 0, 1, withFootRoom(FIT_ROOM) ?? FIT_ROOM).zoom
}

/**
 * Brings a block named by a deep link (`&b=`) into readable view on a phone-sized screen: the whole-diagram fit of a big
 * drawing sits far below the readable line there, so the view is fitted to the block instead, at whatever size shows it,
 * up to the usual ceiling of 1.
 */
export function fitLinkedBlock(flow: ReactFlowInstance, id: string): void {
  fitViewNow(flow, { nodes: [{ id }], padding: withFootRoom(FIT_ROOM), maxZoom: 1, minZoom: 0 })
}

/** Explicit Fit can zoom below the manual limit to show the entire diagram. */
function wholeFit(): FitViewOptions {
  return { padding: withFootRoom(FIT_ROOM), maxZoom: 1, minZoom: 0 }
}

/** Keep a previously fitted overview below the manual zoom limit. */
export function withoutZoomingIn(zoom: number): { minZoom: number; maxZoom: number } {
  return { minZoom: zoom < ZOOM_LIMITS.min ? 0 : ZOOM_LIMITS.min, maxZoom: zoom }
}

/**
 * The one view a drawing opens at where a first fit could not show all of it: the fit at its floor of zoom, moved down
 * without zooming until the top of the drawing has the room a fit leaves at the head of the canvas, where the Add button
 * and the way into a talk stand. A drawing is read from its top. Set once, before the blocks are shown: a fit asked for
 * after them lands a frame later and moves the view under the person's eyes. Null with nothing drawn or no canvas on the
 * page (as in a test).
 */
export function firstFitFromTheTop(flow: ReactFlowInstance): Viewport | null {
  const element = flowElement()
  const ids = flow.getNodes().map((node) => node.id)
  if (!element || ids.length === 0) return null
  const { minZoom, maxZoom } = firstFitOptions(false)
  const room = withFootRoom(FIT_ROOM)
  const bounds = flow.getNodesBounds(ids)
  const fitted = getViewportForBounds(bounds, element.clientWidth, element.clientHeight, minZoom ?? ZOOM_LIMITS.min, maxZoom ?? ZOOM_LIMITS.max, room)
  const shift = headRoom(room) - (bounds.y * fitted.zoom + fitted.y)
  return shift > 0 ? { ...fitted, y: fitted.y + shift } : fitted
}

/** Reveal a selection or the full scene without magnifying an overview. */
export function fitWithoutZoomingIn(flow: ReactFlowInstance, duration: number, padding: number, ids?: readonly string[]): void {
  void flow.fitView({ nodes: ids?.map((id) => ({ id })), padding: withFootRoom(padding), ...withoutZoomingIn(flow.getZoom()), duration })
}

/**
 * Fit all blocks when the user requests an overview. The room the fit leaves is taken when the fit itself runs, not when the
 * options are asked for: React Flow reads the button's options when it empties its queue of fits, after the page has settled.
 */
export function buttonFitOptions(presenting: boolean): FitViewOptions {
  return presenting
    ? { get padding() { return roomFor(WHOLE_VIEW).padding }, maxZoom: 1 }
    : { get padding() { return withFootRoom(FIT_ROOM) }, maxZoom: 1, minZoom: 0 }
}

/** The view of the whole diagram while presenting: all of it, with room along the bottom for the caption bar, so nothing it shows is behind it. */
export const WHOLE_VIEW: FitViewOptions = { padding: { top: 64, right: 80, bottom: 260, left: 80 }, maxZoom: 1 }

/** The view of one step while presenting: the blocks it lights, large, with air around them and the same room for the caption bar. */
export const STEP_VIEW: FitViewOptions = { padding: { top: 80, right: 160, bottom: 260, left: 160 }, maxZoom: 1.25 }

/**
 * Fits the blocks named, or else the whole diagram, in the view as the canvas is sized right now. React Flow's
 * own fit works from the size it noticed last, which is a frame behind whenever the canvas has just changed size,
 * as it does when a presentation begins and the panels go away.
 */
export function fitViewNow(flow: ReactFlowInstance, options: FitViewOptions): void {
  const element = flowElement()
  const ids = (options.nodes ?? flow.getNodes()).map((node) => node.id)
  if (!element || ids.length === 0) return

  const bounds = flow.getNodesBounds(ids)
  const viewport = getViewportForBounds(bounds, element.clientWidth, element.clientHeight, options.minZoom ?? ZOOM_LIMITS.min, options.maxZoom ?? ZOOM_LIMITS.max, options.padding ?? '5%')
  void flow.setViewport(viewport, { duration: options.duration })
}

/** Fit the diagram and keep it in view across canvas resizes. */
export function fitWhole(flow: ReactFlowInstance): void {
  useUi.getState().setViewFollows(true)
  void flow.fitView({ ...wholeFit(), duration: 400 })
}

/**
 * Puts the view back as it was before a talk, which moved the camera to its steps and kept none of where it went as the diagram's
 * view (`kept`): whole, fitted again in the canvas as it is sized now that the panels are back, where the view went on showing the whole diagram, and as it was left where it had been moved by hand.
 */
export function putViewBack(flow: ReactFlowInstance, kept: Viewport | null, viewFollows: boolean): void {
  if (!viewFollows && kept !== null) {
    void flow.setViewport(kept)
    return
  }
  // The fit reads the page as editing stands: the talk's leaving moves the key and the small map, and under reduced motion even that instant change is a transition whose first reading is the talk's box.
  const canvas = canvasElement()
  const settling = canvas && 'getAnimations' in canvas ? canvas.getAnimations({ subtree: true }).filter((animation) => animation instanceof CSSTransition) : []
  if (settling.length === 0) return fitViewNow(flow, wholeFit())
  void Promise.allSettled(settling.map((animation) => animation.finished)).then(() => fitViewNow(flow, wholeFit()))
}

/** The view to start from when nothing was saved: everything a little inset from the top-left. */
export const START_VIEW: Viewport = { x: 48, y: 40, zoom: 1 }

/** How far in or out the view can go. The canvas and the keys that change the zoom both use it. */
export const ZOOM_LIMITS = { min: 0.2, max: 2.5 } as const
