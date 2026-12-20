import type { BlockAbout, Model, ModelNode } from './types.ts'

/** Keys allowed on a block's `about` metadata (spec 19, N.5). */
export const ABOUT_KEYS = ['owner', 'repository', 'docs', 'api', 'dashboard', 'runbook'] as const

export type AboutLinkKey = Exclude<keyof BlockAbout, 'owner'>

export const ABOUT_FIELDS: readonly { key: keyof BlockAbout; label: string; kind: 'text' | 'url'; placeholder: string }[] = [
  { key: 'owner', label: 'Owner', kind: 'text', placeholder: 'Payments team' },
  { key: 'repository', label: 'Repository', kind: 'url', placeholder: 'https://github.com/org/repo' },
  { key: 'docs', label: 'Docs', kind: 'url', placeholder: 'https://docs.example.com/service' },
  { key: 'api', label: 'API', kind: 'url', placeholder: 'https://example.com/openapi.yaml' },
  { key: 'dashboard', label: 'Dashboard', kind: 'url', placeholder: 'https://grafana.example.com/d/...' },
  { key: 'runbook', label: 'Runbook', kind: 'url', placeholder: 'https://wiki.example.com/runbook' },
]

/** Normalizes `about`, keeping only non-empty strings and returning `undefined` when nothing is set. */
export function cleanAbout(raw: unknown): BlockAbout | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const source = raw as Record<string, unknown>
  const out: BlockAbout = {}
  for (const key of ABOUT_KEYS) {
    const value = source[key]
    if (typeof value !== 'string') continue
    const trimmed = value.trim()
    if (trimmed !== '') out[key] = trimmed
  }
  return Object.keys(out).length === 0 ? undefined : out
}

/** Returns `url` when it uses an explicit http(s) scheme, or `null` so unsafe schemes never open. */
export function safeHref(url: string | undefined): string | null {
  if (!url) return null
  const trimmed = url.trim()
  if (/^https?:\/\/\S+$/i.test(trimmed)) return trimmed
  return null
}

/** Valid clickable links from a block's `about` metadata, in display order. */
export function aboutLinks(about: BlockAbout | undefined): { key: AboutLinkKey; label: string; href: string }[] {
  if (!about) return []
  const out: { key: AboutLinkKey; label: string; href: string }[] = []
  for (const field of ABOUT_FIELDS) {
    if (field.key === 'owner') continue
    const href = safeHref(about[field.key])
    if (href) out.push({ key: field.key, label: field.label, href })
  }
  return out
}

/** Where a resolved about value was read from, so an inherited one can be shown and traced. */
export type AboutSource = { kind: 'block' } | { kind: 'group'; id: string; name: string } | { kind: 'diagram' }

/** One about field as it answers for a block: the value, and where it came from. */
export type AboutValue = { value: string; source: AboutSource }

/** Every about field of a block, resolved through its parent groups and the diagram's defaults. */
export type ResolvedAbout = Partial<Record<keyof BlockAbout, AboutValue>>

/**
 * Resolves each about field of a block (roadmap #166): the block's own value first, then the
 * nearest parent group naming one, then the diagram's defaults. Fields resolve independently,
 * and a sibling is never consulted. Inherited values are read here, never written into the block.
 */
export function resolveAbout(
  nodes: readonly ModelNode[] | ReadonlyMap<string, ModelNode>,
  diagramAbout: BlockAbout | undefined,
  blockId: string,
): ResolvedAbout {
  const nodeOf = (id: string) => 'get' in nodes ? nodes.get(id) : nodes.find((node) => node.id === id)
  // The block, then each parent group outwards. A parent chain that loops stops where it started.
  const chain: ModelNode[] = []
  const seen = new Set<string>()
  let at = nodeOf(blockId)
  while (at && !seen.has(at.id)) {
    seen.add(at.id)
    chain.push(at)
    const parent = at.parent
    at = parent === undefined ? undefined : nodeOf(parent)
  }

  const out: ResolvedAbout = {}
  for (const field of ABOUT_FIELDS) {
    for (const node of chain) {
      const value = node.about?.[field.key]
      if (typeof value === 'string' && value.trim() !== '') {
        // The block's own words — including a group's, which are its own before they are anyone's
        // default — read as their own; only an ancestor group is said to be what was inherited (the
        // whole-PR review caught a group reading its own owner as inherited from itself).
        const isSelf = node.id === blockId
        out[field.key] = {
          value,
          source: !isSelf && node.type === 'group' ? { kind: 'group', id: node.id, name: node.name } : { kind: 'block' },
        }
        break
      }
    }
    if (out[field.key] === undefined) {
      const value = diagramAbout?.[field.key]
      if (typeof value === 'string' && value.trim() !== '') out[field.key] = { value, source: { kind: 'diagram' } }
    }
  }
  return out
}

/** Resolves a block's about from a whole model: the same chain, with the diagram's defaults at the end. */
export function resolvedAboutOf(modelLike: Pick<Model, 'nodes' | 'about'>, blockId: string): ResolvedAbout {
  return resolveAbout(modelLike.nodes, modelLike.about, blockId)
}

/** The plain value of one resolved field, when any source answers. */
export function aboutValueOf(resolved: ResolvedAbout, key: keyof BlockAbout): string | undefined {
  return resolved[key]?.value
}

/** The resolved values as a plain `BlockAbout`, ready for the readers that take one. Empty when nothing answers. */
export function plainAboutOf(resolved: ResolvedAbout): BlockAbout {
  const out: BlockAbout = {}
  for (const field of ABOUT_FIELDS) {
    const value = resolved[field.key]?.value
    if (value !== undefined) out[field.key] = value
  }
  return out
}
