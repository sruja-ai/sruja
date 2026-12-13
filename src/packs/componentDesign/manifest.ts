import type { PackManifest } from '../types.ts'
import { palette } from './palette.ts'
import { dependencyCircle } from './dependencyCircle.ts'
import { layerReachingBelow } from './layerReachingBelow.ts'
import { standInUnjoined } from './standInUnjoined.ts'
import { sharedState } from './sharedState.ts'
import { goingOut } from './goingOut.ts'
import { tooManyDependencies } from './tooManyDependencies.ts'
import { bookingExample } from './example.ts'
import { layers, suggestions } from './starters.ts'

/**
 * The inside of one program, as building blocks: components, the interfaces they offer, the adapters that reach
 * outside, the domain model and what is held in memory. It is the component level of C4, and the way to it is the
 * one every block has to another diagram: a service opens the diagram of its parts.
 */

/** The pack's manifest. A pack folder is picked up by its `manifest.ts` exporting `manifest` under this name. */
export const manifest: PackManifest = {
  id: 'component-design',
  name: 'Component design',
  version: '0.1.0',
  author: 'Sruja',
  description: 'The inside of one service: components, the interfaces they offer, the adapters that reach outside, the domain model and what is held in memory.',
  licence: 'MIT',
  requires: ['core'],
  palette,
  layers,
  suggestions,
  examples: [bookingExample],
  rules: [dependencyCircle, layerReachingBelow, tooManyDependencies, goingOut, sharedState, standInUnjoined],
}
