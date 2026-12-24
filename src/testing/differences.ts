import type { ImportResult } from '../io/importExport.ts'
import { isRecord, isText } from '../model/guards.ts'

/** How a reading differs from the file in one field: it has no value for it, it has another value for it, or it holds the items of a list in another order. */
export type DifferenceKind = 'missing' | 'changed' | 'order'

/** One field of a diagram file that a reading of it does not bring back as the file has it: where it is in the file, how it differs, and what the file holds there. */
export type Difference = { path: string; kind: DifferenceKind; detail: string }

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
 * Every way `read` differs from the diagram file `original`. `original` is the file as plain JSON,
 * so what is expected comes from the file and from nothing the reader made. A field the reading has
 * no value for, has another value for, or holds in another order is listed. A field the reading adds,
 * such as a default, is not a difference and is not listed.
 */
export function differences(original: unknown, read: Opened): Difference[] {
  const found: Difference[] = []
  const file = isRecord(original) ? original : {}
  const { diagrams, ...rest } = file
  if (isList(diagrams)) {
    // A file of several diagrams: the first is the one the file is about, and the rest are saved beside it because its blocks open them.
    byId(diagrams, [read, ...read.others].map(asSaved), 'diagrams', found)
    walk(rest, read.systems === undefined ? {} : { systems: read.systems }, '', found)
  } else walk(file, read.model, '', found)
  return found
}

/**
 * Whether two parsed JSON values hold the same data: the same fields with the same values, and the same
 * items in the same order. The order of an object's keys is not data, so two writings of one diagram
 * that differ only there hold the same data.
 */
export function sameData(one: unknown, other: unknown): boolean {
  if (one === other) return true
  if (isList(one) && isList(other)) return one.length === other.length && one.every((item, at) => sameData(item, other[at]))
  if (isRecord(one) && isRecord(other)) {
    const keys = Object.keys(one)
    return keys.length === Object.keys(other).length && keys.every((key) => sameData(one[key], other[key]))
  }
  return false
}

/** A diagram as the reading holds it, in the shape the file saves one in. */
const asSaved = (one: Opened | Opened['others'][number]) => ({
  id: one.id,
  name: one.name,
  ...(one.systemId === undefined ? {} : { systemId: one.systemId }),
  ...(one.parent === undefined ? {} : { parent: one.parent }),
  model: one.model,
})

function walk(expected: unknown, actual: unknown, path: string, found: Difference[]): void {
  if (expected === actual) return
  if (isList(expected) && isList(actual)) {
    // A list whose every item names itself is followed by those names. Any other is followed by place.
    if ([...expected, ...actual].every((item) => idOf(item) !== undefined)) byId(expected, actual, path, found)
    else byPlace(expected, actual, path, found)
    return
  }
  if (isRecord(expected) && isRecord(actual)) {
    for (const [key, value] of Object.entries(expected)) {
      if (actual[key] === undefined) found.push({ path: under(path, key), kind: 'missing', detail: shown(value) })
      else walk(value, actual[key], under(path, key), found)
    }
    return
  }
  found.push({ path, kind: 'changed', detail: `${shown(expected)} became ${shown(actual)}` })
}

/** A list followed by place: the first with the first. One the reading no longer has is named by its place. */
function byPlace(expected: unknown[], actual: unknown[], path: string, found: Difference[]): void {
  expected.forEach((item, at) => {
    if (at < actual.length) walk(item, actual[at], `${path}[${at}]`, found)
    else found.push({ path: `${path}[${at}]`, kind: 'missing', detail: shown(item) })
  })
}

/** A list followed by the names of its items, so an item is found again wherever it moved to. Where each of the items the file and the reading both hold sits is a field of the list. */
function byId(expected: unknown[], actual: unknown[], path: string, found: Difference[]): void {
  const id = (item: unknown): string => idOf(item)!
  const held = new Map(actual.map((item) => [id(item), item]))
  for (const item of expected) {
    if (held.has(id(item))) walk(item, held.get(id(item)), `${path}[${id(item)}]`, found)
    else found.push({ path: `${path}[${id(item)}]`, kind: 'missing', detail: shown(item) })
  }
  const both = new Set(expected.map(id).filter((name) => held.has(name)))
  const places = (items: unknown[]): string => items.map(id).filter((name) => both.has(name)).join(', ')
  if (places(expected) !== places(actual)) found.push({ path, kind: 'order', detail: `${places(expected)} came back as ${places(actual)}` })
}
