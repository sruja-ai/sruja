import { linkedDiagrams, rebasedBundle, systemsCovering } from '../io/diagrams.ts'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { importDiagram } from '../io/importExport.ts'
import { endShare, fetchShare, fetchTeamShare, linkTo, newShareId, newShareWord, sendShare, shareRefusalReason } from '../io/share.ts'
import { decryptShare, encryptShare } from '../io/shareCrypto.ts'
import { SHARE_MAX_BYTES } from '../io/shareProtocol.ts'
import { forgetShare, shareDigest, noteShare, shareOf } from '../io/shareRecords.ts'
import type { ShareRecord } from '../io/shareRecords.ts'
import { UNTITLED_DIAGRAM } from '../io/storage.ts'
import { setOrigin } from './teamLinks.ts'
import { useUi } from './ui.ts'
import { useDiagrams } from './diagrams.ts'
import { needsConfirmation } from '../model/evidence.ts'
import { isRecord } from '../model/guards.ts'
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
 * An evidence question key as it is known now: the property and the origin, with none of the tool,
 * actor or confidence an older version wrote between them. A key of another rule is left alone, and
 * so is one whose words are already stable. The metadata is read from the key itself, so a comment
 * on a property that has since been removed is normalized too.
 */
function normalizedQuestionKey(key: string): string {
  const said = /^([^:]+:core-unconfirmed-evidence:[^:]+:)(.*? was (?:inferred|generated)).*?(, and nobody has confirmed it\..*)$/.exec(key)
  return said === null ? key : `${said[1]}${said[2]}${said[3]}`
}

/** The keys of a baseline's dismissal notes, normalized, with the rest of the snapshot read and written back untouched. */
function sharedBaseline(baseline: NonNullable<Model['reviewBaseline']>): NonNullable<Model['reviewBaseline']> {
  try {
    const read = JSON.parse(baseline.snapshot) as unknown
    if (!isRecord(read) || !isRecord(read.dismissalNotes)) return baseline
    const dismissalNotes = Object.fromEntries(Object.entries(read.dismissalNotes).map(([key, note]) => [normalizedQuestionKey(key), note]))
    return { ...baseline, snapshot: JSON.stringify({ ...read, dismissalNotes }) }
  } catch {
    // Not a snapshot this version can read: it is left exactly as it is.
    return baseline
  }
}

/** The model of a shared copy: evidence stripped, and the saved question keys that named it brought to their stable form. */
function sharedModel(model: Model): Model {
  return {
    ...model,
    ...(model.comments === undefined ? {} : { comments: model.comments.map((comment) => ({ ...comment, target: normalizedQuestionKey(comment.target) })) }),
    ...(model.dismissalNotes === undefined
      ? {}
      : { dismissalNotes: Object.fromEntries(Object.entries(model.dismissalNotes).map(([key, note]) => [normalizedQuestionKey(key), note])) }),
    ...(model.reviewBaseline === undefined ? {} : { reviewBaseline: sharedBaseline(model.reviewBaseline) }),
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

/** The bundle a share or download carries: the open diagram plus every diagram its blocks open. Evidence goes only when it is asked for. */
function sharedText(ctx: DiagramsContext, includeEvidence = false): string {
  const saved = ctx.settled()
  const linked = linkedDiagrams(saved, ctx.current().id)
  const followed = ctx.followedDiagrams(linked)
  const bundle = rebasedBundle(followed, systemsCovering(followed, Object.values(saved.systems)))
  return JSON.stringify({
    version: 2,
    systems: bundle.systems,
    diagrams: bundle.diagrams.map(({ id, name, systemId, parent, model }) => ({
      id,
      name,
      systemId,
      parent,
      model: includeEvidence ? model : sharedModel(model),
    })),
  })
}

export function shareActions(ctx: DiagramsContext): Pick<DiagramsState, 'toShare' | 'share' | 'stopSharing' | 'toTeamJson' | 'openShared' | 'openTeamVersion'> {
  return {
    toShare: (includeEvidence = false) => {
      const text = sharedText(ctx, includeEvidence)
      return { of: shareDigest(text), size: new TextEncoder().encode(text).byteLength }
    },

    share: async (proof, page, includeEvidence = false) => {
      const { id } = ctx.current()
      const text = sharedText(ctx, includeEvidence)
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

    openShared: async (link, clear) => {
      // Each is said here, where the person is waiting for a diagram: nothing else can say why none came.
      if (link.key === null) {
        const token = await firebaseAuth().idToken()
        if (!token) {
          // The link stays in the address: sign in, then the same open is tried again.
          useUi.getState().toast('error', 'Sign in to open this team link.', {
            stays: true,
            action: {
              label: 'Sign in',
              run: () => {
                void firebaseAuth().signInWithGoogle().then(async (who) => {
                  if (!who) return
                  await useDiagrams.getState().openShared(link, clear)
                })
              },
            },
          })
          return
        }
        const fetched = await fetchTeamShare(link.id, token)
        if (!fetched.ok) {
          useUi.getState().toast(
            'error',
            fetched.reason === 'word'
              ? 'Your sign-in is too old for this team link. Sign in again to open it.'
              : shareRefusalReason(fetched.reason, 'open'),
          )
          return
        }
        const result = await importDiagram(JSON.stringify(fetched.value.diagram))
        if (!result.ok) {
          useUi.getState().toast('error', 'What was shared is not a diagram this app can open. Nothing was changed.', { detail: result.errors.slice(0, 4).join('\n') })
          return
        }
        const title = result.name || UNTITLED_DIAGRAM
        const opened = await ctx.importMany(result, title, ' from a shared link')
        if (opened === null) return
        ctx.tellOpened(title, opened, result)
        // A copy from a team link remembers where it came from, and how far it had come, so a later publish can be told
        // apart from what this browser has.
        setOrigin(ctx.current().id, { share: link.id, version: fetched.value.version ?? 1 }, ctx.storage())
        clear()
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
      const result = await importDiagram(new TextDecoder().decode(opened.plain))
      if (!result.ok) {
        useUi.getState().toast('error', 'What was shared is not a diagram this app can open. Nothing was changed.', { detail: result.errors.slice(0, 4).join('\n') })
        return
      }
      // What was shared names its diagram. What does not is opened as "Untitled diagram", as an empty app is.
      const title = result.name || UNTITLED_DIAGRAM
      const summary = await ctx.importMany(result, title, ' from a shared link')
      if (summary === null) return
      ctx.tellOpened(title, summary, result)
      clear()
    },

    openTeamVersion: async (share, n, text) => {
      const result = await importDiagram(text)
      if (!result.ok) {
        useUi.getState().toast('error', 'That version is not a diagram this app can open. Nothing was changed.', { detail: result.errors.slice(0, 4).join('\n') })
        return false
      }
      // The copy takes the version's name beside what it holds, so it is not mistaken for the diagram it was opened from.
      // A version that carries no name of its own (a link of one diagram has none) is named after the copy it stands beside.
      const title = result.name || ctx.current().name || UNTITLED_DIAGRAM
      const named = `${title} (version ${n})`
      const opened = await ctx.importMany({ ...result, name: named }, named, ' from a shared link')
      if (opened === null) return false
      ctx.tellOpened(named, opened, result)
      // A version opened is a copy too: it remembers how far it had come, so its own bar stays quiet until a newer publish.
      setOrigin(ctx.current().id, { share, version: n }, ctx.storage())
      return true
    },

  }
}
