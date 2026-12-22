import { textWidth } from '../model/text.ts'
import type { MeasureText } from '../model/text.ts'

let drawing: CanvasRenderingContext2D | null | undefined

/**
 * Returns a measure of text in the page's own font at a weight. Where there is no page or no canvas to draw on, as in a
 * test, it falls back to the estimate, which is too narrow for some alphabets.
 */
export function renderedTextWidth(weight: number): MeasureText {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return textWidth
  if (drawing === undefined) drawing = document.createElement('canvas').getContext('2d')
  const context = drawing
  if (context === null) return textWidth
  const family = getComputedStyle(document.body).fontFamily
  return (text, size) => {
    context.font = `${weight} ${size}px ${family}`
    return context.measureText(text).width
  }
}
