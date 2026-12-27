import { LinkRefused, pairLocalLink } from '../io/localLink/client.ts'
import type { LinkFetch, LocalLinkClient } from '../io/localLink/client.ts'
import { linkFileProvider } from '../io/files/linkedFile.ts'
import { registerProvider } from '../io/files/providers.ts'
import { endAgentLink, rememberShared, startAgentLink, useAgentLink } from './agentLink.ts'
import { useDiagrams } from './diagrams.ts'
import { useDiagram } from './store.ts'
import { useUi } from './ui.ts'

/*
 * The editor on a page the local link served (cli/src/link). This module is loaded only on such
 * a page, from App's startup: it exchanges the one-time code for the session secret, opens the
 * one file the command was started with, and from then on shares the diagram that file opened
 * as, while it is the one on screen. Nothing here changes a drawing, and nothing is written to
 * the file by a save that did not come from the person.
 */

/** How long the drawing must be quiet before what is open is shared, so a drag is not a request a frame. */
export const SHARE_QUIET_MS = 300

/** The page as the pairing needs it: where it is, and the way to change its address without a history entry. */
export type LinkPage = { origin: string; path: string; replaceState: (url: string) => void }

/** The page as the browser has it. */
export function linkPage(): LinkPage {
  return { origin: location.origin, path: location.pathname + location.search, replaceState: (url) => history.replaceState(history.state, '', url) }
}

/**
 * Starts the editor's side of the link on a page the link served: exchanges the code (or asks
 * without one, so the command hears that the page came with none), opens the one file the
 * command was started with, and shares what is open from then on. Returns whether a diagram
 * opened. The drawing is never changed by anything but the person.
 */
export async function openLinkedFile(code: string | null, page: LinkPage = linkPage(), fetch?: LinkFetch): Promise<boolean> {
  let client: LocalLinkClient
  try {
    client = await pairLocalLink(code, page, fetch)
  } catch {
    // A reload, a second tab, or a browser that came up after the code's minute: only the command can give a new code, and its next run serves a new address.
    useUi.getState().toast('error', 'This page has no working code for the editor link.', {
      detail: 'Unsaved work is only on this page. Download a copy first, then ask your coding agent to open the diagram again. If you started the link yourself, stop the command and start it again.',
      action: { label: 'Download a copy', run: () => useDiagrams.getState().saveAs() },
      stays: true,
    })
    return false
  }
  registerProvider(linkFileProvider(client))
  // A blank file opens as a new diagram linked to it; one the editor cannot read opens nothing and says so.
  const opened = await useDiagrams.getState().openRemote('link')
  if (opened) {
    const { id: linkedId, file } = useDiagrams.getState()
    startAgentLink(client, linkedId, file?.name ?? '')
    shareWhileOpen(client, linkedId)
  }
  return opened
}

/**
 * Once the person allows it, shares the diagram the linked file opened as, with its name and its selection, once the
 * drawing has been quiet, until the link has ended. While another diagram is on screen the agent's
 * side is told nothing is open: no other diagram reaches the agent.
 */
function shareWhileOpen(client: LocalLinkClient, linkedId: string): void {
  let timer: ReturnType<typeof setTimeout> | undefined
  // What the link was last told, as text. It stands as sent only once the request went out, so a text that was refused is sent again.
  let sent = ''
  const stops: (() => void)[] = []
  const stop = (): void => {
    for (const off of stops) off()
    clearTimeout(timer)
    endAgentLink()
  }
  // A secret that no longer works, or a stopped link: nothing can be shared or taken back after either.
  const gone = (error: unknown): boolean => error instanceof LinkRefused && (error.status === 401 || error.status === 410)
  const takeBack = async (): Promise<void> => {
    try {
      await client.unshareOpen()
    } catch (error) {
      if (gone(error)) stop()
    }
  }
  const share = async (): Promise<void> => {
    if (!useAgentLink.getState().isAllowed) return
    const diagrams = useDiagrams.getState()
    const state = diagrams.id === linkedId ? { name: diagrams.name, diagram: useDiagram.getState().model, selection: useUi.getState().selected } : null
    const text = JSON.stringify(state)
    if (text === sent) return
    try {
      if (state === null) await client.unshareOpen()
      else rememberShared((await client.shareOpen(state)).revision, state.diagram)
    } catch (error) {
      // What the link holds is not what is open now, so it is taken back rather than left as current, unless nothing answers or the link is gone.
      sent = ''
      if (gone(error)) return stop()
      if (state !== null && error instanceof LinkRefused && error.status !== 0) await takeBack()
      return
    }
    sent = text
  }
  const schedule = (): void => {
    clearTimeout(timer)
    timer = setTimeout(() => void share(), SHARE_QUIET_MS)
  }
  // A page the browser brings back after it was left has told the link that it closed, so it shares again.
  const cameBack = (event: PageTransitionEvent): void => {
    if (!event.persisted) return
    sent = ''
    schedule()
  }
  globalThis.addEventListener?.('pageshow', cameBack)
  stops.push(
    () => globalThis.removeEventListener?.('pageshow', cameBack),
    // Once the link has ended, another program may be given its port, so nothing more is sent there.
    useAgentLink.subscribe((state, before) => {
      if (state.status === 'ended' || state.status === 'off') stop()
      // What was drawn while the link did not answer has not been shared yet.
      else if ((state.status === 'linked' && before.status === 'silent') || (state.isAllowed && !before.isAllowed)) schedule()
    }),
    useDiagram.subscribe((state, before) => {
      if (state.model !== before.model) schedule()
    }),
    useDiagrams.subscribe((state, before) => {
      if (state.id !== before.id || state.name !== before.name) schedule()
    }),
    useUi.subscribe((state, before) => {
      if (state.selected !== before.selected) schedule()
    }),
  )
}
