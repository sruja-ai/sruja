import type { Model, OverviewJourneyRef, OverviewMeta } from './types.ts'

/*
 * The overview words a system writes about itself (roadmap #206): its purpose, and the journeys
 * chosen to stand for its outcomes. They live on the system's top diagram, so the whole system
 * carries them through a save, an export or an import. A file from a version that does not know
 * the field keeps it as it is; one that carries it badly is read with the badly-shaped parts left
 * out, never guessed at.
 */

const MAX_JOURNEYS = 12

/** The overview words a model carries, the well-shaped parts only. Undefined when there are none. */
export function overviewOf(model: Pick<Model, 'overview'>): OverviewMeta | undefined {
  return cleanOverview(model.overview)
}

/** Reads whatever a file carries under `overview`, keeping what makes sense and leaving out the rest. */
export function cleanOverview(raw: unknown): OverviewMeta | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined
  const said = raw as Record<string, unknown>

  const purpose = typeof said.purpose === 'string' ? said.purpose.trim() : ''
  const journeys: OverviewJourneyRef[] = []
  if (Array.isArray(said.journeys)) {
    for (const one of said.journeys) {
      if (journeys.length >= MAX_JOURNEYS) break
      if (typeof one !== 'object' || one === null) continue
      const ref = one as Record<string, unknown>
      const diagram = typeof ref.diagram === 'string' ? ref.diagram.trim() : ''
      const flow = typeof ref.flow === 'string' ? ref.flow.trim() : ''
      if (diagram === '' || flow === '') continue
      if (journeys.some((known) => known.diagram === diagram && known.flow === flow)) continue
      journeys.push({ diagram, flow })
    }
  }

  if (purpose === '' && journeys.length === 0) return undefined
  const meta: OverviewMeta = {}
  if (purpose !== '') meta.purpose = purpose
  if (journeys.length > 0) meta.journeys = journeys
  return meta
}

/**
 * Writes the overview words on a model, or takes them off when there is nothing left to say. The
 * words are cleaned first, so what is kept is what this version knows how to read.
 */
export function setOverviewMeta(model: Model, next: OverviewMeta | undefined): Model {
  const cleaned = cleanOverview(next)
  const was = cleanOverview(model.overview)
  if (sameOverview(was, cleaned)) return model
  const written = { ...model }
  if (cleaned) written.overview = cleaned
  else delete written.overview
  return written
}

/** Whether two readings of the overview words say the same thing. */
function sameOverview(first: OverviewMeta | undefined, second: OverviewMeta | undefined): boolean {
  if (first?.purpose !== second?.purpose) return false
  const one = JSON.stringify(first?.journeys ?? [])
  const other = JSON.stringify(second?.journeys ?? [])
  return one === other
}
