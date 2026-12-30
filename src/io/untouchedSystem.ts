import type { Model } from '../model/types.ts'
import { besidesCore } from '../packs/registry.ts'
import { UNTITLED_SYSTEM } from './diagrams.ts'
import { UNTITLED_DIAGRAM, type Saved } from './storage.ts'

/** What every new diagram carries. Anything else a model holds was written by someone. Packs are looked at apart: only core is given. */
const GIVEN: ReadonlySet<string> = new Set(['version', 'packs'])

const isEmpty = (value: unknown): boolean =>
  value === undefined || value === '' || (typeof value === 'object' && (value === null || Object.values(value).every(isEmpty)))

const nothingWritten = (model: Model): boolean =>
  besidesCore(model.packs).length === 0 && Object.entries(model).every(([key, value]) => GIVEN.has(key) || isEmpty(value))

/** A second blank system is numbered: "Untitled system (2)". */
export const isUntitledSystemName = (name: string): boolean => name.replace(/ \(\d+\)$/, '') === UNTITLED_SYSTEM

const isUntitled = (name: string): boolean => {
  const base = name.replace(/ \(\d+\)$/, '').toLowerCase()
  return base === '' || base === UNTITLED_SYSTEM.toLowerCase() || base === UNTITLED_DIAGRAM.toLowerCase()
}

/**
 * The untitled system that takes a name from its root diagram being called `diagramName`, and that name. Undefined when
 * the diagram is no system's root, its system already has a name, or the diagram's own name is still an untitled one.
 */
export function nameForUntitledSystem(saved: Pick<Saved, 'systems'>, diagramId: string, diagramName: string): { systemId: string; name: string } | undefined {
  const system = Object.values(saved.systems).find((one) => one.rootDiagramId === diagramId)
  if (system === undefined || !isUntitledSystemName(system.name)) return undefined
  const name = diagramName.trim().replace(/ overview$/i, '')
  return isUntitled(name) ? undefined : { systemId: system.id, name }
}

/**
 * Whether the open diagram is the only one of a system nobody has named, drawn in, written on or
 * chosen a pack for, so that an example can take its place without losing anything. `open` is the
 * diagram as it is on screen.
 */
export function isUntouchedSystem(open: { id: string; name: string; model: Model }, kept: Pick<Saved, 'diagrams' | 'systems'>): boolean {
  if (!nothingWritten(open.model)) return false
  const systemId = kept.diagrams.find((diagram) => diagram.id === open.id)?.systemId
  const system = systemId === undefined ? undefined : kept.systems[systemId]
  // A diagram the browser has not kept, or kept outside any system, has only its own name to go by.
  if (system === undefined) return open.name === UNTITLED_DIAGRAM || (open.name.endsWith(' overview') && isUntitledSystemName(open.name.slice(0, -' overview'.length)))
  const unnamed = isUntitledSystemName(system.name) && (open.name === `${system.name} overview` || open.name === UNTITLED_DIAGRAM)
  return unnamed && !kept.diagrams.some((diagram) => diagram.id !== open.id && diagram.systemId === systemId)
}
