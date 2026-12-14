/**
 * The level a diagram is drawn at, from C4 (spec 12): the system in its surroundings, the
 * containers that make it up, or the parts inside one container. The component level is the
 * Component design pack (spec 16), which was that level before this named it.
 */

export const DIAGRAM_LEVELS = ['system-context', 'containers', 'components'] as const
export type DiagramLevel = (typeof DIAGRAM_LEVELS)[number]

/** What each level is called, on screen and beside the diagram's name. */
export const LEVEL_LABEL: Record<DiagramLevel, string> = { 'system-context': 'System context', containers: 'Containers', components: 'Components' }

/**
 * The level of a diagram begun for a block: the level below the one it is drawn at. A diagram with
 * no level is a drawing of the whole system, so the diagram begun for one of its blocks is a
 * drawing of that block's parts — the component level. There is nothing below the parts of one
 * process: a diagram begun there has no level.
 */
export function belowOf(level: DiagramLevel | undefined): DiagramLevel | undefined {
  if (level === undefined) return 'components'
  return DIAGRAM_LEVELS[DIAGRAM_LEVELS.indexOf(level) + 1]
}
