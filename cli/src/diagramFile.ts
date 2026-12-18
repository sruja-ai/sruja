import { isRecord } from '../../src/model/guards.ts'
import { InputError } from './readInput.ts'

/** One diagram read from a file, and the name a saved bundle gave it. */
export type DiagramInput = { diagram: Record<string, unknown>; name?: string }

/**
 * The diagram a file holds: a diagram itself, or a save that holds exactly one. Throws InputError
 * when the file holds none or several, since reviewing only the first would say a clean one is the
 * whole file.
 */
export function diagramOf(parsed: unknown, where: string): DiagramInput {
  if (!isRecord(parsed)) throw new InputError(`${where}: is not a JSON object`)
  if (Array.isArray(parsed.nodes)) return { diagram: parsed }
  if (isRecord(parsed.model) && Array.isArray(parsed.model.nodes)) return { diagram: parsed.model }
  if (Array.isArray(parsed.diagrams)) {
    if (parsed.diagrams.length > 1) throw new InputError(`${where}: holds ${parsed.diagrams.length} diagrams; name a file with one diagram`)
    const first: unknown = parsed.diagrams[0]
    if (isRecord(first) && isRecord(first.model) && Array.isArray(first.model.nodes)) {
      return { diagram: first.model, name: typeof first.name === 'string' ? first.name : undefined }
    }
  }
  throw new InputError(`${where}: holds no diagram`)
}
