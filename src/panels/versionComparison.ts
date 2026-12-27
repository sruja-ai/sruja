import { firebaseAuth, ownerOf } from '../io/firebaseAuth.ts'
import { importDiagram } from '../io/importExport.ts'
import type { ImportedDiagram } from '../io/parseDrawing.ts'
import { deltaBetween, deltaCountOf } from '../io/reviewDelta.ts'
import type { ReviewDelta } from '../io/reviewDelta.ts'
import { fetchTeamVersion } from '../io/share.ts'
import type { Refusal } from '../io/shareRequest.ts'
import { otherPacksOf } from '../packs/appRegistry.ts'

/** What changed in one diagram of a link between two of its versions. `delta` is left out where the whole diagram came or went. */
export type DiagramChange = { id: string; name: string; kind: 'added' | 'removed' | 'changed'; delta?: ReviewDelta }

/** `isSame` says that the two versions are the same in every way. With no `changes` and `isSame` false, only things such as the layout, comments or flows differ. */
export type VersionChanges = { changes: DiagramChange[]; isSame: boolean }

type Kept = Pick<ImportedDiagram, 'id' | 'name' | 'model'>

/** Reads the diagrams of one version, the main one first, or null where it is not a diagram this app can open. */
async function diagramsOf(diagram: unknown): Promise<Kept[] | null> {
  const read = await importDiagram(JSON.stringify(diagram), undefined, { keepExtraBlockTypes: true })
  return read.ok ? [{ id: read.id, name: read.name, model: read.model }, ...read.others] : null
}

/** Compares two versions of a link, diagram by diagram: the main ones with each other, and the ones inside by their ids. */
export async function changesBetween(before: unknown, after: unknown): Promise<VersionChanges | null> {
  const [was, now] = await Promise.all([diagramsOf(before), diagramsOf(after)])
  if (was === null || now === null) return null
  const changes: DiagramChange[] = []
  const earlier = new Map(was.slice(1).map((one) => [one.id, one]))
  for (const [at, one] of now.entries()) {
    const other = at === 0 ? was[0] : earlier.get(one.id)
    if (other === undefined) {
      changes.push({ id: one.id, name: one.name, kind: 'added' })
      continue
    }
    const delta = deltaBetween(other.model, one.model, await otherPacksOf(one.model))
    if (deltaCountOf(delta) > 0) changes.push({ id: one.id, name: one.name, kind: 'changed', delta })
  }
  const kept = new Set(now.slice(1).map((one) => one.id))
  for (const one of earlier.values()) if (!kept.has(one.id)) changes.push({ id: one.id, name: one.name, kind: 'removed' })
  return { changes, isSame: JSON.stringify(before) === JSON.stringify(after) }
}

/** Fetches two versions of a link as the signed-in account and compares them. Returns why where one cannot be had, or `unreadable`. */
export async function fetchVersionChanges(share: string, from: number, to: number): Promise<VersionChanges | { refusal: Refusal | 'unreadable' | 'signed-out' }> {
  const owner = ownerOf(firebaseAuth().current())
  const token = await firebaseAuth().idToken().catch(() => undefined)
  if (token === undefined) return { refusal: 'no-answer' }
  if (token === null) return { refusal: 'signed-out' }
  const [before, after] = await Promise.all([fetchTeamVersion(share, from, token), fetchTeamVersion(share, to, token)])
  // What one account may read is not shown once another is signed in.
  if (owner !== ownerOf(firebaseAuth().current())) return { refusal: 'signed-out' }
  if (!before.ok) return { refusal: before.reason }
  if (!after.ok) return { refusal: after.reason }
  return (await changesBetween(before.value.diagram, after.value.diagram)) ?? { refusal: 'unreadable' }
}
