import type { Layer } from '../../model/types.ts'
import type { Suggestion } from '../types.ts'

/*
 * What the pack offers beyond its blocks: the layers the inside of a service is usually drawn in, and what tends to
 * come after what.
 */

/** The four layers of a layered program, as bands across the canvas from the presentation at the top to the infrastructure at the bottom. */
export const layers: readonly Layer[] = [
  { id: 'presentation', name: 'Presentation', order: 0, orientation: 'row' },
  { id: 'application', name: 'Application', order: 1, orientation: 'row' },
  { id: 'domain', name: 'Domain', order: 2, orientation: 'row' },
  { id: 'infrastructure', name: 'Infrastructure', order: 3, orientation: 'row' },
]

/** What usually comes next. A line to another part of the program says what the code is; a line out of it is a call, as any is. */
export const suggestions: readonly Suggestion[] = [
  { from: 'component', to: 'interface', interaction: 'implements', weight: 3, reason: 'What others depend on, and not on this' },
  { from: 'component', to: 'adapter', interaction: 'depends', weight: 2, reason: 'The one place that reaches outside' },
  { from: 'component', to: 'domainModel', interaction: 'depends', weight: 2, reason: 'What the program knows of its world' },
  { from: 'component', to: 'inMemoryState', interaction: 'read-write', weight: 1, reason: 'Held in memory between calls' },
  { from: 'component', to: 'component', interaction: 'depends', weight: 1, reason: 'Another part of the same program' },
  { from: 'adapter', to: 'database', weight: 3, reason: 'The store it reaches for the program' },
  { from: 'adapter', to: 'externalSystem', weight: 2, reason: 'The system outside that it calls' },
  { from: 'adapter', to: 'queue', interaction: 'sends', weight: 1, reason: 'Messages it sends or takes for the program' },
]
