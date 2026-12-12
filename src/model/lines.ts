import type { LineStyle, ModelEdge } from './types.ts'

/*
 * How a connection is drawn, as the app understands it. This is not a pack's business: a pack
 * says what a call means, and the diagram says how it looks.
 */

export const DEFAULT_LINE: LineStyle = 'smooth'

/** The ways a connection can be drawn, and what each is called in the inspector. */
export const LINE_STYLES: readonly { value: LineStyle; label: string }[] = [
  { value: 'smooth', label: 'Smooth' },
  { value: 'straight', label: 'Straight' },
  { value: 'curved', label: 'Curved' },
  { value: 'angled', label: 'Angled' },
]

/** How a connection is drawn. A value this version does not know, or none at all, is drawn the default way. */
export function lineOf(edge: Pick<ModelEdge, 'line'>): LineStyle {
  return LINE_STYLES.some((style) => style.value === edge.line) ? (edge.line as LineStyle) : DEFAULT_LINE
}
