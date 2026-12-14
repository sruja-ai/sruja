import { core } from '../packs/core/manifest.ts'
import type { Sample } from '../state/examples.ts'
import type { Challenge } from './types.ts'

/** A challenge as something to open: the drawing it starts from, named after the challenge. */
export function challengeSample(challenge: Challenge): Sample {
  return { id: challenge.id, packId: core.id, packName: 'Challenges', name: challenge.name, model: challenge.start() }
}
