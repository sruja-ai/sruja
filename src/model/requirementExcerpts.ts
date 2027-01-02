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

const KNOWN_ENTRY_KEYS = ['id', 'text', 'targets', 'sourceUrl', 'sourceLabel', 'copiedAt']

/** Normalizes excerpts as they come from a file: the well-shaped ones only, every drop or rewrite said in `warnings`, `undefined` when none are left. */
export function cleanRequirementExcerpts(raw: unknown, warnings: string[] = []): RequirementExcerpt[] | undefined {
  if (raw === undefined) return undefined
  if (!Array.isArray(raw)) {
    warnings.push('requirements: is not a list, so it is kept exactly as it was written and shown nowhere')
    return undefined
  }
  const out: RequirementExcerpt[] = []
  const problems: string[] = []
  for (const one of raw) {
    if (!one || typeof one !== 'object' || Array.isArray(one)) {
      problems.push('an entry that is not a record')
      continue
    }
    const source = one as Record<string, unknown>
    const id = clean(source.id)
    const text = clean(source.text)
    if (!id || !text) {
      problems.push('an entry without an id or a text')
      continue
    }
    for (const key of Object.keys(source)) {
      if (!KNOWN_ENTRY_KEYS.includes(key)) problems.push(`the field "${key}" of the entry "${id}"`)
    }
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
  // What a problem cost depends on whether a readable entry remains: with one, the rest is left out on the
  // next save; with none, the list is kept exactly as written and shown nowhere. Nothing here says whether a
  // source or revision is missing — that is shown where the excerpt is read, and no question depends on it,
  // so it must not refuse a file.
  const fate = out.length > 0 ? 'so it is left out' : 'so the list is kept as it was written and shown nowhere'
  for (const problem of problems) warnings.push(`requirements: ${problem}, ${fate}`)
  return out.length === 0 ? undefined : out
}

/** The well-shaped excerpts that name one target, in file order. Stored models are not guaranteed to have been read through the cleaner, so it runs here too: anything unreadable is shown nowhere, never a reason to reject. */
export function excerptsAbout(model: Pick<Model, 'requirements'>, target: string): RequirementExcerpt[] {
  return cleanRequirementExcerpts(model.requirements)?.filter((one) => one.targets.includes(target)) ?? []
}

/** The model without any excerpts, for a copy that leaves this browser: pasted requirement text can be private even when its address is stripped. */
export function withoutRequirementExcerpts(model: Model): Model {
  if (model.requirements === undefined) return model
  const { requirements: _omitted, ...rest } = model
  return rest
}
