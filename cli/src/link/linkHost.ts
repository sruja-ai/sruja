import { linkedFileIn } from './linkedFile.ts'
import type { BrowserLauncher } from './browserOpener.ts'
import { openInBrowser, startLinkFor } from './openLink.ts'
import type { LinkSource, StartedLink } from './openLink.ts'
import { InputError } from '../readInput.ts'
import { CODE_LIFETIME_MS, LAUNCH_WINDOW_MS, MAX_LAUNCHES } from './limits.ts'
import type { LinkSession } from './session.ts'

/*
 * Opens the editor when the agent asks for it, which it does when the person says so. One page is
 * linked at a time, and the agent never learns the page's address or its code. The page shares
 * nothing until the person allows it there.
 */

/** `opening` while the browser is on its way to the page, `open` once a page is linked. */
export type EditorState = 'opening' | 'open'

export class LinkHost {
  readonly #source: LinkSource
  readonly #launcher: BrowserLauncher | undefined
  readonly #now: () => number
  #current: StartedLink | null = null
  #launches: number[] = []

  constructor(source: LinkSource, options: { launcher?: BrowserLauncher; now?: () => number } = {}) {
    this.#source = source
    this.#launcher = options.launcher
    this.#now = options.now ?? Date.now
  }

  /** The session of the link opened last, which may have been stopped since, or undefined before the first. */
  get session(): LinkSession | undefined {
    return this.#current?.session
  }

  /**
   * Opens the editor on one file under the grants, unless its page is already open or on its way.
   * Throws InputError for a file that cannot be opened, while another file's page is open, and
   * after too many launches.
   */
  async open(requested: string): Promise<EditorState> {
    const { real, name } = await linkedFileIn(requested, this.#source.roots)
    const state = this.#stateFor(real, name)
    if (state !== null) return state
    const now = this.#now()
    this.#launches = this.#launches.filter((at) => now - at < LAUNCH_WINDOW_MS)
    if (this.#launches.length >= MAX_LAUNCHES) throw new InputError('the editor was opened several times just now. Ask the person before you try again in a few minutes.')

    const next = await startLinkFor(requested, this.#source, () => undefined)
    // A page that was only silent may have answered again meanwhile, and then it stays.
    try {
      const resumed = this.#stateFor(real, name)
      if (resumed !== null) {
        await next.server.close()
        return resumed
      }
    } catch (error) {
      await next.server.close()
      throw error
    }
    await this.#current?.server.close()
    this.#current = next
    this.#launches.push(now)
    if (!(await openInBrowser(next, this.#launcher))) {
      await next.server.close()
      throw new InputError('the browser could not be opened.')
    }
    // A page that never came leaves nothing listening.
    const expiry = setTimeout(() => {
      if (!next.session.paired) next.session.stop()
    }, CODE_LIFETIME_MS)
    expiry.unref()
    return 'opening'
  }

  /** Returns where the page of this file stands, or null when a page may be opened. Throws InputError while another file's page is open. */
  #stateFor(real: string, name: string): EditorState | null {
    const current = this.#current
    const state = current === null ? null : stateOf(current.session)
    if (current === null || state === null) return null
    if (current.file.real === real) return state
    throw new InputError(`${current.file.name} is open in the editor. Ask the person to finish there and press Stop before you open ${name}.`)
  }

  /** Ends the link, if there is one. */
  async close(): Promise<void> {
    await this.#current?.server.close()
  }
}

/** Returns where the page of a session stands, or null when a new one may be opened. */
function stateOf(session: LinkSession): EditorState | null {
  if (session.stopped) return null
  if (!session.paired) return session.codeTimeLeft > 0 ? 'opening' : null
  return session.pageGone ? null : 'open'
}
