/** An example named in a page's address, and whether the link opens straight into a talk of it. */
export type ExampleLink = {
  id: string
  present: boolean
  /** The diagram of the example to land on, by the id it has in the file (`&d=`). */
  diagram?: string
  /** The block to choose there (`&b=`). */
  block?: string
  /** Whether to open the Review panel and canvas risk marks on arrival (`&review=1`). */
  review?: boolean
}

/**
 * The example a link asks for: `?example=<id>`, where the id is that of one of the app's examples or the name of a drawing
 * shipped in `examples/`. With `&present=1` the page opens straight into a talk of it. `&d=` and `&b=` say which diagram
 * and block of it to land on (spec 19, N.2b). Nothing where none is named.
 */
export function exampleLinkIn(search: string): ExampleLink | null {
  const asked = new URLSearchParams(search)
  const id = asked.get('example')?.trim()
  if (!id) return null
  const diagram = asked.get('d')?.trim()
  const block = asked.get('b')?.trim()
  const review = asked.get('review') === '1'
  return {
    id,
    present: asked.get('present') === '1',
    ...(diagram ? { diagram } : {}),
    ...(block ? { block } : {}),
    ...(review ? { review: true } : {}),
  }
}

/** The search of an address with the example and its talk taken out, and all else as it was. */
export function withoutExample(search: string): string {
  const rest = new URLSearchParams(search)
  const had = rest.get('example')
  rest.delete('example')
  rest.delete('present')
  rest.delete('review')
  // `d` and `b` name a diagram and block of the example; they go only when the example did.
  if (had) {
    rest.delete('d')
    rest.delete('b')
  }
  const kept = rest.toString()
  return kept ? `?${kept}` : ''
}

/**
 * Whether a link asks to open straight into a talk, `&present=1`. It is read on its own for a link to a shared diagram,
 * which has no example to name: its diagram is in the link itself.
 */
export function talkAskedIn(search: string): boolean {
  return new URLSearchParams(search).get('present') === '1'
}
