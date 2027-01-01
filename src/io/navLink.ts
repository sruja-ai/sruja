import type { Saved } from './storage.ts'

/*
 * The local address of a diagram: ?system=<systemId>&diagram=<diagramId>. The ids are the store's
 * own, never the names on show. What an incoming address lands on is decided here, once, purely:
 * the diagram asked for where the pair stands, the system's own last place where only the system
 * stands, and the last system here with a word of explanation where nothing asked for is kept.
 */

export const lenses = ['about', 'questions', 'flows', 'changes'] as const
export type Lens = typeof lenses[number]

export function lensOf(value: unknown): Lens | undefined {
  return lenses.find(lens => lens === value)
}

export function lensForTab(tab: string): Lens {
  return tab === 'review' ? 'questions' : tab === 'changes' ? 'changes' : tab === 'flows' || tab === 'journeys' ? 'flows' : 'about'
}

export function overviewForLens(tab: OverviewTab, lens?: Lens): OverviewTab {
  if (!lens || lensForTab(tab) === lens) return tab
  return lens === 'questions' ? 'review' : lens === 'changes' ? 'changes' : lens === 'flows' ? 'journeys' : 'home'
}

export type OverviewTab = 'changes' | 'home' | 'journeys' | 'diagrams' | 'ownership' | 'review'

export function overviewTabOf(value: unknown): OverviewTab | undefined {
  return value === 'changes' || value === 'home' || value === 'journeys' || value === 'diagrams' || value === 'ownership' || value === 'review' ? value : undefined
}

export type LocalRoute = { systemId: string | null; diagramId: string | null }

/** Whether the search names a system or a diagram, and which. Nothing when it names neither. */
export function localRouteIn(search: string): LocalRoute | null {
  const asked = new URLSearchParams(search)
  const systemId = asked.get('system')?.trim() || null
  const diagramId = asked.get('diagram')?.trim() || null
  if (systemId === null && diagramId === null) return null
  return { systemId, diagramId }
}

/** Where a landing goes, and whether the person is to be told their named place was not kept. Nothing when there is nothing here to land in. */
export function landingFor(route: LocalRoute, saved: Saved): { systemId: string; diagramId: string; stale: boolean } | null {
  const lastSystem = (): string | undefined => {
    const named = saved.lastOpenedSystemId ?? undefined
    if (named !== undefined && saved.systems[named] !== undefined) return named
    const kept = Object.values(saved.systems)
    return kept.length === 1 ? kept[0]!.id : undefined
  }
  const systemOf = (systemId: string | null): { id: string; stale: boolean } | null => {
    if (systemId !== null && saved.systems[systemId] !== undefined) return { id: systemId, stale: false }
    const fallback = lastSystem()
    return fallback === undefined ? null : { id: fallback, stale: true }
  }
  const whereItsVisitorWas = (systemId: string): string | undefined => {
    const system = saved.systems[systemId]
    const last = system?.lastOpenedDiagramId
    if (last !== undefined && saved.diagrams.some((diagram) => diagram.id === last && diagram.systemId === systemId)) return last
    return saved.diagrams.some((diagram) => diagram.id === system?.rootDiagramId) ? system!.rootDiagramId : undefined
  }

  // A diagram named alone stands where its system stands.
  if (route.systemId === null) {
    if (route.diagramId === null) return null
    const own = saved.diagrams.find((diagram) => diagram.id === route.diagramId)
    if (own !== undefined && own.systemId !== '' && saved.systems[own.systemId] !== undefined) return { systemId: own.systemId, diagramId: own.id, stale: false }
    const fallback = systemOf(null)
    return fallback === null ? null : { systemId: fallback.id, diagramId: whereItsVisitorWas(fallback.id) ?? fallback.id, stale: true }
  }
  const system = systemOf(route.systemId)
  if (system === null) return null
  const home = whereItsVisitorWas(system.id)
  if (home === undefined) return null
  // The diagram opens only where it is kept, in the system named: a diagram from another system is
  // never followed into that system, and one that is gone leaves the person where the system was.
  const asked = route.diagramId
  if (asked !== null) {
    const kept = saved.diagrams.find((diagram) => diagram.id === asked && diagram.systemId === system.id)
    if (kept !== undefined) return { systemId: system.id, diagramId: kept.id, stale: system.stale }
  }
  return { systemId: system.id, diagramId: home, stale: system.stale || route.diagramId !== null }
}

/** The search with the system and the diagram set, and everything else left as it was. */
export function searchFor(search: string, systemId: string, diagramId: string, overview?: OverviewTab, lens?: Lens): string {
  const asked = new URLSearchParams(search)
  asked.set('system', systemId)
  asked.set('diagram', diagramId)
  if (overview) asked.set('overview', overview)
  else asked.delete('overview')
  if (lens) asked.set('lens', lens)
  else asked.delete('lens')
  const kept = asked.toString()
  return kept ? `?${kept}` : ''
}

/** The whole address a landing stands at: the same path, the search that names where it is, and the hash as it was. */
export function addressFor(pathname: string, search: string, hash: string, systemId: string, diagramId: string, overview?: OverviewTab, lens?: Lens): string {
  return `${pathname}${searchFor(search, systemId, diagramId, overview, lens)}${hash}`
}
