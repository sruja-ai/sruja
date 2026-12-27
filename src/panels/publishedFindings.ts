import { importDiagram } from '../io/importExport.ts'
import { fetchTeamVersion, isLinkMadeAt } from '../io/share.ts'
import type { Reply } from '../io/shareRequest.ts'
import { otherPacksOf } from '../packs/appRegistry.ts'
import { runRules } from '../rules/engine.ts'
import { findingKey } from '../rules/types.ts'
import { fileIdOf } from '../state/diagramImport.ts'

/*
 * What the published version asks of the diagram a copy came from, so that a link to one of its findings is offered
 * only where the version asks that finding, whoever has changed the copy since.
 */

/** One published version, as a link to a finding of it needs it: the service's own identity of the link, and what the version asks. */
export type PublishedFindings = {
  /** The service's `linkMadeAt` of the link the version is on. A link carries it, so a later link made under the same id is not opened in its place. */
  linkMadeAt: string
  /** The id the diagram has in the published file. Null where the version is one diagram, which has none: it is the one that opens. */
  diagram: string | null
  /** Every finding the version's rules raise about that diagram, by findingKey, whether the version put it aside or answered it or not. */
  asks: ReadonlySet<string>
}

/**
 * Reads one version of a team link and returns what its rules ask of the diagram the copy `openId` came from. Nothing is
 * taken from the copy: a block changed, added or removed here changes nothing the version asks. The value is null where the
 * version holds no such diagram. Refused where the service gives no answer, the version is not kept or not this account's,
 * the answer names no `linkMadeAt` or another version, or the diagram cannot be read here.
 */
export async function publishedFindings(share: string, version: number, openId: string, token: string): Promise<Reply<PublishedFindings | null>> {
  const reply = await fetchTeamVersion(share, version, token)
  if (!reply.ok) return reply
  const linkMadeAt = reply.value.linkMadeAt
  if (linkMadeAt === undefined || !isLinkMadeAt(linkMadeAt)) return { ok: false, reason: 'bad-answer' }
  let read: Awaited<ReturnType<typeof importDiagram>>
  try {
    read = await importDiagram(JSON.stringify(reply.value.diagram), undefined, { keepExtraBlockTypes: true })
  } catch {
    return { ok: false, reason: 'bad-answer' }
  }
  if (!read.ok) return { ok: false, reason: 'bad-answer' }
  const diagrams = [{ id: read.id, name: read.name, model: read.model }, ...read.others]
  // The owner's own diagram has the published id. A copy has its own, and remembers the published one.
  const here = diagrams.find((one) => one.id === openId) ?? diagrams.find((one) => one.id === fileIdOf(openId)) ?? (read.id === '' ? diagrams[0] : undefined)
  if (here === undefined) return { ok: true, value: null }
  const findings = runRules(here.model, await otherPacksOf(here.model), { includeDismissed: true })
  return { ok: true, value: { linkMadeAt, diagram: here.id || null, asks: new Set(findings.map(findingKey)) } }
}
