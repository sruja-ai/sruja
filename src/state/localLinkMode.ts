import { LinkRefused, pairLocalLink } from '../io/localLink/client.ts'
import type { LinkFetch, LocalLinkClient } from '../io/localLink/client.ts'
import { linkFileProvider } from '../io/files/linkedFile.ts'
import { registerProvider } from '../io/files/providers.ts'
import { agentLinkClient, endAgentLink, rememberShared, startAgentLink, SUGGESTION_POLL_MS, useAgentLink } from './agentLink.ts'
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
  // Keep writes in order. An old DELETE must finish before a return to the linked drawing sends a new PUT.
  let writing = Promise.resolve()
  let generation = 0
  const schedule = (delay = SHARE_QUIET_MS, withdrawOnly = false): void => {
    clearTimeout(timer)
    const ticket = ++generation
    timer = setTimeout(() => {
      writing = writing.then(async () => {
        if (ticket === generation && agentLinkClient() === client) await share(ticket, withdrawOnly)
      })
    }, delay)
  }
  const takeBack = async (ticket: number): Promise<void> => {
    sent = ''
    try {
      await client.unshareOpen()
      sent = 'null'
      if (agentLinkClient() === client) useAgentLink.setState({ withdrawalPending: false })
    } catch (error) {
      if (agentLinkClient() !== client) return
      if (gone(error)) return stop()
      useAgentLink.setState({ withdrawalPending: true })
      // Reads can still succeed, so this cannot rely on the link going silent and recovering.
      if (ticket === generation) schedule(SUGGESTION_POLL_MS, true)
    }
  }
  const share = async (ticket: number, withdrawOnly: boolean): Promise<void> => {
    if (!useAgentLink.getState().isAllowed) return
    const diagrams = useDiagrams.getState()
    if (withdrawOnly || diagrams.id !== linkedId) {
      if (sent !== 'null') await takeBack(ticket)
      return
    }
    const state = { name: diagrams.name, diagram: useDiagram.getState().model, selection: useUi.getState().selected }
    const text = JSON.stringify(state)
    if (text === sent) return
    try {
      const { revision } = await client.shareOpen(state)
      if (agentLinkClient() !== client) return
      rememberShared(revision, state.diagram, state.name)
      sent = text
      if (useAgentLink.getState().withdrawalPending) useAgentLink.setState({ withdrawalPending: false })
    } catch (error) {
      sent = ''
      if (agentLinkClient() !== client) return
      if (gone(error)) return stop()
      if (error instanceof LinkRefused && error.status !== 0) await takeBack(ticket)
      else if (ticket === generation && useAgentLink.getState().withdrawalPending) schedule(SUGGESTION_POLL_MS)
    }
  }
  stops.push(
    // Once the link has ended, another program may be given its port, so nothing more is sent there.
    useAgentLink.subscribe((state, before) => {
      if (state.status === 'ended' || state.status === 'off') stop()
      // What was drawn while the link did not answer has not been shared yet.
      else if ((state.status === 'linked' && before.status === 'silent') || (state.isAllowed && !before.isAllowed)) schedule()
    }),
    useDiagram.subscribe((state, before) => {
      if (state.model !== before.model && useDiagrams.getState().id === linkedId) schedule()
    }),
    useDiagrams.subscribe((state, before) => {
      if (state.id !== linkedId && before.id === linkedId) schedule(0)
      else if (state.id === linkedId && (state.id !== before.id || state.name !== before.name)) schedule()
    }),
    useUi.subscribe((state, before) => {
      if (state.selected !== before.selected && useDiagrams.getState().id === linkedId) schedule()
    }),
  )
}
