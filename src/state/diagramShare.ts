import { linkedDiagrams, rebasedBundle, systemsCovering } from '../io/diagrams.ts'
import { firebaseAuth, ownerOf, sealsWithSignIn } from '../io/firebaseAuth.ts'
import { downloadDiagrams, importDiagram } from '../io/importExport.ts'
import { endShare, linkTo, newShareId, newShareWord, sendShare } from '../io/share.ts'
import { encryptShare } from '../io/shareCrypto.ts'
import { SHARE_MAX_BYTES } from '../io/shareProtocol.ts'
import { forgetShare, shareDigest, noteShare, shareOf } from '../io/shareRecords.ts'
import type { ShareRecord } from '../io/shareRecords.ts'
import { UNTITLED_DIAGRAM } from '../io/storage.ts'
import { whileSharing } from './diagramLink.ts'
import { bindOriginTo, setOrigin } from './teamLinks.ts'
import { useUi } from './ui.ts'
import { withInputWatched } from './watchForInput.ts'
import { publishBundleOf } from './diagrams.ts'
import { useDiagram } from './store.ts'
import { externalUrlsOf } from '../model/externalLinks.ts'
import { hasLinkedSystems } from '../model/linkedSystems.ts'
import { responsibilitiesOf } from '../model/responsibilities.ts'
import { withFileLinks } from '../model/fileLinks.ts'
import { sharedModel } from '../model/sharedModel.ts'
import type { SharedWith } from '../model/sharedModel.ts'
import type { Model } from '../model/types.ts'
import type { DiagramsContext, DiagramsState } from './diagrams.ts'

/*
 * Sharing the open diagram and opening what a link holds: the anonymous encrypted share, the team link
 * and its versions. The bundle a link carries is assembled here, from the store's shared machinery
 * (diagrams.ts).
 */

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

/** Counts decisions on the live drawing and everything the link will carry, without flushing edits. */
export function sharedDecisionCount(id: string, model: Model): number {
  const count = (entry: Model) => (Array.isArray(entry.decisions) ? entry.decisions.length : 0)
  if (!id) return count(model)
  try {
    return publishBundleOf(id, model).reduce((total, entry) => total + count(entry.model), 0)
  } catch {
    // The share itself reports a bundle it cannot gather. Keep the live drawing's warning visible.
    return count(model)
  }
}

/** Counts comments on the live drawing and everything the link will carry, without flushing edits. */
export function sharedCommentCount(id: string, model: Model): number {
  if (!id) return model.comments?.length ?? 0
  try {
    return publishBundleOf(id, model).reduce((count, entry) => count + (entry.model.comments?.length ?? 0), 0)
  } catch {
    // The share itself reports a bundle it cannot gather. Keep the live drawing's warning visible.
    return model.comments?.length ?? 0
  }
}

const hasEvidence = (model: Model): boolean => model.policyRecords !== undefined || [...model.nodes, ...model.edges].some((one) => one.evidence !== undefined)

/** The bundle a share or download carries, as text. Evidence goes only when it is asked for. */
function sharedText(ctx: DiagramsContext, includeEvidence: boolean, readers: SharedWith): string {
  const bundle = sharedBundle(ctx)
  return JSON.stringify({
    version: 2,
    systems: bundle.systems,
    diagrams: bundle.diagrams.map(({ id, name, systemId, parent, model }) => ({
      id,
      name,
      systemId,
      parent,
      model: sharedModel(model, includeEvidence, readers),
    })),
  })
}

export function shareActions(ctx: DiagramsContext): Pick<DiagramsState, 'toShare' | 'downloadShared' | 'shareHasEvidence' | 'omittedExternalUrls' | 'shareHasLinkedSystems' | 'shareNamesOwners' | 'shareNamesResponsible' | 'shareNamesInPolicyRecords' | 'share' | 'stopSharing' | 'toTeamJson' | 'openShared' | 'openTeamVersion'> {
  return {
    toShare: (includeEvidence = false) => {
      const text = sharedText(ctx, includeEvidence, 'anyone')
      return { of: shareDigest(text), size: new TextEncoder().encode(text).byteLength }
    },

    downloadShared: (includeEvidence = false, fileLinks) => {
      const bundle = sharedBundle(ctx)
      downloadDiagrams(
        bundle.diagrams.map((one) => ({ ...one, model: fileLinks ? withFileLinks(one.id, one.model, fileLinks) : sharedModel(one.model, includeEvidence) })),
        fileLinks ? ctx.current().name + ' - selected links' : ctx.current().name,
        bundle.systems,
      )
    },

    shareHasEvidence: () => someSharedModel(ctx, hasEvidence),

    omittedExternalUrls: () => {
      try {
        const diagrams = publishBundleOf(ctx.current().id, useDiagram.getState().model)
        return [...new Set(diagrams.flatMap(({ model }) => externalUrlsOf(model)))]
      } catch {
        return []
      }
    },

    shareHasLinkedSystems: () => someSharedModel(ctx, hasLinkedSystems),

    shareNamesOwners: () => someSharedModel(ctx, (model) => [model, ...model.nodes].some((one) => Boolean(one.about?.owner || one.concerns?.some(item => item.owner)))),

    shareNamesResponsible: () => someSharedModel(ctx, (model) => responsibilitiesOf(model.responsibilities).length > 0),

    // A record that does not read may name someone too, so what is in the list is not looked at.
    shareNamesInPolicyRecords: () => someSharedModel(ctx, ({ policyRecords }) => policyRecords !== undefined && !(Array.isArray(policyRecords) && policyRecords.length === 0)),

    share: async (proof, page, includeEvidence = false) => {
      const { id } = ctx.current()
      return whileSharing(id, async () => {
        let text: string
        try {
          text = sharedText(ctx, includeEvidence, 'anyone')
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
        // The sign-in is read here, at the send, so the put carries whoever is signed in now — and only when the
        // service takes that sign-in, so a GitHub sign-in without its confirm shares as a guest.
        const token = sealsWithSignIn(firebaseAuth().current()) ? await firebaseAuth().idToken() : null
        const sent = await sendShare({ id: name, bytes: sealed.bytes, word }, proof, token)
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

    toTeamJson: (includeEvidence = false) => sharedText(ctx, includeEvidence, 'workspace'),

    openShared: (link, clear) => withInputWatched(async (isHeard) => {
      const before = link.key === null ? ownerOf(firebaseAuth().current()) : null
      const reader = await import('./openSharedLink.ts').catch(() => null)
      if (before && before !== ownerOf(firebaseAuth().current())) return
      if (reader) return reader.openSharedLink(ctx, link, clear, isHeard)
      useUi.getState().toast('error', 'Could not load the shared diagram. Try opening the link again.')
    }),

    openTeamVersion: async (share, n, text, isWanted, keepsSheet = isWanted !== undefined, linkMadeAt) => {
      // What one account may open is not saved or shown once another is signed in, nor once the sheet that asked has closed.
      const owner = ownerOf(firebaseAuth().current())
      const isStale = () => owner !== ownerOf(firebaseAuth().current()) || isWanted?.() === false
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
      // A version opened is a copy too: it remembers how far it had come, so its own bar stays quiet until a newer publish.
      const recordOrigin = (id: string) => {
        setOrigin(id, { share, version: n }, ctx.storage())
        if (linkMadeAt) bindOriginTo(id, linkMadeAt, ctx.storage())
      }
      const opened = await ctx.importMany({ ...result, name: named }, named, ' from a shared link', isStale, keepsSheet, recordOrigin)
      if (opened === null) return false
      ctx.tellOpened(named, opened, result)
      return true
    },

  }
}
