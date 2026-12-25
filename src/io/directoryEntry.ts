/*
 * What the Workspace directory shows of a team link. The share service reads it from the published diagram, and the app
 * can show the same before a link is listed. This file imports nothing, since the service's image has only the files it names.
 */

/** A block a search can find, with the diagram it is in. A diagram published on its own has no id in the file. */
export type DirectoryBlock = { diagram?: string; diagramName?: string; block: string; name: string }

export type DirectoryEntry = { purpose: string; team: string; blocks: DirectoryBlock[] }

/** The longest title a team link has. */
export const TITLE_LIMIT = 200

/** The most an entry holds, so that many can be read in one search. `size` is the length of all its blocks as JSON. */
const LIMITS = { purpose: 300, team: 100, name: 80, blocks: 300, size: 32_000 }

/** A word as an email address is written: no spaces, brackets or list separators. Each character is read once, so a long text takes no longer. */
const WORD = /[^\s<>(),;]+/g
/** The brackets an address was written in. */
const EMPTY_BRACKETS = /[<(] ?[>)]/g

/** The ids a link to a block can carry. Any other could not be opened from a result. */
const ID = /^[A-Za-z0-9_-]{1,100}$/

type Fields = Record<string, unknown>
const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value)
export const fieldsOf = (value: unknown): Fields => (isFields(value) ? value : {})
export const listOf = (value: unknown): Fields[] => (Array.isArray(value) ? value.filter(isFields) : [])
const idOf = (value: unknown): string | undefined => (typeof value === 'string' && ID.test(value) ? value : undefined)

/** The editor and reverse index must agree on which link first claims a block. */
export function isServiceTarget(value: unknown): value is { block: string; diagram?: string } {
  return isFields(value) && idOf(value.block) !== undefined && (value.diagram === undefined || idOf(value.diagram) !== undefined)
}


/** Returns the diagrams of a published file. A diagram published on its own is one without an id or a name. */
export function modelsOf(published: unknown): Fields[] {
  const file = fieldsOf(published)
  return Array.isArray(file.diagrams) ? listOf(file.diagrams) : [{ model: file }]
}

/** Whether a word has an @ with something on both sides of it. A search folds a full-width ＠ to @, so it counts as one. */
const isAddress = (word: string): boolean => {
  const plain = word.normalize('NFKC')
  const at = plain.indexOf('@', 1)
  return at !== -1 && at < plain.length - 1
}

/** Returns text for the directory on one line, without email addresses: the directory names no person. Anything but text gives ''. */
export function directoryText(value: unknown, limit: number): string {
  if (typeof value !== 'string') return ''
  const named = value.replace(WORD, (word) => (isAddress(word) ? '' : word))
  return named.replace(/\s+/g, ' ').replace(EMPTY_BRACKETS, '').replace(/\s+/g, ' ').trim().slice(0, limit)
}

/**
 * Returns the directory entry of a published diagram or bundle: the purpose and owner written on its first diagram, and
 * the name of every block. Groups, notes and stand-ins are left out, and so is everything else in the file.
 */
export function directoryEntryOf(published: unknown): DirectoryEntry {
  const diagrams = modelsOf(published)
  const main = fieldsOf(diagrams[0]?.model)
  const blocks = diagrams.flatMap(({ id, name, model }: Fields) => {
    const place = { diagram: idOf(id), diagramName: directoryText(name, LIMITS.name) }
    return listOf(fieldsOf(model).nodes).flatMap((node): DirectoryBlock[] => {
      const block = idOf(node.id)
      const blockName = directoryText(node.name, LIMITS.name)
      if (block === undefined || blockName === '' || node.type === 'group' || node.type === 'note' || node.standIn) return []
      return [{ ...(place.diagram ? { diagram: place.diagram } : {}), ...(place.diagramName ? { diagramName: place.diagramName } : {}), block, name: blockName }]
    })
  })
  return {
    purpose: directoryText(fieldsOf(main.overview).purpose, LIMITS.purpose),
    team: directoryText(fieldsOf(main.about).owner, LIMITS.team),
    blocks: blocksWithin(blocks),
  }
}

/** Returns the blocks that fit in an entry, from the first on. */
function blocksWithin(blocks: readonly DirectoryBlock[]): DirectoryBlock[] {
  let size = 0
  const fit = blocks.slice(0, LIMITS.blocks).findIndex((block) => (size += JSON.stringify(block).length + 1) > LIMITS.size)
  return blocks.slice(0, fit === -1 ? LIMITS.blocks : fit)
}
