import { linkedDiagrams, rebasedBundle, systemsCovering } from '../io/diagrams.ts'
import { firebaseAuth, ownerOf } from '../io/firebaseAuth.ts'
import type { SignedIn } from '../io/firebaseAuth.ts'
import { GITHUB_EMAIL_NOTE, askGithubSignIn, isGithubSignInOn } from '../io/githubSignIn.ts'
import { signInErrorMessage } from '../io/signInError.ts'
import { downloadDiagrams, importDiagram } from '../io/importExport.ts'
import type { ImportResult } from '../io/importExport.ts'
import { endShare, fetchShare, fetchTeamShare, fetchTeamVersion, isLinkMadeAt, linkTo, newShareId, newShareWord, sendShare, shareRefusalReason } from '../io/share.ts'
import { decryptShare, encryptShare } from '../io/shareCrypto.ts'
import { SHARE_MAX_BYTES } from '../io/shareProtocol.ts'
import { forgetShare, shareDigest, noteShare, shareOf } from '../io/shareRecords.ts'
import type { SharedLink } from '../io/share.ts'
import type { ShareRecord } from '../io/shareRecords.ts'
import { UNTITLED_DIAGRAM } from '../io/storage.ts'
import { whileSharing } from './diagramLink.ts'
import { bindOriginTo, setOrigin } from './teamLinks.ts'
import { useUi } from './ui.ts'
import { tellNotOpened, withInputWatched } from './watchForInput.ts'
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

/** The ids diagrams have in the file that was read, which are not the ones they get here. */
const diagramIdsIn = (result: Extract<ImportResult, { ok: true }>): string[] =>
  [result.id, ...result.others.map((one) => one.id)].filter((id) => id !== undefined)

const SIGN_IN_TO_OPEN_MSG = 'Sign in to open this team link.'
const WORKSPACE_NEEDS_GOOGLE_MSG = 'This team link is for a Google Workspace, which a GitHub account cannot open. Sign in with Google instead.'

type SignInAsk = {
  openLink: (isHeard: () => boolean) => Promise<void>
  /** Set once the link is known to be a Workspace link, which a GitHub account cannot open. */
  googleOnly?: true
}

/**
 * Shows a toast that offers the sign-ins, then runs `openLink` once someone is signed in. Pressing a button dismisses the
 * toast, so a sign-in that did not finish shows it again. Otherwise the link could only be tried again by a reload.
 */
function askToSignIn(ask: SignInAsk, trouble?: string): void {
  const signInWith = (signIn: () => Promise<SignedIn | null>) => () =>
    void withInputWatched(async (isHeard) => {
      let who: SignedIn | null
      try {
        who = await signIn()
      } catch (error) {
        askToSignIn(ask, signInErrorMessage(error))
        return
      }
      if (who) await ask.openLink(isHeard)
      else askToSignIn(ask)
    })
  const { toast } = useUi.getState()
  const message = trouble ?? (ask.googleOnly ? WORKSPACE_NEEDS_GOOGLE_MSG : SIGN_IN_TO_OPEN_MSG)
  const withGoogle = signInWith(() => firebaseAuth().signInWithGoogle())
  if (!ask.googleOnly && isGithubSignInOn()) {
    toast('error', `${message} ${GITHUB_EMAIL_NOTE}`, {
      stays: true,
      action: { label: 'Sign in with Google', run: withGoogle },
      otherAction: { label: 'Sign in with GitHub', run: signInWith(() => firebaseAuth().signInWithGithub()) },
    })
    return
  }
  toast('error', message, { stays: true, action: { label: ask.googleOnly ? 'Sign in with Google' : 'Sign in', run: withGoogle } })
  if (ask.googleOnly) return
  // The service may still have to say whether it accepts GitHub. The toast does not wait for that.
  void askGithubSignIn().then((isOn) => {
    const shown = useUi.getState().toasts.find((one) => one.action?.run === withGoogle)
    if (!isOn || !shown) return
    useUi.getState().dismissToast(shown.id)
    askToSignIn(ask, trouble)
  })
}

/**
 * Opens what a shared link holds. The open diagram stays usable while the link loads, and text still in a field would be
 * lost when another diagram replaces it, so once `isHeard` returns true the link is not opened, and a toast says so.
 */
async function openSharedLink(ctx: DiagramsContext, link: SharedLink | { id: string; key: null; version?: number; linkMadeAt?: string }, clear: (diagramIds: readonly string[]) => void, isHeard: () => boolean): Promise<void> {
  // Each is said here, where the person is waiting for a diagram: nothing else can say why none came.
  if (link.key === null) {
    // A build without identity has no sign-in to give the link: say so, with no action that cannot work.
    // The explanation stays like the sign-in ask does: an open that clears the toasts must not take it.
    if (!firebaseAuth().available) {
      useUi.getState().toast('error', 'Team links need a sign-in, and this build has no sign-in to give.', { stays: true })
      return
    }
    const auth = firebaseAuth()
    const before = ownerOf(auth.current())
    const token = await auth.idToken()
    // The first token request can restore a saved session.
    const owner = ownerOf(auth.current())
    const current = () => owner === ownerOf(auth.current())
    if (before && before !== owner) return
    const openLink = (isHeard: () => boolean) => openSharedLink(ctx, link, clear, isHeard)
    if (!token) {
      // The link stays in the address: sign in, then the same open is tried again.
      askToSignIn({ openLink })
      return
    }
    const requestedVersion = link.version
    const requestedMadeAt = link.linkMadeAt
    if (requestedVersion !== undefined || requestedMadeAt !== undefined) {
      if (requestedVersion === undefined || !Number.isSafeInteger(requestedVersion) || requestedVersion < 1 || !requestedMadeAt || !isLinkMadeAt(requestedMadeAt)) {
        useUi.getState().toast('error', 'This version link is incomplete or invalid, so nothing was opened.')
        return
      }
    }
    const fetched = requestedVersion === undefined
      ? await fetchTeamShare(link.id, token).then((reply) => (reply.ok ? { ok: true as const, value: { diagram: reply.value.diagram, version: reply.value.version ?? 1 } } : reply))
      : await fetchTeamVersion(link.id, requestedVersion, token).then((reply) => (reply.ok ? { ok: true as const, value: { diagram: reply.value.diagram, version: requestedVersion, linkMadeAt: reply.value.linkMadeAt } } : reply))
    if (!current()) return
    if (!fetched.ok && fetched.reason === 'team' && auth.current()?.provider === 'github') {
      askToSignIn({ openLink, googleOnly: true })
      return
    }
    if (!fetched.ok) {
      const reason = fetched.reason === 'word'
        ? 'Your sign-in is too old for this team link. Sign in again to open it.'
        : requestedVersion !== undefined && fetched.reason === 'none'
          ? 'This version could not be opened. The link may have expired or been stopped, or this version is no longer kept.'
          : shareRefusalReason(fetched.reason, 'open')
      useUi.getState().toast('error', reason)
      return
    }
    if (requestedMadeAt !== undefined) {
      const actualMadeAt = 'linkMadeAt' in fetched.value ? fetched.value.linkMadeAt : undefined
      if (actualMadeAt === undefined) {
        useUi.getState().toast('error', 'This version could not be confirmed against the original link, so nothing was opened.')
        return
      }
      if (actualMadeAt !== requestedMadeAt) {
        useUi.getState().toast('error', 'This link now points to a different shared diagram, so nothing was opened.')
        return
      }
    }
    const result = await importDiagram(JSON.stringify(fetched.value.diagram), undefined, { keepExtraBlockTypes: true })
    if (!current()) return
    if (!result.ok) {
      useUi.getState().toast('error', 'What was shared is not a diagram this app can open. Nothing was changed.', { detail: result.errors.slice(0, 4).join('\n') })
      return
    }
    const openedVersion = fetched.value.version
    const baseTitle = result.name || UNTITLED_DIAGRAM
    const title = link.version === undefined ? baseTitle : `${baseTitle} (version ${link.version})`
    const prepared = link.version === undefined ? result : { ...result, name: title }
    // A copy from a team link remembers where it came from, and how far it had come, so a later publish can be told
    // apart from what this browser has. Recorded before the copy is on screen, where the newer version bar reads it. A
    // copy of one exact version is bound to the link instance the service confirmed for it; the latest is bound by the
    // first reading of the link, as a diagram this page published is.
    const recordOrigin = (id: string) => {
      setOrigin(id, { share: link.id, version: openedVersion }, ctx.storage())
      if (requestedMadeAt !== undefined) bindOriginTo(id, requestedMadeAt, ctx.storage())
    }
    const opened = await ctx.importMany(prepared, title, ' from a shared link', () => !current() || isHeard(), false, recordOrigin)
    if (opened === null) {
      if (current() && isHeard()) tellNotOpened('The link')
      return
    }
    ctx.tellOpened(title, opened, prepared)
    clear(diagramIdsIn(prepared))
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

    toTeamJson: (includeEvidence = false) => sharedText(ctx, includeEvidence, 'workspace'),

    openShared: (link, clear) => withInputWatched((isHeard) => openSharedLink(ctx, link, clear, isHeard)),

    openTeamVersion: async (share, n, text, isWanted, keepsSheet = isWanted !== undefined) => {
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
      const recordOrigin = (id: string) => setOrigin(id, { share, version: n }, ctx.storage())
      const opened = await ctx.importMany({ ...result, name: named }, named, ' from a shared link', isStale, keepsSheet, recordOrigin)
      if (opened === null) return false
      ctx.tellOpened(named, opened, result)
      return true
    },

  }
}
