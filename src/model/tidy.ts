import type { Model } from './types.ts'

/**
 * Tidies a drawing when the person asks for it (spec 09): left to right, or top to bottom, along the
 * connections, with elkjs laying out what moves. Nothing moves until it is asked for, and the whole
 * of it is one undo step in the store.
 *
 * What stays where it is: a note, which is words put beside something by hand; a locked block, and
 * everything a locked block holds; and anything that ends up on one of those is moved out of the way
 * afterwards, which is what separateOverlaps is for.
 *
 * The library is fetched the first time this is called, so the first page load never carries it. It
 * runs on the page here for now: a drawing of a thousand blocks lays out in under a second, and the
 * worker wiring is the next step if bigger drawings than that are asked for.
 */

export type TidyDirection = 'right' | 'down'

export async function tidyDiagram(model: Model, direction: TidyDirection = 'right', options: { only?: readonly string[] } = {}): Promise<Model> {
  const [{ layoutDiagram }, { default: ELK }] = await Promise.all([import('./tidyLayout.ts'), import('elkjs/lib/elk.bundled.js')])
  return layoutDiagram(model, direction, options, new ELK())
}
