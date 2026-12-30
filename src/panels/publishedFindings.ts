import { firebaseAuth, ownerOf } from '../io/firebaseAuth.ts'
import { importDiagram } from '../io/importExport.ts'
import { fetchTeamVersion, isLinkMadeAt } from '../io/share.ts'
import type { Reply } from '../io/shareRequest.ts'
import type { Model } from '../model/types.ts'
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

type Read = Reply<PublishedFindings | null>

/** What was read of each version in this page, by account, link, binding, version and copy. A version does not change, so it is read once. */
const read = new Map<string, Promise<Read>>()

/** Forgets what was read, so that the next ask reads again. A test starts clean with it; a page has no reason to. */
export function forgetPublishedFindings(): void {
  read.clear()
}

/**
 * Reads one version of a team link and returns what its rules ask of the diagram the copy `openId` came from. Nothing is
 * taken from the copy: a block changed, added or removed here changes nothing the version asks. Where `bound` is the
 * `linkMadeAt` of the link instance the copy is known to be of, the value is null where the service says the version now
 * belongs to a link made at another time: the share's name was given to a new link, and no link is made from a copy of the
 * old one to it. With `bound` null the reading is taken as the service gives it, and says in its value which link instance
 * that is, so the caller that trusts its own naming of the link can bind the copy to it. The value is null too where the
 * version holds no such diagram. Refused where the service gives no answer, the version is not kept or not this account's,
 * the answer names no `linkMadeAt` or another version, or the diagram cannot be read here.
 *
 * A version is read once for an account in a page: what was read stands while the page lives, so coming back to the page
 * asks the service for nothing more. What could not be read is not kept, so the next ask tries again. The account is part
 * of what the reading is kept under: what one account may read is not handed to another signed in on this browser.
 */
export async function publishedFindings(share: string, version: number, openId: string, token: string, bound: string | null): Promise<Read> {
  const key = JSON.stringify([ownerOf(firebaseAuth().current()), share, version, openId])
  let reading = read.get(key)
  if (reading === undefined) {
    reading = readVersion(share, version, openId, token)
    read.set(key, reading)
    void reading.then((reply) => {
      if (!reply.ok) read.delete(key)
    })
  }
  const reply = await reading
  // The copy is of the link made at `bound`. Where the service says this version is of a link made at another time, the
  // share's name names a new link now, and its version is not what this copy came from, whatever it asks.
  if (!reply.ok || reply.value === null || bound === null || reply.value.linkMadeAt === bound) return reply
  return { ok: true, value: null }
}

async function readVersion(share: string, version: number, openId: string, token: string): Promise<Read> {
  const reply = await fetchTeamVersion(share, version, token)
  if (!reply.ok) return reply
  const linkMadeAt = reply.value.linkMadeAt
  if (linkMadeAt === undefined || !isLinkMadeAt(linkMadeAt)) return { ok: false, reason: 'bad-answer' }
  try {
    const readDiagram = await importDiagram(JSON.stringify(reply.value.diagram), undefined, { keepExtraBlockTypes: true })
    if (!readDiagram.ok) return { ok: false, reason: 'bad-answer' }
    const diagrams: { id: string; name: string; model: Model }[] = [{ id: readDiagram.id, name: readDiagram.name, model: readDiagram.model }, ...readDiagram.others]
    // The owner's own diagram has the published id. A copy has its own, and remembers the published one.
    const here = diagrams.find((one) => one.id === openId) ?? diagrams.find((one) => one.id === fileIdOf(openId)) ?? (readDiagram.id === '' ? diagrams[0] : undefined)
    if (here === undefined) return { ok: true, value: null }
    const findings = runRules(here.model, await otherPacksOf(here.model), { includeDismissed: true })
    return { ok: true, value: { linkMadeAt, diagram: here.id || null, asks: new Set(findings.map(findingKey)) } }
  } catch {
    return { ok: false, reason: 'bad-answer' }
  }
}
