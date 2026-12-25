import { isRecord, isText } from './guards.ts'
import type { ExternalLink, Flow, Model } from './types.ts'

/*
 * Links from the drawing to records kept elsewhere, such as an issue in any tracker. Only the address
 * and an optional label are stored. The address is never fetched, and nothing about the record is
 * inferred from it. A link sits on the element it belongs to, so it moves, copies and goes with it.
 */

/** What a link is attached to: a block, a connection, a flow, or the diagram itself. */
export type ExternalLinkTarget = { kind: 'block' | 'connection' | 'flow'; id: string } | { kind: 'diagram' }

/** Why an address is refused: blank, not HTTP or HTTPS, not a whole address, or carrying a user name or password. */
export type ExternalUrlRefusal = 'empty' | 'scheme' | 'shape' | 'credentials'

/** Whitespace and invisible characters: a browser drops some of them, so the address opened would differ from the one shown. */
const HIDDEN_CHARACTER = /[\s\p{Cc}\p{Cf}]/u

/**
 * Checks an address a person pasted. Returns it exactly as given, apart from outer whitespace, with
 * the host a browser would go to, or the reason it is refused.
 */
export function readExternalUrl(text: string): { ok: true; url: string; host: string } | { ok: false; reason: ExternalUrlRefusal } {
  const url = text.trim()
  if (url === '') return { ok: false, reason: 'empty' }
  if (HIDDEN_CHARACTER.test(url)) return { ok: false, reason: 'shape' }
  if (!/^https?:\/\//i.test(url)) return { ok: false, reason: 'scheme' }
  // Read from the text, since the parser forgets an empty user name.
  if (/^https?:[\\/]*[^\\/?#]*@/i.test(url)) return { ok: false, reason: 'credentials' }
  try {
    return { ok: true, url, host: new URL(url).host }
  } catch {
    return { ok: false, reason: 'shape' }
  }
}

/**
 * Reads links from a file or the clipboard: the ones safe to open, each address once. Returns
 * undefined when none are left. Warnings name the place and never quote the address, which may hold a secret.
 */
export function cleanExternalLinks(raw: unknown, where = '', warnings: string[] = []): ExternalLink[] | undefined {
  if (!Array.isArray(raw)) {
    if (raw !== undefined) warnings.push(`${where}externalLinks: is not a list, so it is left out`)
    return undefined
  }
  const links: ExternalLink[] = []
  // A set, since a file or paste can hold any number of links.
  const seen = new Set<string>()
  raw.forEach((entry: unknown, index) => {
    const read = readExternalUrl(isRecord(entry) && isText(entry.url) ? entry.url : '')
    if (!read.ok) {
      warnings.push(`${where}externalLinks[${index}]: is not an HTTP or HTTPS address without a user name or password, so it is left out`)
      return
    }
    if (seen.has(read.url)) return
    seen.add(read.url)
    links.push(linkOf(read.url, isRecord(entry) && isText(entry.label) ? entry.label : undefined))
  })
  return links.length > 0 ? links : undefined
}

function linkOf(url: string, label: string | undefined): ExternalLink {
  const words = label?.trim()
  return words ? { url, label: words } : { url }
}

const NO_LINKS: readonly ExternalLink[] = []

/** The links on a target, in the order they were added. Empty when it has none or is gone. */
export function externalLinksOf(model: Model, target: ExternalLinkTarget): readonly ExternalLink[] {
  if (target.kind === 'diagram') return model.externalLinks ?? NO_LINKS
  if (target.kind === 'flow') {
    const flow = model.flows?.find((one) => one.id === target.id)
    return flow ? flowLinks(flow) : NO_LINKS
  }
  const holders = target.kind === 'block' ? model.nodes : model.edges
  return holders.find((one) => one.id === target.id)?.externalLinks ?? NO_LINKS
}

const checkedFlowLinks = new WeakMap<Flow, readonly ExternalLink[]>()

/**
 * Returns the links of a flow that are safe to show. Versions before links were shown on flows saved
 * them unchecked, and a kept diagram is not read again as a file when it is opened from the Library.
 */
function flowLinks(flow: Flow): readonly ExternalLink[] {
  const known = checkedFlowLinks.get(flow)
  if (known) return known
  const links = cleanExternalLinks(flow.externalLinks) ?? NO_LINKS
  checkedFlowLinks.set(flow, links)
  return links
}

/** A place that has a link, with the name to show for it. */
export type ExternalLinkPlace = { target: ExternalLinkTarget; name: string }

/**
 * Lists every place in the diagram with a link to exactly this address: the diagram itself, then blocks, connections
 * and flows. Places that would read the same are told apart by their ids.
 */
export function placesOfLink(model: Model, url: string): ExternalLinkPlace[] {
  const isHere = (links: readonly ExternalLink[] | undefined) => links?.some((link) => link.url === url) === true
  const has = (holder: { externalLinks?: ExternalLink[] }) => isHere(holder.externalLinks)
  const blockNames = new Map(model.nodes.map((node) => [node.id, node.name.trim() || node.id]))
  const nameOf = (id: string) => blockNames.get(id) ?? id
  const items = [
    ...model.nodes.filter(has).map((node) => ({ target: { kind: 'block', id: node.id } as const, name: nameOf(node.id) })),
    ...model.edges.filter(has).map((edge) => ({ target: { kind: 'connection', id: edge.id } as const, name: `${nameOf(edge.from)} → ${nameOf(edge.to)}` })),
    ...(model.flows ?? []).filter((flow) => isHere(flowLinks(flow))).map((flow) => ({ target: { kind: 'flow', id: flow.id } as const, name: `Scenario: ${flow.name}` })),
  ]
  const times = new Map<string, number>()
  for (const { name } of items) times.set(name, (times.get(name) ?? 0) + 1)
  const places = items.map(({ target, name }) => ({ target, name: times.get(name)! > 1 ? `${name} (${target.id})` : name }))
  return has(model) ? [{ target: { kind: 'diagram' }, name: 'The diagram itself' }, ...places] : places
}

/** Whether two targets are the same place in one diagram. */
const isSameTarget = (one: ExternalLinkTarget, other: ExternalLinkTarget): boolean =>
  one.kind === 'diagram' || other.kind === 'diagram' ? one.kind === other.kind : one.kind === other.kind && one.id === other.id

/** Lists the places of `placesOfLink` other than the one given. */
export function otherPlacesOfLink(model: Model, url: string, from: ExternalLinkTarget): ExternalLinkPlace[] {
  return placesOfLink(model, url).filter(({ target }) => !isSameTarget(target, from))
}

/** Returns the blocks among the places, and both ends of each connection among them. */
export function blocksOfTargets(targets: readonly ExternalLinkTarget[], model: Model): string[] {
  const ends = model.edges.filter((edge) => targets.some((target) => target.kind === 'connection' && target.id === edge.id)).flatMap((edge) => [edge.from, edge.to])
  return [...new Set([...targets.flatMap((target) => (target.kind === 'block' ? [target.id] : [])), ...ends])]
}

/** Attaches a link. Returns the same model when the address is refused, already there, or the target is gone. */
export function addExternalLink(model: Model, target: ExternalLinkTarget, link: ExternalLink): Model {
  const read = readExternalUrl(link.url)
  const links = externalLinksOf(model, target)
  if (!read.ok || links.some((one) => one.url === read.url)) return model
  return withLinks(model, target, [...links, linkOf(read.url, link.label)])
}

/** Takes a link away by its address. Returns the same model when the target does not have it. */
export function removeExternalLink(model: Model, target: ExternalLinkTarget, url: string): Model {
  const links = externalLinksOf(model, target)
  const kept = links.filter((link) => link.url !== url)
  return kept.length === links.length ? model : withLinks(model, target, kept)
}

function withLinks(model: Model, target: ExternalLinkTarget, links: ExternalLink[]): Model {
  if (target.kind === 'diagram') return holding(model, links)
  const change = <T extends { id: string; externalLinks?: ExternalLink[] }>(items: T[]): T[] =>
    items.some((item) => item.id === target.id) ? items.map((item) => (item.id === target.id ? holding(item, links) : item)) : items
  if (target.kind === 'block') return replacing(model, 'nodes', change(model.nodes))
  if (target.kind === 'connection') return replacing(model, 'edges', change(model.edges))
  return model.flows ? replacing(model, 'flows', change(model.flows)) : model
}

/** Returns the model with one list replaced, or the same model when the list is the same. */
function replacing<K extends 'nodes' | 'edges' | 'flows'>(model: Model, key: K, items: Model[K]): Model {
  return items === model[key] ? model : { ...model, [key]: items }
}

/** The holder with these links, and without the key when there are none. */
function holding<T extends { externalLinks?: ExternalLink[] }>(holder: T, links: ExternalLink[]): T {
  const next = { ...holder }
  if (links.length > 0) next.externalLinks = links
  else delete next.externalLinks
  return next
}

/** Every place in a model that can hold links. */
type LinkHolder = { externalLinks?: ExternalLink[]; concerns?: import('./concerns.ts').Concern[] }
const holdersOf = (model: Model): LinkHolder[] => [model, ...model.nodes, ...model.edges, ...(model.flows ?? [])]

/** Addresses on all four kinds of target, in drawing order. */
export const externalUrlsOf = (model: Model): string[] =>
  holdersOf(model).flatMap(holder => [
    ...(holder.externalLinks?.map(link => link.url) ?? []),
    ...(Array.isArray(holder.concerns) ? holder.concerns.flatMap(item => typeof item?.source === 'string' ? [item.source] : []) : []),
  ])

/** Whether the model holds a link anywhere. */
export const hasExternalLinks = (model: Model): boolean => holdersOf(model).some((holder) => holder.externalLinks !== undefined || (Array.isArray(holder.concerns) && holder.concerns.some(item => typeof item?.source === 'string')))

function stripSources<T extends LinkHolder>(holder: T): T {
  const next = holding(holder, [])
  if (Array.isArray(holder.concerns)) next.concerns = holder.concerns.map(item => {
    if (!isRecord(item)) return item
    const { source: _private, ...rest } = item
    return rest
  })
  return next
}

/** The model without any links, for a copy that leaves this browser: an address can name a private system. */
export function withoutExternalLinks(model: Model): Model {
  if (!hasExternalLinks(model)) return model
  const bare = stripSources(model)
  return {
    ...bare,
    nodes: model.nodes.map(stripSources),
    edges: model.edges.map(stripSources),
    ...(model.flows ? { flows: model.flows.map(stripSources) } : {}),
  }
}
