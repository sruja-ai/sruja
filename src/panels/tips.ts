import { putTipsAway } from '../io/tips.ts'
import { noRoomForPanels } from '../state/layout.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'

/** The tips, each with a name and a few words. Short enough to be read at a glance, across the top of the canvas. */
export const TIPS: readonly (readonly [name: string, said: string])[] = [
  ['Add a block', 'Click one in the blocks panel, or drag it on.'],
  ['Connect two', "Drag from the dot on a block's edge to the other block."],
  ['Review', 'The tab on the right asks about the diagram.'],
  ['See it go wrong', 'In Flows, play the scenario where something goes wrong.'],
]

/**
 * The tips as they are said now. The way to a block is said as it works: while the blocks panel is
 * put away (a window too narrow for it beside the canvas), typing is the way; in view-friendly
 * mode (a phone, by default) typing is put away too, and the tip names the switch to editing.
 */
export function tipsFor(paletteOpen: boolean, viewOnly = false): readonly (readonly [name: string, said: string])[] {
  const add = TIPS[0]
  if (add === undefined) return TIPS
  const said = viewOnly
    ? 'Press the pencil on the bar to edit the diagram, then add blocks.'
    : paletteOpen
      ? add[1]
      : 'Type anywhere on the canvas to find one, or drag it on.'
  return [[add[0], said] as const, ...TIPS.slice(1)]
}

/** Puts the tips away for good in this browser, and off the canvas. */
export function putTheTipsAway(): void {
  putTipsAway()
  useUi.getState().setTips(false)
}

/** Starts a new system: an unnamed system and its empty overview, beside whatever is kept. Choosing it is an answer to
    the tips: they go away for good, and the keys go to the drawing area. */
export async function startANewSystem(): Promise<void> {
  await useDiagrams.getState().create()
  putTheTipsAway()
  // The keys go to the drawing area, where the next thing is added. There is no page in the tests.
  if (typeof document !== 'undefined') document.querySelector<HTMLElement>('.app__canvas')?.focus()
  // Where the panels have no room, the review floats over the canvas; on a blank diagram there is
  // nothing to read in it, and the drawing space is what starting blank asks for. It is not said to
  // be the person's own choice, so the panel follows the window again once there is room for it.
  if (noRoomForPanels()) useUi.setState({ panelOpen: false })
}
