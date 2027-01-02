import type { SignInAsk } from './teamLinkSignIn.ts'
import { firebaseAuth, ownerOf } from '../io/firebaseAuth.ts'
import { importDiagram, type ImportResult } from '../io/importExport.ts'
import { fetchShare, fetchTeamShare, fetchTeamVersion, isLinkMadeAt, shareRefusalReason, type OpenedLink } from '../io/share.ts'
import { decryptShare } from '../io/shareCrypto.ts'
import { UNTITLED_DIAGRAM } from '../io/storage.ts'
import { bindOriginTo, setLinkOrigin, setOrigin } from './teamLinks.ts'
import { useUi } from './ui.ts'
import { tellNotOpened } from './watchForInput.ts'
import type { DiagramsContext } from './diagrams.ts'

/** The ids diagrams have in the file that was read, which are not the ones they get here. */
const diagramIdsIn = (result: Extract<ImportResult, { ok: true }>): string[] =>
  [result.id, ...result.others.map((one) => one.id)].filter((id) => id !== undefined)

async function askToSignIn(ask: SignInAsk): Promise<void> {
  const prompt = await import('./teamLinkSignIn.ts').catch(() => null)
  if (prompt) prompt.askToSignIn(ask)
  else useUi.getState().toast('error', 'Could not load sign-in. Try opening the link again.')
}

/**
 * Opens what a shared link holds. The open diagram stays usable while the link loads, and text still in a field would be
 * lost when another diagram replaces it, so once `isHeard` returns true the link is not opened, and a toast says so.
 */
export async function openSharedLink(ctx: DiagramsContext, link: OpenedLink, clear: (diagramIds: readonly string[]) => void, isHeard: () => boolean): Promise<void> {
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
      await askToSignIn({ openLink })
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
      ? await fetchTeamShare(link.id, token, true).then((reply) => (reply.ok ? { ok: true as const, value: { diagram: reply.value.diagram, version: reply.value.version ?? 1, linkMadeAt: reply.value.linkMadeAt } } : reply))
      : await fetchTeamVersion(link.id, requestedVersion, token).then((reply) => (reply.ok ? { ok: true as const, value: { diagram: reply.value.diagram, version: requestedVersion, linkMadeAt: reply.value.linkMadeAt } } : reply))
    if (!current()) return
    if (!fetched.ok && fetched.reason === 'team' && auth.current()?.provider === 'github') {
      await askToSignIn({ openLink, googleOnly: true })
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
    // Use the identity returned with the drawing, before another link can reuse its name.
    const recordOrigin = (id: string) => {
      setOrigin(id, { share: link.id, version: openedVersion }, ctx.storage())
      if (fetched.value.linkMadeAt) bindOriginTo(id, fetched.value.linkMadeAt, ctx.storage())
    }
    const opened = await ctx.importMany(prepared, title, ' from a shared link', () => !current() || isHeard(), false, recordOrigin)
    if (opened === null) {
      if (current() && isHeard()) tellNotOpened('The link')
      return
    }
    ctx.tellOpened(title, opened, prepared)
    clear(diagramIdsIn(prepared))
    if (link.orbit && requestedVersion !== undefined && current()) {
      const viewer = await import('../panels/ReviewOrbit.tsx').catch(() => null)
      if (current() && !isHeard() && !viewer?.showOrbit(result.model, requestedVersion, current)) {
        useUi.getState().toast('error', 'The 3D overview is unavailable. The pinned diagram is open.')
      }
    }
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
  // The copy came through a link, so where it is read, what the link leaves out is said — as a team link's copy says it.
  const summary = await ctx.importMany(result, title, ' from a shared link', isHeard, false, (id) => setLinkOrigin(id, ctx.storage()))
  if (summary === null) {
    if (isHeard()) tellNotOpened('The link')
    return
  }
  ctx.tellOpened(title, summary, result)
  clear(diagramIdsIn(result))
}
