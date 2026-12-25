import { isRecord } from '../../src/model/guards.ts'
import { MAX_BLOCKS, MAX_CONNECTIONS, shapeProblems } from './limits.ts'
import { InputError } from './readInput.ts'

const MAX_DIAGRAMS = 100

/** Apply headless limits to the whole bundle before resolving packs or following diagram links. */
export function drawingValue(text: string, command = 'context'): unknown {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new InputError(command + ' requires a JSON drawing')
  }
  const problems = shapeProblems(raw)
  if (problems.length) throw new InputError(problems.join('\n'))
  if (!isRecord(raw) || !Array.isArray(raw.diagrams)) return raw
  if (Array.isArray(raw.nodes)) throw new InputError('ambiguous file with both diagrams and nodes')
  if (raw.diagrams.length > MAX_DIAGRAMS) throw new InputError(command + ' accepts up to 100 diagrams per file')
  let nodes = 0
  let edges = 0
  for (const entry of raw.diagrams) {
    if (!isRecord(entry) || typeof entry.id !== 'string' || !entry.id.trim()) throw new InputError('each diagram needs a non-empty ID')
    if (!isRecord(entry.model)) continue
    if (Array.isArray(entry.model.nodes)) nodes += entry.model.nodes.length
    if (Array.isArray(entry.model.edges)) edges += entry.model.edges.length
  }
  if (nodes > MAX_BLOCKS || edges > MAX_CONNECTIONS) throw new InputError('bundle exceeds the block or connection limit')
  return raw
}
