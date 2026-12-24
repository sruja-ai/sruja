import type { ImportResult } from '../io/importExport.ts'
import { isRecord, isText } from '../model/guards.ts'

/** What became of a field: the reading has no value for it, has another value for it, or holds the items of a list in another order. */
export type Loss = 'missing' | 'changed' | 'order'

/** A field of a diagram file that a reading of it does not bring back: where it is in the file, what became of it, and what it held. */
export type LostField = { path: string; loss: Loss; detail: string }

/** A difference one file is allowed to have. Why the reader makes it is written beside the file that allows it. */
export type AllowedLoss = Pick<LostField, 'path' | 'loss'>

type Opened = Extract<ImportResult, { ok: true }>

/** How much of a value's JSON a report line holds. */
const SHOWN = 90

const isList = (value: unknown): value is unknown[] => Array.isArray(value)
const idOf = (value: unknown): string | undefined => (isRecord(value) && isText(value.id) ? value.id : undefined)

/** A value as one line of a report: its JSON, cut short when it is long. */
const shown = (value: unknown): string => {
  const text = JSON.stringify(value)
  return text.length > SHOWN ? `${text.slice(0, SHOWN - 1)}…` : text
}
const under = (path: string, key: string): string => (path === '' ? key : `${path}.${key}`)

/**
 * What `read` lost of the diagram file `original`. `original` is the file as plain JSON, so what is
 * expected comes from the file and from nothing the reader made. Every field of it that the reading
 * has no value for, has another value for, or holds in another order is listed. A field the reading
 * adds, such as a default, is not a loss. `allowed` names differences to leave out.
 */
export function lostFields(original: unknown, read: Opened, allowed: readonly AllowedLoss[] = []): LostField[] {
  const lost: LostField[] = []
  const file = isRecord(original) ? original : {}
  const { diagrams, ...rest } = file
  if (isList(diagrams)) {
    // A file of several diagrams: the first is the one the file is about, and the rest are saved beside it because its blocks open them.
    byId(diagrams, [read, ...read.others].map(asSaved), 'diagrams', lost)
    walk(rest, read.systems === undefined ? {} : { systems: read.systems }, '', lost)
  } else walk(file, read.model, '', lost)
  return lost.filter((one) => !allowed.some((skip) => skip.path === one.path && skip.loss === one.loss))
}

/** A diagram as the reading holds it, in the shape the file saves one in. */
const asSaved = (one: Opened | Opened['others'][number]) => ({
  id: one.id,
  name: one.name,
  ...(one.systemId === undefined ? {} : { systemId: one.systemId }),
  ...(one.parent === undefined ? {} : { parent: one.parent }),
  model: one.model,
})

function walk(expected: unknown, actual: unknown, path: string, lost: LostField[]): void {
  if (expected === actual) return
  if (isList(expected) && isList(actual)) {
    // A list whose every item names itself is followed by those names. Any other is followed by place.
    if ([...expected, ...actual].every((item) => idOf(item) !== undefined)) byId(expected, actual, path, lost)
    else byPlace(expected, actual, path, lost)
    return
  }
  if (isRecord(expected) && isRecord(actual)) {
    for (const [key, value] of Object.entries(expected)) {
      if (actual[key] === undefined) lost.push({ path: under(path, key), loss: 'missing', detail: shown(value) })
      else walk(value, actual[key], under(path, key), lost)
    }
    return
  }
  lost.push({ path, loss: 'changed', detail: `${shown(expected)} became ${shown(actual)}` })
}

/** A list followed by place: the first with the first. One the reading no longer has is named by its place. */
function byPlace(expected: unknown[], actual: unknown[], path: string, lost: LostField[]): void {
  expected.forEach((item, at) => {
    if (at < actual.length) walk(item, actual[at], `${path}[${at}]`, lost)
    else lost.push({ path: `${path}[${at}]`, loss: 'missing', detail: shown(item) })
  })
}

/** A list followed by the names of its items, so an item is found again wherever it moved to. Where each of the items the file and the reading both hold sits is a field of the list. */
function byId(expected: unknown[], actual: unknown[], path: string, lost: LostField[]): void {
  const id = (item: unknown): string => idOf(item)!
  const found = new Map(actual.map((item) => [id(item), item]))
  for (const item of expected) {
    if (found.has(id(item))) walk(item, found.get(id(item)), `${path}[${id(item)}]`, lost)
    else lost.push({ path: `${path}[${id(item)}]`, loss: 'missing', detail: shown(item) })
  }
  const held = new Set(expected.map(id).filter((name) => found.has(name)))
  const places = (items: unknown[]): string => items.map(id).filter((name) => held.has(name)).join(', ')
  if (places(expected) !== places(actual)) lost.push({ path, loss: 'order', detail: `${places(expected)} came back as ${places(actual)}` })
}
