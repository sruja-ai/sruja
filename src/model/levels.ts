/**
 * The level a diagram is drawn at, from C4 (spec 12): the system in its surroundings, the
 * containers that make it up, or the parts inside one container. The component level is the
 * Component design pack (spec 16), which was that level before this named it.
 */

export const DIAGRAM_LEVELS = ['system-context', 'containers', 'components'] as const
export type DiagramLevel = (typeof DIAGRAM_LEVELS)[number]

/** What each level is called, on screen and beside the diagram's name. */
export const LEVEL_LABEL: Record<DiagramLevel, string> = { 'system-context': 'System context', containers: 'Containers', components: 'Components' }

/** Only advance an explicit level. A rough sketch may still need a services view. */
export function belowOf(level: DiagramLevel | undefined): DiagramLevel | undefined {
  return level === undefined ? undefined : DIAGRAM_LEVELS[DIAGRAM_LEVELS.indexOf(level) + 1]
}
