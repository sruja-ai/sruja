import { create } from 'zustand'
import type { Notice, NoticesRead } from '../io/linkNotices.ts'

type ReadThread = NoticesRead['threads'][number]

type NoticesState = {
  /** The discussions that wait for the signed-in account, the newest first. */
  notices: readonly Notice[]
  /** How many messages of each thread were marked as read, so a list asked for before that does not bring them back. */
  read: ReadonlyMap<string, number>
  show: (notices: readonly Notice[]) => void
  markRead: (threads: readonly ReadThread[]) => void
  /** Forgets everything, for a sign-out or another account. */
  clear: () => void
}

const unread = (notices: readonly Notice[], read: ReadonlyMap<string, number>) => notices.filter((one) => one.messages > (read.get(one.thread) ?? 0))

export const useNotices = create<NoticesState>((set) => ({
  notices: [],
  read: new Map(),
  show: (notices) => set((state) => ({ notices: unread(notices, state.read) })),
  markRead: (threads) =>
    set((state) => {
      const read = new Map(state.read)
      for (const { id, messages } of threads) read.set(id, Math.max(messages, read.get(id) ?? 0))
      return { read, notices: unread(state.notices, read) }
    }),
  clear: () => set({ notices: [], read: new Map() }),
}))
