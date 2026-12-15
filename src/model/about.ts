import type { BlockAbout } from './types.ts'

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
