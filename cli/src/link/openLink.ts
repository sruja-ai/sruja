import type { Registry } from '../../../src/packs/registry.ts'
import type { GrantedRoot } from '../mcp/paths.ts'
import { InputError } from '../readInput.ts'
import { writeBrowserOpener } from './browserOpener.ts'
import type { BrowserLauncher, BrowserOpener } from './browserOpener.ts'
import type { EditorFiles } from './editorFiles.ts'
import { linkedFileIn, whyNotOpenable } from './linkedFile.ts'
import type { LinkedFile } from './linkedFile.ts'
import { serveLink } from './serveLink.ts'
import type { LinkServer } from './serveLink.ts'
import { createLinkSession } from './session.ts'
import type { LinkSession } from './session.ts'
import type { AskClient } from './askClient.ts'

/** What starting a link needs: the grants, the packs and the packaged editor, and, for an Ask, the client the page may send to. */
export type LinkSource = { roots: readonly GrantedRoot[]; registry: Registry; editor: () => Promise<EditorFiles>; ask?: () => AskClient }
export type StartedLink = { file: LinkedFile; session: LinkSession; server: LinkServer }

/** Returns the file under the grants. Throws InputError when it is outside them, or the editor could not open it. */
async function openableFile(requested: string, { roots, registry }: LinkSource): Promise<LinkedFile> {
  const file = await linkedFileIn(requested, roots)
  const problem = await whyNotOpenable(file, roots, registry)
  if (problem !== null) throw new InputError(`${file.name}: cannot be opened by the editor (${problem}). Nothing was started.`)
  return file
}

/** Serves the editor for one file on 127.0.0.1. Throws InputError, before anything is served, when the file cannot be opened. */
export async function startLinkFor(requested: string, source: LinkSource, onUnpaired: () => void): Promise<StartedLink> {
  const file = await openableFile(requested, source)
  const session = createLinkSession({ file: file.given })
  const editor = await source.editor()
  // The client is made here, where a link starts, and goes with it: a command started with --ask but never linked makes none.
  const ask = source.ask?.()
  try {
    const server = await serveLink({ session, file, roots: source.roots, editor, registry: source.registry, onUnpaired, ...(ask === undefined ? {} : { ask }) })
    return { file, session, server }
  } catch (error) {
    ask?.close()
    throw error
  }
}

/**
 * Opens the browser on the page of a started link. The browser is given a temporary page, never the
 * address: another account on this machine could read the address out of the opener's arguments.
 * The page goes once the code was used, and with the link however it ends. Returns false when the
 * temporary page could not be written.
 */
export async function openInBrowser({ session, server }: StartedLink, launcher?: BrowserLauncher): Promise<boolean> {
  const opener: BrowserOpener | null = await writeBrowserOpener(server.url, session.codeTimeLeft).catch(() => null)
  if (opener === null) return false
  const remove = (): void => {
    process.off('exit', remove)
    opener.remove()
  }
  session.onPair(remove)
  session.onStop(remove)
  process.once('exit', remove)
  opener.launch(launcher)
  return true
}
