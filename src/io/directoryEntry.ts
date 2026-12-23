/*
 * What the Workspace directory shows of a team link. The share service reads it from the published diagram, and the app
 * can show the same before a link is listed. This file imports nothing, since the service's image has only the files it names.
 */

/** A block a search can find, with the diagram it is in. A diagram published on its own has no id in the file. */
export type DirectoryBlock = { diagram?: string; diagramName?: string; block: string; name: string }

export type DirectoryEntry = { purpose: string; team: string; blocks: DirectoryBlock[] }

/** The most an entry holds, so that many can be read in one search. `size` is the length of all its blocks as JSON. */
const LIMITS = { purpose: 300, team: 100, name: 80, blocks: 300, size: 32_000 }

/** An email address, with the brackets it is often written in. */
const ADDRESS = /[<(]?[^\s<>(),;]+@[^\s<>(),;]+[>)]?/g

/** The ids a link to a block can carry. Any other could not be opened from a result. */
const ID = /^[A-Za-z0-9_-]{1,100}$/

type Fields = Record<string, unknown>
const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value)
const fieldsOf = (value: unknown): Fields => (isFields(value) ? value : {})
const listOf = (value: unknown): Fields[] => (Array.isArray(value) ? value.filter(isFields) : [])
const wordsOf = (value: unknown, limit: number): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, limit) : '')
const idOf = (value: unknown): string | undefined => (typeof value === 'string' && ID.test(value) ? value : undefined)

/**
 * Returns the directory entry of a published diagram or bundle: the purpose and owner written on its first diagram, and
 * the name of every block. An email address in the purpose or owner is left out: the directory names no person. Groups, notes and stand-ins are left out, and so is everything else in the file.
 */
export function directoryEntryOf(published: unknown): DirectoryEntry {
  const file = fieldsOf(published)
  const diagrams = Array.isArray(file.diagrams) ? listOf(file.diagrams) : [{ model: file }]
  const main = fieldsOf(diagrams[0]?.model)
  const blocks = diagrams.flatMap(({ id, name, model }: Fields) => {
    const place = { diagram: idOf(id), diagramName: wordsOf(name, LIMITS.name) }
    return listOf(fieldsOf(model).nodes).flatMap((node): DirectoryBlock[] => {
      const block = idOf(node.id)
      const blockName = wordsOf(node.name, LIMITS.name)
      if (block === undefined || blockName === '' || node.type === 'group' || node.type === 'note' || node.standIn) return []
      return [{ ...(place.diagram ? { diagram: place.diagram } : {}), ...(place.diagramName ? { diagramName: place.diagramName } : {}), block, name: blockName }]
    })
  })
  return {
    purpose: wordsOf(withoutAddresses(fieldsOf(main.overview).purpose), LIMITS.purpose),
    team: wordsOf(withoutAddresses(fieldsOf(main.about).owner), LIMITS.team),
    blocks: blocksWithin(blocks),
  }
}

const withoutAddresses = (value: unknown): unknown => (typeof value === 'string' ? value.replace(ADDRESS, ' ') : value)

/** Returns the blocks that fit in an entry, from the first on. */
function blocksWithin(blocks: readonly DirectoryBlock[]): DirectoryBlock[] {
  let size = 0
  const fit = blocks.slice(0, LIMITS.blocks).findIndex((block) => (size += JSON.stringify(block).length + 1) > LIMITS.size)
  return blocks.slice(0, fit === -1 ? LIMITS.blocks : fit)
}
