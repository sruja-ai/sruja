import { plural } from '../model/summary.ts'

/** The heading over a multi-selection, for example "3 blocks and 5 connections selected". */
export function selectionTitle(blocks: number, connections: number): string {
  const parts = [counted(blocks, 'block'), counted(connections, 'connection')].filter((part) => part !== '')
  return parts.length === 0 ? 'Nothing selected' : `${parts.join(' and ')} selected`
}

function counted(n: number, word: string): string {
  return n === 0 ? '' : plural(n, word)
}
