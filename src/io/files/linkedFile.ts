import { LinkRefused } from '../localLink/client.ts'
import type { LocalLinkClient } from '../localLink/client.ts'
import type { FileProvider, Opened, Problem, Written } from './types.ts'

/*
 * The one diagram file the local link serves, as a place a diagram file is kept. The page is
 * started with it (src/state/localLinkMode.ts): opening it is not a choice in the Library, and a
 * save goes back to it with the revision it was read with. The link refuses a save over a file
 * that changed on disk, so both versions stay; this place never offers to write over it.
 */

/** What the link's refusal means to the page, in the words it already has for a file that could not be opened or saved. */
function problemOf(error: unknown): Problem {
  if (!(error instanceof LinkRefused)) return 'unknown'
  if (error.status === 0) return 'offline'
  if (error.status === 409) return 'conflict'
  if (error.status === 401 || error.status === 410) return 'gone'
  if (error.status === 400 || error.status === 413) return 'denied'
  return 'unknown'
}

/** The local link's file for a paired page. `client` carries the session secret. */
export function linkFileProvider(client: LocalLinkClient): FileProvider {
  return {
    id: 'link',
    label: 'this computer',
    available: () => true,
    inLibrary: false,
    forceAllowed: false,

    async open(): Promise<Opened> {
      try {
        const file = await client.readFile()
        return { ok: true, ref: { provider: 'link', id: file.path, name: file.name, version: file.revision }, text: file.text }
      } catch (error) {
        return { ok: false, problem: problemOf(error) }
      }
    },

    async save(ref, text): Promise<Written> {
      // The link compares the file with the revision it was read with; a ref that never read it has none to compare.
      if (ref.version === null) return { ok: false, problem: 'gone' }
      try {
        const { revision } = await client.saveFile(text, ref.version)
        return { ok: true, ref: { ...ref, version: revision } }
      } catch (error) {
        return { ok: false, problem: problemOf(error) }
      }
    },

    saveAs: async () => ({ ok: false, problem: 'unknown' }),
  }
}
