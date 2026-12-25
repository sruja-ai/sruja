import { linkedDiagrams, rebasedBundle, systemsCovering } from '../io/diagrams.ts'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { downloadDiagrams, importDiagram } from '../io/importExport.ts'
import type { ImportResult } from '../io/importExport.ts'
import { endShare, fetchShare, fetchTeamShare, linkTo, newShareId, newShareWord, sendShare, shareRefusalReason } from '../io/share.ts'
import { decryptShare, encryptShare } from '../io/shareCrypto.ts'
import { SHARE_MAX_BYTES } from '../io/shareProtocol.ts'
import { forgetShare, shareDigest, noteShare, shareOf } from '../io/shareRecords.ts'
import type { SharedLink } from '../io/share.ts'
import type { ShareRecord } from '../io/shareRecords.ts'
import { UNTITLED_DIAGRAM } from '../io/storage.ts'
import { whileSharing } from './diagramLink.ts'
import { setOrigin } from './teamLinks.ts'
import { useUi } from './ui.ts'
import { tellNotOpened, withInputWatched } from './watchForInput.ts'
import { publishBundleOf } from './diagrams.ts'
import { useDiagram } from './store.ts'
import { hasExternalLinks, withoutExternalLinks } from '../model/externalLinks.ts'
import { needsConfirmation, withNormalizedEvidenceKeys } from '../model/evidence.ts'
import { responsibilitiesOf } from '../model/responsibilities.ts'
import { withReadableResourceMatches } from '../model/resourceMatches.ts'
import type { EvidenceRecord, Model, ModelEdge, ModelNode } from '../model/types.ts'
import type { DiagramsContext, DiagramsState } from './diagrams.ts'

/*
 * Sharing the open diagram and opening what a link holds: the anonymous encrypted share, the team link
 * and its versions. The bundle a link carries is assembled here, from the store's shared machinery
 * (diagrams.ts).
 */

/**
 * Evidence as a shared copy carries it by default: a value that is still a guess keeps only its
 * origin, so whoever opens the copy is still asked to confirm it, while the tool, the person, the
 * time and the confidence stay in the diagram they were recorded in. Anything else is left out.
 */
function sharedEvidence(evidence: EvidenceRecord | undefined): EvidenceRecord | undefined {
  if (evidence === undefined) return undefined
  const kept: EvidenceRecord = {}
  for (const [key, entry] of Object.entries(evidence)) {
    if (needsConfirmation(entry)) kept[key] = { origin: entry.origin }
  }
  return Object.keys(kept).length === 0 ? undefined : kept
}

/**
 * The model of a shared copy. Links to outside records never go, since an address can name a private
 * system. Unless evidence is asked for, it is stripped, and the saved question keys that named it are
 * brought to their stable form. The records of policy checks name people and private pages, so they are evidence too.
 */
function sharedModel(full: Model, includeEvidence: boolean): Model {
  // A diagram that was never opened here goes as it was kept, so its saved matches are checked on the way out.
  const model = withReadableResourceMatches(withoutExternalLinks(full))
  if (includeEvidence) return model
  const { policyRecords: _dropped, ...rest } = withNormalizedEvidenceKeys(model)
  return {
    ...rest,
    nodes: model.nodes.map(sharedNode),
    edges: model.edges.map(sharedEdge),
  }
}

function sharedNode(node: ModelNode): ModelNode {
  const evidence = sharedEvidence(node.evidence)
  const { evidence: _dropped, ...rest } = node
  return evidence === undefined ? rest : { ...rest, evidence }
}

function sharedEdge(edge: ModelEdge): ModelEdge {
  const evidence = sharedEvidence(edge.evidence)
  const { evidence: _dropped, ...rest } = edge
  return evidence === undefined ? rest : { ...rest, evidence }
}

/** The diagrams a share or download carries: the open one plus every diagram its blocks open. */
function sharedBundle(ctx: DiagramsContext) {
  const saved = ctx.settled()
  const linked = linkedDiagrams(saved, ctx.current().id)
  const followed = ctx.followedDiagrams(linked)
  return rebasedBundle(followed, systemsCovering(followed, Object.values(saved.systems)), saved.diagrams)
}

/** Whether any model of the bundle answers yes. A bundle that cannot be gathered answers no:
    the share itself reports why it cannot go, so the sheet still opens. */
function someSharedModel(ctx: DiagramsContext, holds: (model: Model) => boolean): boolean {
  try {
    // Previewing the share while React draws must not flush the diagram or notify other views.
    return publishBundleOf(ctx.current().id, useDiagram.getState().model).some(({ model }) => holds(model))
  } catch {
    return false
  }
}

const hasEvidence = (model: Model): boolean => model.policyRecords !== undefined || [...model.nodes, ...model.edges].some((one) => one.evidence !== undefined)

/** The bundle a share or download carries, as text. Evidence goes only when it is asked for. */
function sharedText(ctx: DiagramsContext, includeEvidence = false): string {
  const bundle = sharedBundle(ctx)
  return JSON.stringify({
    version: 2,
    systems: bundle.systems,
    diagrams: bundle.diagrams.map(({ id, name, systemId, parent, model }) => ({
      id,
      name,
      systemId,
      parent,
      model: sharedModel(model, includeEvidence),
    })),
  })
}

/** The ids diagrams have in the file that was read, which are not the ones they get here. */
const diagramIdsIn = (result: Extract<ImportResult, { ok: true }>): string[] =>
  [result.id, ...result.others.map((one) => one.id)].filter((id) => id !== undefined)

/**
 * Opens what a shared link holds. The open diagram stays usable while the link loads, and text still in a field would be
 * lost when another diagram replaces it, so once `isHeard` returns true the link is not opened, and a toast says so.
 */
async function openSharedLink(ctx: DiagramsContext, link: SharedLink | { id: string; key: null }, clear: (diagramIds: readonly string[]) => void, isHeard: () => boolean): Promise<void> {
  // Each is said here, where the person is waiting for a diagram: nothing else can say why none came.
  if (link.key === null) {
    // A build without identity has no sign-in to give the link: say so, with no action that cannot work.
    // The explanation stays like the sign-in ask does: an open that clears the toasts must not take it.
    if (!firebaseAuth().available) {
      useUi.getState().toast('error', 'Team links need a sign-in, and this build has no sign-in to give.', { stays: true })
      return
    }
    const auth = firebaseAuth()
    const before = auth.current()?.uid
    const token = await auth.idToken()
    // The first token request can restore a saved session.
    const uid = auth.current()?.uid
    const current = () => uid === auth.current()?.uid
    if (before && before !== uid) return
    if (!token) {
      // The link stays in the address: sign in, then the same open is tried again.
      useUi.getState().toast('error', 'Sign in to open this team link.', {
        stays: true,
        action: {
          label: 'Sign in',
          run: () => {
            void withInputWatched(async (isHeard) => {
              if (await firebaseAuth().signInWithGoogle()) await openSharedLink(ctx, link, clear, isHeard)
            })
          },
        },
      })
      return
    }
    const fetched = await fetchTeamShare(link.id, token)
    if (!current()) return
    if (!fetched.ok) {
      useUi.getState().toast(
        'error',
        fetched.reason === 'word'
          ? 'Your sign-in is too old for this team link. Sign in again to open it.'
          : shareRefusalReason(fetched.reason, 'open'),
      )
      return
    }
    const result = await importDiagram(JSON.stringify(fetched.value.diagram), undefined, { keepExtraBlockTypes: true })
    if (!current()) return
    if (!result.ok) {
      useUi.getState().toast('error', 'What was shared is not a diagram this app can open. Nothing was changed.', { detail: result.errors.slice(0, 4).join('\n') })
      return
    }
    const title = result.name || UNTITLED_DIAGRAM
    const opened = await ctx.importMany(result, title, ' from a shared link', () => !current() || isHeard())
    if (opened === null) {
      if (current() && isHeard()) tellNotOpened('The link')
      return
    }
    ctx.tellOpened(title, opened, result)
    // A copy from a team link remembers where it came from, and how far it had come, so a later publish can be told
    // apart from what this browser has.
    setOrigin(ctx.current().id, { share: link.id, version: fetched.value.version ?? 1 }, ctx.storage())
    clear(diagramIdsIn(result))
    return
  }
  const fetched = await fetchShare(link.id)
  if (!fetched.ok) {
    useUi.getState().toast('error', shareRefusalReason(fetched.reason, 'open'))
    return
  }
  const opened = await decryptShare(fetched.value, link.key)
  if (!opened.ok) {
    useUi.getState().toast('error', 'The link is not whole: its key does not open what was shared. Ask for the link again.')
    return
  }
  const result = await importDiagram(new TextDecoder().decode(opened.plain), undefined, { keepExtraBlockTypes: true })
  if (!result.ok) {
    useUi.getState().toast('error', 'What was shared is not a diagram this app can open. Nothing was changed.', { detail: result.errors.slice(0, 4).join('\n') })
    return
  }
  // What was shared names its diagram. What does not is opened as "Untitled diagram", as an empty app is.
  const title = result.name || UNTITLED_DIAGRAM
  const summary = await ctx.importMany(result, title, ' from a shared link', isHeard)
  if (summary === null) {
    if (isHeard()) tellNotOpened('The link')
    return
  }
  ctx.tellOpened(title, summary, result)
  clear(diagramIdsIn(result))
}

export function shareActions(ctx: DiagramsContext): Pick<DiagramsState, 'toShare' | 'downloadShared' | 'shareHasEvidence' | 'shareHasExternalLinks' | 'shareNamesOwners' | 'shareNamesResponsible' | 'shareNamesInPolicyRecords' | 'share' | 'stopSharing' | 'toTeamJson' | 'openShared' | 'openTeamVersion'> {
  return {
    toShare: (includeEvidence = false) => {
      const text = sharedText(ctx, includeEvidence)
      return { of: shareDigest(text), size: new TextEncoder().encode(text).byteLength }
    },

    downloadShared: (includeEvidence = false) => {
      const bundle = sharedBundle(ctx)
      downloadDiagrams(
        bundle.diagrams.map((one) => ({ ...one, model: sharedModel(one.model, includeEvidence) })),
        ctx.current().name,
        bundle.systems,
      )
    },

    shareHasEvidence: () => someSharedModel(ctx, hasEvidence),

    shareHasExternalLinks: () => someSharedModel(ctx, hasExternalLinks),

    shareNamesOwners: () => someSharedModel(ctx, (model) => [model, ...model.nodes].some((one) => Boolean(one.about?.owner))),

    shareNamesResponsible: () => someSharedModel(ctx, (model) => responsibilitiesOf(model.responsibilities).length > 0),

    // A record that does not read may name someone too, so what is in the list is not looked at.
    shareNamesInPolicyRecords: () => someSharedModel(ctx, ({ policyRecords }) => policyRecords !== undefined && !(Array.isArray(policyRecords) && policyRecords.length === 0)),

    share: async (proof, page, includeEvidence = false) => {
      const { id } = ctx.current()
      return whileSharing(id, async () => {
        let text: string
        try {
          text = sharedText(ctx, includeEvidence)
        } catch (error) {
          // The same refusal the service would give, said here with the reason, so nothing is sent.
          useUi.getState().toast('error', 'These diagrams could not be gathered for sharing, so nothing was sent.', { detail: error instanceof Error ? error.message : undefined })
          return { ok: false, reason: 'shape' }
        }
        const plain = new TextEncoder().encode(text)
        // Said here, with the reason, rather than by the service after sending half a megabyte for nothing.
        if (plain.byteLength > SHARE_MAX_BYTES) return { ok: false, reason: 'size' }
        // A diagram that was shared before keeps its share, and so its link.
        const had = shareOf(id, ctx.storage())
        const name = had?.id ?? newShareId()
        const word = had?.word ?? newShareWord()
        const sealed = await encryptShare(plain, had?.key)
        const sent = await sendShare({ id: name, bytes: sealed.bytes, word }, proof)
        if (!sent.ok) return sent

        const record: ShareRecord = { id: name, key: sealed.key, word, expiresAt: sent.value.expiresAt, of: shareDigest(text) }
        return { ok: true, link: linkTo(page, record), expiresAt: record.expiresAt, remembered: noteShare(id, record, ctx.storage()) }
      })
    },

    stopSharing: async () => {
      const { id } = ctx.current()
      const had = shareOf(id, ctx.storage())
      if (!had) return { ok: true }
      const ended = await endShare(had.id, had.word)
      if (!ended.ok) return ended
      forgetShare(id, ctx.storage())
      return { ok: true }
    },

    toTeamJson: (includeEvidence = false) => sharedText(ctx, includeEvidence),

    openShared: (link, clear) => withInputWatched((isHeard) => openSharedLink(ctx, link, clear, isHeard)),

    openTeamVersion: async (share, n, text, isWanted, keepsSheet = isWanted !== undefined) => {
      // What one account may open is not saved or shown once another is signed in, nor once the sheet that asked has closed.
      const uid = firebaseAuth().current()?.uid
      const isStale = () => uid !== firebaseAuth().current()?.uid || isWanted?.() === false
      const result = await importDiagram(text, undefined, { keepExtraBlockTypes: true })
      if (isStale()) return false
      if (!result.ok) {
        useUi.getState().toast('error', 'That version is not a diagram this app can open. Nothing was changed.', { detail: result.errors.slice(0, 4).join('\n') })
        return false
      }
      // The copy takes the version's name beside what it holds, so it is not mistaken for the diagram it was opened from.
      // A version that carries no name of its own (a link of one diagram has none) is named after the copy it stands beside.
      // Where that copy is itself a version, its number comes off first, and the count of a second copy:
      // "Orders (version 1)" and "Orders (version 1) (2)" both give "Orders (version 2)".
      const title = result.name || ctx.current().name.replace(/( \(version \d+\)( \(\d+\))?)+$/, '') || UNTITLED_DIAGRAM
      const named = `${title} (version ${n})`
      const opened = await ctx.importMany({ ...result, name: named }, named, ' from a shared link', isStale, keepsSheet)
      if (opened === null) return false
      ctx.tellOpened(named, opened, result)
      // A version opened is a copy too: it remembers how far it had come, so its own bar stays quiet until a newer publish.
      setOrigin(ctx.current().id, { share, version: n }, ctx.storage())
      return true
    },

  }
}
