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

/** Normalizes excerpts as they come from a file: the well-shaped ones only, blanks dropped, `undefined` when none are left. */
export function cleanRequirementExcerpts(raw: unknown): RequirementExcerpt[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const out: RequirementExcerpt[] = []
  for (const one of raw) {
    if (!one || typeof one !== 'object') continue
    const source = one as Record<string, unknown>
    const id = clean(source.id)
    const text = clean(source.text)
    if (!id || !text) continue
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

/** The excerpts that name one target, in file order. */
export function excerptsAbout(model: Pick<Model, 'requirements'>, target: string): RequirementExcerpt[] {
  return (model.requirements ?? []).filter((one) => one.targets.includes(target))
}

/** The model without any excerpts, for a copy that leaves this browser: pasted requirement text can be private even when its address is stripped. */
export function withoutRequirementExcerpts(model: Model): Model {
  if (model.requirements === undefined) return model
  const { requirements: _omitted, ...rest } = model
  return rest
}
