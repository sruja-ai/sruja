import { create } from 'zustand'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import type { AuthApi } from '../io/firebaseAuth.ts'
import { fetchTeamHead } from '../io/share.ts'
import type { Refusal } from '../io/share.ts'
import { withToken } from '../io/withToken.ts'
import { searchWorkspaceDirectory } from '../io/workspaceDirectory.ts'
import type { DirectorySystem } from '../io/workspaceDirectory.ts'
import { linkedSystemEntries } from '../model/linkedSystems.ts'
import { ownerOf } from './directorySearch.ts'
import { useDiagram } from './store.ts'

/*
 * The names and teams of the systems that blocks of the open diagram stand for. A diagram saves only the id of a link,
 * so these come from the Workspace directory, which lists only what this person may open. They are kept in memory for
 * one sign-in and never written anywhere.
 */

export type LinkedSystemName = Pick<DirectorySystem, 'title' | 'team' | 'version'>

/** Whether a system the directory does not have opens for this person: yes, or why not. */
export type LinkedSystemAccess = 'opens' | Refusal

export type LinkedSystemNamesState = {
  /** The sign-in everything here belongs to, or null when nobody is signed in. */
  owner: string | null
  names: Readonly<Record<string, LinkedSystemName>>
  /** The links the directory does not have, and once asked, whether each opens. */
  unlisted: Readonly<Record<string, LinkedSystemAccess | null>>
  /** Why the directory could not be read, or null. */
  refusal: Refusal | null
  /** The link being opened, or null. */
  opening: string | null
  /** Looks up the links of the open diagram that are not known yet. Does nothing after a refusal, until `tryAgain`. */
  lookUp: () => Promise<void>
  /** Asks whether a link the directory does not have opens for this person. */
  checkAccess: (link: string) => Promise<void>
  tryAgain: () => Promise<void>
  /** Keeps the name of a system the person has just picked from the directory. */
  remember: (system: DirectorySystem) => void
  /** Forgets what is known of a link that did not open, and looks it up again. */
  forget: (link: string) => Promise<void>
  setOpening: (link: string | null) => void
}

const NOTHING = { names: {}, unlisted: {}, refusal: null }

/** The most pages one lookup reads. The service gives one person 20 directory requests a minute, and searches need some. */
const PAGE_LIMIT = 10

/** The lookup in progress, so that many blocks asking at once make one request. */
let running: Promise<void> | null = null
/** Goes up when the sign-in changes, so that an answer for the last account is dropped. */
let generation = 0
/** The sign-in service these names follow. A test gives another one. */
let followed: AuthApi | null = null

export const useLinkedSystemNames = create<LinkedSystemNamesState>((set, get) => {
  const followSignIn = () => {
    const auth = firebaseAuth()
    const keepForSignIn = () => {
      const owner = ownerOf(auth.current())
      if (followed !== auth || owner === get().owner) return
      generation++
      running = null
      set({ owner, ...NOTHING })
      void get().lookUp()
    }
    if (followed !== auth) {
      followed = auth
      auth.whenChanged(keepForSignIn)
    }
    keepForSignIn()
  }

  const missing = (): string[] => {
    const { names, unlisted } = get()
    return linkedSystemEntries(useDiagram.getState().model).flatMap(({ link }) => (link in names || link in unlisted ? [] : [link]))
  }

  const readDirectory = async (): Promise<void> => {
    const at = generation
    const isStale = () => at !== generation
    const answer = await withToken<undefined>(async (token) => {
      let cursor: string | null = null
      for (let page = 0; page < PAGE_LIMIT; page++) {
        const read = await searchWorkspaceDirectory({ words: '', team: '' }, cursor, token)
        if (!read.ok) return read
        if (isStale()) break
        const { names } = get()
        set({ names: { ...names, ...Object.fromEntries(read.value.systems.map(({ id, title, team, version }) => [id, { title, team, version }])) } })
        cursor = read.value.cursor ?? null
        if (cursor === null || missing().length === 0) break
      }
      return { ok: true, value: undefined }
    })
    if (isStale()) return
    if (answer === null) set({ refusal: 'word' })
    else if (!answer.ok) set({ refusal: answer.reason })
    else set(({ unlisted }) => ({ unlisted: { ...unlisted, ...Object.fromEntries(missing().map((link) => [link, null])) } }))
  }

  return {
    owner: null,
    ...NOTHING,
    opening: null,
    lookUp: async () => {
      followSignIn()
      if (running) return running
      if (get().owner === null || get().refusal !== null || missing().length === 0) return
      const mine = readDirectory().finally(() => {
        if (running === mine) running = null
      })
      running = mine
      return mine
    },
    checkAccess: async (link) => {
      const at = generation
      const answer = await withToken((token) => fetchTeamHead(link, token))
      if (at !== generation || !(link in get().unlisted)) return
      set(({ unlisted }) => ({ unlisted: { ...unlisted, [link]: answer === null ? 'word' : answer.ok ? 'opens' : answer.reason } }))
    },
    tryAgain: async () => {
      if (running) return running
      generation++
      set(NOTHING)
      await get().lookUp()
    },
    remember: ({ id, title, team, version }) =>
      set(({ names, unlisted: { [id]: _found, ...unlisted } }) => ({ names: { ...names, [id]: { title, team, version } }, unlisted })),
    forget: async (link) => {
      set(({ names: { [link]: _name, ...names }, unlisted: { [link]: _access, ...unlisted } }) => ({ names, unlisted }))
      await get().lookUp()
    },
    setOpening: (opening) => set({ opening }),
  }
})
