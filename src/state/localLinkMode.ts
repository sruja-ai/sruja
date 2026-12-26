import { LinkRefused, pairLocalLink } from '../io/localLink/client.ts'
import type { LinkFetch, LocalLinkClient } from '../io/localLink/client.ts'
import { linkFileProvider } from '../io/files/linkedFile.ts'
import { registerProvider } from '../io/files/providers.ts'
import { useDiagrams } from './diagrams.ts'
import { useDiagram } from './store.ts'
import { useUi } from './ui.ts'

/*
 * The editor on a page the local link served (cli/src/link). This module is loaded only on such
 * a page, from App's startup: it exchanges the one-time code for the session secret, opens the
 * one file the command was started with, and from then on shares what is open as the person
 * draws. Nothing here changes a drawing, and nothing is written to the file by a save that did
 * not come from the person.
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
    // A reload, a second tab, or a browser that came up after the code's minute: only the command can give a new code.
    useUi.getState().toast('error', 'This page has no working code for the editor link.', {
      detail: 'Stop the command that served this page and start it again: it opens the editor with a new code.',
      stays: true,
    })
    return false
  }
  registerProvider(linkFileProvider(client))
  // A blank file opens as a new diagram linked to it; one the editor cannot read opens nothing and says so.
  const opened = await useDiagrams.getState().openRemote('link')
  if (opened) shareWhileOpen(client)
  return opened
}

/** Shares the open diagram, its name and its selection once the drawing has been quiet, until the link is gone. */
function shareWhileOpen(client: LocalLinkClient): void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let last = ''
  const stops: (() => void)[] = []
  const stop = (): void => {
    for (const off of stops) off()
    clearTimeout(timer)
  }
  const share = async (): Promise<void> => {
    const state = { name: useDiagrams.getState().name, diagram: useDiagram.getState().model, selection: useUi.getState().selected }
    const text = JSON.stringify(state)
    if (text === last) return
    last = text
    try {
      await client.shareOpen(state)
    } catch (error) {
      // The link refused the page or is gone: there is nothing to share to any more. The drawing is untouched.
      if (error instanceof LinkRefused && (error.status === 401 || error.status === 410)) stop()
    }
  }
  const schedule = (): void => {
    clearTimeout(timer)
    timer = setTimeout(() => void share(), SHARE_QUIET_MS)
  }
  stops.push(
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
  // What is open is shared once the page is quiet, so the agent sees the diagram before any edit is made.
  schedule()
}
