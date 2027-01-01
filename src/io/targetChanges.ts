import type { BlockRow, ChangedRow, ConnectionRow, DrawingDifferences, SettingChange } from './drawingDifferences.ts'

/*
 * The differences between two diagrams as the work that takes this one to the other: blocks and connections the other
 * design has and this one does not are work to add, those only this one has are work to remove, and what both have but
 * differ on is work to change. Nothing here says whether a change is done — that is for whoever works through the list.
 */

/** One change that brings this diagram to the other. `currentId` is the id here, `targetId` the id in the other design; either is left out where that side has no such block or connection. */
export type TargetChange = { key: string; kind: 'block' | 'connection'; change: 'add' | 'remove' | 'change'; label: string; settings: SettingChange[]; currentId?: string; targetId?: string }

/** A stable key for one change, from its kind, direction and the ids on both sides. Ids are numbered per diagram, so the same id on the two sides of a comparison must not share a key. */
const keyOf = (kind: TargetChange['kind'], change: TargetChange['change'], currentId: string | undefined, targetId: string | undefined): string => JSON.stringify([kind, change, currentId ?? null, targetId ?? null])

const connectionLabel = (from: string, to: string, label?: string) => `${from} → ${to}${label ? ` “${label}”` : ''}`

const addedBlock = (block: BlockRow): TargetChange => ({ key: keyOf('block', 'add', undefined, block.id), kind: 'block', change: 'add', label: block.name, settings: [], targetId: block.id })

const addedConnection = (connection: ConnectionRow): TargetChange => ({ key: keyOf('connection', 'add', undefined, connection.id), kind: 'connection', change: 'add', label: connectionLabel(connection.from, connection.to, connection.label), settings: [], targetId: connection.id })

const removedBlock = (block: BlockRow): TargetChange => ({ key: keyOf('block', 'remove', block.id, undefined), kind: 'block', change: 'remove', label: block.name, settings: [], currentId: block.id })

const removedConnection = (connection: ConnectionRow): TargetChange => ({ key: keyOf('connection', 'remove', connection.id, undefined), kind: 'connection', change: 'remove', label: connectionLabel(connection.from, connection.to, connection.label), settings: [], currentId: connection.id })

const changedRow = (row: ChangedRow): TargetChange => ({ key: keyOf(row.kind, 'change', row.mineId, row.id), kind: row.kind, change: 'change', label: row.what, settings: row.changes, currentId: row.mineId, targetId: row.id })

/** The work that takes this diagram to the other: what to add, what to remove and what to change, in that order. */
export function targetChanges(differences: DrawingDifferences): TargetChange[] {
  const { onlyInMine, onlyInOther, changed } = differences
  return [
    ...onlyInOther.blocks.map(addedBlock),
    ...onlyInOther.connections.map(addedConnection),
    ...onlyInMine.blocks.map(removedBlock),
    ...onlyInMine.connections.map(removedConnection),
    ...changed.map(changedRow),
  ]
}

export const actions = { add: 'Add', change: 'Change', remove: 'Remove' }

export function setting({ label, before, after }: SettingChange) {
  return before === undefined || after === undefined ? `${label} differs` : `${label} · ${before} → ${after}`
}

export function itemLabel(row: TargetChange) {
  return [actions[row.change] + ' ' + row.kind + ' · ' + row.label, ...row.settings.map(setting)].join(' · ')
}
