import { putTipsAway } from '../io/tips.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'

/** The tips, each with a name and a few words. Short enough to be read at a glance, across the top of the canvas. */
export const TIPS: readonly (readonly [name: string, said: string])[] = [
  ['Add a block', 'Click one in the blocks panel, or drag it on.'],
  ['Connect two', "Drag from the dot on a block's edge to the other block."],
  ['Review', 'The tab on the right asks about the diagram.'],
  ['See it go wrong', 'In Flows, play the scenario where something goes wrong.'],
]

/** Puts the tips away for good in this browser, and off the canvas. */
export function putTheTipsAway(): void {
  putTipsAway()
  useUi.getState().setTips(false)
}

/** Starts from a blank canvas: a new, empty diagram, beside whatever is kept. */
export async function startBlank(): Promise<void> {
  await useDiagrams.getState().create()
}
