import type { Rect } from '../model/groups.ts'
import { useUi } from '../state/ui.ts'

/*
 * What stands over the canvas, measured on the page: the controls at its foot, the banner at its top and the review panel
 * at its side. The camera keeps what it shows clear of them (focus.ts).
 */

/** The one React Flow container on the page. Nothing where there is no page to ask (as in a test). */
export function flowElement(): HTMLElement | null {
  return typeof document === 'undefined' ? null : document.querySelector<HTMLElement>('.react-flow')
}

/** The canvas around it: what stands at the foot of the canvas stands in this, and not in the container. */
export function canvasElement(): HTMLElement | null {
  return typeof document === 'undefined' ? null : document.querySelector<HTMLElement>('.canvas')
}

/** Between what stands at the foot of the canvas and what is brought into view above it. */
export const FOOT_GAP = 12

/** Where something on the canvas is, in pixels from the canvas's top-left corner. Nothing when it is not on the canvas. */
export function boxOnCanvas(canvas: HTMLElement, of: Element | null): Rect | null {
  if (!of) return null
  const box = of.getBoundingClientRect()
  const room = canvas.getBoundingClientRect()
  return { x: box.left - room.left, y: box.top - room.top, w: box.width, h: box.height }
}

/** The legend, where it stands at the foot of the canvas. Nothing while it is off. */
function legendBox(): Rect | null {
  const canvas = canvasElement()
  return canvas ? boxOnCanvas(canvas, canvas.querySelector(':scope > .legend')) : null
}

/** Floating controls along the bottom of the canvas, the bar of a talk among them while one is on. */
export function feet(): Rect[] {
  const canvas = canvasElement()
  if (!canvas) return []
  return [legendBox(), boxOnCanvas(canvas, useUi.getState().presenting === null ? null : document.querySelector('.present')), boxOnCanvas(canvas, canvas.querySelector('.react-flow__minimap')), boxOnCanvas(canvas, canvas.querySelector('.react-flow__controls'))].filter((box): box is Rect => box !== null)
}

/**
 * The review panel's box while it floats over the canvas, from the canvas's corner. Nothing while it
 * stands beside the canvas (a window with room for it), or covers all of it (a phone window, where
 * the panel is a sheet of its own and the canvas is not shared), or is away.
 */
export function floatingPanelBox(): Rect | null {
  const canvas = canvasElement()
  const panel = document.querySelector<HTMLElement>('.app__body > .inspector')
  const box = canvas && panel ? boxOnCanvas(canvas, panel) : null
  if (!box || !canvas) return null
  const over = box.x < canvas.clientWidth && box.y < canvas.clientHeight && box.x + box.w > 0 && box.y + box.h > 0
  return over && box.w < canvas.clientWidth ? box : null
}

/**
 * How far a thing standing at the foot of a canvas `height` tall reaches up from the foot, with a
 * gap above it. Nothing when there is no such thing, or when it takes no room, as one hidden does.
 */
export function standOf(height: number, thing: Rect | null): number {
  return thing && thing.w > 0 && thing.h > 0 ? height - thing.y + FOOT_GAP : 0
}

/** How far what stands at the foot of the canvas reaches up from the foot. Nothing while nothing stands there. */
export function footStand(): number {
  const canvas = canvasElement()
  return canvas ? Math.max(0, ...feet().map((thing) => standOf(canvas.clientHeight, thing))) : 0
}

/**
 * How far a thing standing at the side of a canvas `width` across reaches in from the right, with a
 * gap inside it. Nothing when there is no such thing, or when it takes no room.
 */
export function standAtTheSide(width: number, thing: Rect | null): number {
  return thing && thing.w > 0 && thing.h > 0 ? width - thing.x + FOOT_GAP : 0
}

/** How far the floating review panel reaches in from the right of the canvas. Nothing while it does not float. */
export function sideStand(): number {
  const canvas = canvasElement()
  return canvas ? standAtTheSide(canvas.clientWidth, floatingPanelBox()) : 0
}

/** The banner of a comparison, where it stands at the top of the canvas. Nothing while no comparison is shown. */
export function bannerBox(): Rect | null {
  const canvas = canvasElement()
  return canvas ? boxOnCanvas(canvas, canvas.querySelector(':scope > .comparison-banner')) : null
}

// On a portrait canvas a fitted frame can fill the width. Keep the title below Add.
export function headStand(): number {
  const canvas = canvasElement()
  const add = canvas && canvas.clientHeight > canvas.clientWidth ? boxOnCanvas(canvas, canvas.querySelector(':scope > .canvas-add')) : null
  const bottom = (box: Rect | null) => box && box.h > 0 ? box.y + box.h + FOOT_GAP : 0
  return Math.max(bottom(bannerBox()), bottom(add))
}
