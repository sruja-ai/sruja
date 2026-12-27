import { isRecord } from '../../src/model/guards.ts'
import { InputError } from './readInput.ts'

/** One diagram read from a file, and the id and name a saved bundle gave it. */
export type DiagramInput = { diagram: Record<string, unknown>; id?: string; name?: string }

/** Single-diagram commands must never silently review just the first drawing. */
export function diagramsOf(parsed: unknown, where: string, allowMany = false): DiagramInput[] {
  if (!isRecord(parsed)) throw new InputError(`${where}: is not a JSON object`)
  if (Array.isArray(parsed.nodes)) return [{ diagram: parsed }]
  if (isRecord(parsed.model) && Array.isArray(parsed.model.nodes)) return [{ diagram: parsed.model }]
  const entries = parsed.diagrams
  if (!Array.isArray(entries) || !entries.length) throw new InputError(`${where}: holds no diagram`)
  if (!allowMany && entries.length > 1) {
    throw new InputError(`${where}: holds ${entries.length} diagrams; name a file with one diagram, or use check, questions, diff or context (MCP: system_context)`)
  }

  const names = new Set<string>()
  return entries.map((entry: unknown, index) => {
    const path = entries.length > 1 ? `${where}: diagram ${index + 1}` : where
    if (!isRecord(entry) || !isRecord(entry.model) || !Array.isArray(entry.model.nodes)) {
      throw new InputError(`${path}: holds no diagram`)
    }
    const name = typeof entry.name === 'string' ? entry.name : undefined
    const id = entries.length > 1 && typeof entry.id === 'string' && entry.id.trim() ? entry.id : undefined
    if (entries.length > 1) {
      if (!name?.trim()) throw new InputError(`${path}: missing name`)
      if (names.has(name)) throw new InputError(`${path}: duplicate name ${JSON.stringify(name)}`)
      names.add(name)
    }
    return { diagram: entry.model, ...(id === undefined ? {} : { id }), name }
  })
}
