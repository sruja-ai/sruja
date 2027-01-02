import type { Model, RequirementExcerpt } from './types.ts'

/*
 * Requirement excerpts (spike for issue #1551): a requirement sentence copied from a document kept
 * elsewhere — Drive, Notion, Confluence — pinned to the blocks it speaks about, with the source
 * address and the revision it was copied at. The external document stays authoritative; this is a
 * labeled copy, never a sync. THROWAWAY PROTOTYPE for the three-arm validation test: nothing here is
 * a commitment to ship. Nothing in the app edits the list yet — a fixture or a text editor writes it —
 * and a shared copy leaves the excerpts out entirely, since pasted requirement text can be private
 * even when its address is stripped.
 */

const clean = (text: unknown): string | undefined => {
  if (typeof text !== 'string') return undefined
  const trimmed = text.trim()
  return trimmed === '' ? undefined : trimmed
}

/** Normalizes excerpts as they come from a file: the well-shaped ones only, every drop or rewrite said in `warnings`, `undefined` when none are left. */
export function cleanRequirementExcerpts(raw: unknown, warnings: string[] = []): RequirementExcerpt[] | undefined {
  if (raw === undefined) return undefined
  if (!Array.isArray(raw)) {
    warnings.push('requirements: is not a list, so it is kept exactly as it was written and shown nowhere')
    return undefined
  }
  const out: RequirementExcerpt[] = []
  for (const one of raw) {
    if (!one || typeof one !== 'object' || Array.isArray(one)) {
      warnings.push('requirements: an entry that is not a record is left out')
      continue
    }
    const source = one as Record<string, unknown>
    const id = clean(source.id)
    const text = clean(source.text)
    if (!id || !text) {
      warnings.push('requirements: an entry without an id or a text is left out')
      continue
    }
    if (clean(source.sourceUrl) === undefined) warnings.push(`requirements "${id}": says no source it was copied from`)
    if (clean(source.copiedAt) === undefined) warnings.push(`requirements "${id}": says no revision or date it was copied at`)
    if (!Array.isArray(source.targets)) warnings.push(`requirements "${id}": targets is not a list, so it is read as naming no block`)
    const targets = Array.isArray(source.targets)
      ? source.targets.filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== '')
      : []
    const excerpt: RequirementExcerpt = { id, text, targets }
    const sourceUrl = clean(source.sourceUrl)
    const sourceLabel = clean(source.sourceLabel)
    const copiedAt = clean(source.copiedAt)
    if (sourceUrl !== undefined) excerpt.sourceUrl = sourceUrl
    if (sourceLabel !== undefined) excerpt.sourceLabel = sourceLabel
    if (copiedAt !== undefined) excerpt.copiedAt = copiedAt
    out.push(excerpt)
  }
  return out.length === 0 ? undefined : out
}

/** The excerpts that name one target, in file order. Stored models are not guaranteed to have been read through the cleaner, so anything unreadable is skipped, never a reason to fail. */
export function excerptsAbout(model: Pick<Model, 'requirements'>, target: string): RequirementExcerpt[] {
  const list = model.requirements
  if (!Array.isArray(list)) return []
  return list.filter((one) => Array.isArray(one?.targets) && one.targets.includes(target))
}

/** The model without any excerpts, for a copy that leaves this browser: pasted requirement text can be private even when its address is stripped. */
export function withoutRequirementExcerpts(model: Model): Model {
  if (model.requirements === undefined) return model
  const { requirements: _omitted, ...rest } = model
  return rest
}
