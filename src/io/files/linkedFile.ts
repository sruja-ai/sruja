import { emptyModel } from '../../model/defaults.ts'
import { LinkRefused } from '../localLink/client.ts'
import type { LocalLinkClient } from '../localLink/client.ts'
import type { FileProvider, Opened, Problem, Written } from './types.ts'

/*
 * The one diagram file the local link serves, as a place a diagram file is kept. The page is
 * started with it (src/state/localLinkMode.ts): opening it is not a choice in the Library, and a
 * save goes back to it with the revision it was read with. The link refuses a save over a file
 * that changed on disk, so both versions stay; this place never offers to write over it. A blank
 * file opens as a new diagram, since the person chose it to draw in.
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
  // The file this run of the link serves. What the browser kept from an earlier run on the same address may hold a
  // link to another file: that one is not this link's to write.
  let opened: string | null = null
  return {
    id: 'link',
    label: 'this computer',
    available: () => true,
    inLibrary: false,
    forceAllowed: false,

    async open(): Promise<Opened> {
      try {
        const file = await client.readFile()
        // A blank file is a new one: it opens as an empty diagram linked to it, so the person's first save writes it.
        const text = file.text.trim() === '' ? `${JSON.stringify(emptyModel(), null, 2)}\n` : file.text
        opened = file.path
        return { ok: true, ref: { provider: 'link', id: file.path, name: file.name, version: file.revision }, text }
      } catch (error) {
        return { ok: false, problem: problemOf(error) }
      }
    },

    async save(ref, text): Promise<Written> {
      // The link compares the file with the revision it was read with; a ref that never read this run's file has none to compare.
      if (ref.version === null || ref.id !== opened) return { ok: false, problem: 'gone' }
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
