import { spawn } from 'node:child_process'
import { rmSync } from 'node:fs'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/*
 * How the command opens the browser on the editor without the pairing code standing in any
 * process's arguments, where another account on the machine could read it. A page that sends the
 * browser on to the editor's address is written to a file only this user may read, inside a new
 * folder of its own, and the browser is given that file. The page goes once the code was used,
 * when the code expires, and with the link however it ends.
 */

/** Starts the browser on a file's address. The command's own is the platform's opener; a test hands in one that only records. */
export type BrowserLauncher = (file: URL) => void

/** The page written for the browser, and what becomes of it. */
export type BrowserOpener = {
  /** The folder made for the page alone, which only this user may enter. */
  readonly folder: string
  /** The page's own address: the one thing the browser is given. */
  readonly file: URL
  /** Gives the page to the browser. */
  launch(launcher?: BrowserLauncher): void
  /** Removes the page and its folder now. Says nothing when that cannot be done: a page left behind holds a code that works once and soon expires. */
  remove(): void
}

const PAGE = 'open.html'

/** The page the browser is given: it goes on to the editor's address at once, with no script of its own. */
function pageGoingTo(url: string): string {
  return [
    '<!doctype html>',
    '<html lang="en"><head><meta charset="utf-8"><title>Sruja editor</title>',
    `<meta http-equiv="refresh" content="0; url=${url}">`,
    '</head><body>Opening the Sruja editor…</body></html>',
    '',
  ].join('\n')
}

const launchBrowser: BrowserLauncher = (file) => {
  const address = file.href
  const [command, args] = process.platform === 'darwin' ? ['open', [address]] : process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', address]] : ['xdg-open', [address]]
  const child = spawn(command, args, { stdio: 'ignore', detached: true })
  child.on('error', () => undefined)
  child.unref()
}

/**
 * Writes the page that sends the browser to `url`, and returns it with its launcher and its
 * removal. By itself the page goes once `codeStandsForMs` has passed, the life of the code in
 * `url`. Throws when the page cannot be written, leaving no folder behind.
 */
export async function writeBrowserOpener(url: string, codeStandsForMs: number): Promise<BrowserOpener> {
  const folder = await mkdtemp(join(tmpdir(), 'sruja-editor-'))
  const file = join(folder, PAGE)
  try {
    await writeFile(file, pageGoingTo(url), { mode: 0o600, flag: 'wx' })
  } catch (error) {
    rmSync(folder, { recursive: true, force: true })
    throw error
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  const remove = (): void => {
    clearTimeout(timer)
    try {
      rmSync(folder, { recursive: true, force: true })
    } catch {
      // Left behind, as a file still open elsewhere would be.
    }
  }
  timer = setTimeout(remove, codeStandsForMs)
  // The page also goes with the link, however that ends, so this does not hold the command up.
  timer.unref()
  return { folder, file: pathToFileURL(file), launch: (launcher = launchBrowser) => launcher(pathToFileURL(file)), remove }
}
