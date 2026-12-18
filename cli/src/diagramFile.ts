import { isRecord } from '../../src/model/guards.ts'
import { InputError } from './readInput.ts'

/** One diagram read from a file, and the name a saved bundle gave it. */
export type DiagramInput = { diagram: Record<string, unknown>; name?: string }

/**
 * The diagram a file holds: a diagram itself, a single saved diagram, or the first diagram of a
 * save that holds several. Throws InputError when the file holds none.
 */
export function diagramOf(parsed: unknown, where: string): DiagramInput {
  if (!isRecord(parsed)) throw new InputError(`${where}: is not a JSON object`)
  if (Array.isArray(parsed.nodes)) return { diagram: parsed }
  if (isRecord(parsed.model) && Array.isArray(parsed.model.nodes)) return { diagram: parsed.model }
  if (Array.isArray(parsed.diagrams)) {
    const first: unknown = parsed.diagrams[0]
    if (isRecord(first) && isRecord(first.model) && Array.isArray(first.model.nodes)) {
      return { diagram: first.model, name: typeof first.name === 'string' ? first.name : undefined }
    }
  }
  throw new InputError(`${where}: holds no diagram`)
}
