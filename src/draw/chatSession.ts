import { CHAT_KEY_PREFIX, ownerOfChatKey, registerDrawingWriter } from '../io/drawingResume.ts'
import { tabStorage } from '../io/storage.ts'
import type { HostedDraft } from '../io/hostedDraft.ts'
import { proposalOf } from '../io/portalAssistant.ts'

export type Turn = { message: string; draft: HostedDraft }
export type ConversationState = { message: string; turns: Turn[]; undone: Turn[] }

export function chatKey(id: string, owner: string | null) {
  return CHAT_KEY_PREFIX + JSON.stringify([id, owner])
}

function validTurn(turn: Turn) {
  if (typeof turn?.message !== 'string' || turn.message.length > 2000 || !turn.draft) return false
  const draft = proposalOf(JSON.stringify(turn.draft))
  return draft && draft.blocks.length <= 16
}

export function restoreChat(key: string): ConversationState {
  try {
    const raw = tabStorage()?.getItem(key)
    if (raw && raw.length <= 260000) {
      const { message, turns, undone } = JSON.parse(raw)
      if (typeof message === 'string' && message.length <= 2000 &&
          Array.isArray(turns) && Array.isArray(undone) && turns.length + undone.length <= 6 &&
          turns.every(validTurn) && undone.every(validTurn)) return { message, turns, undone }
    }
  } catch { /* Corrupt or unavailable storage must not prevent opening chat. */ }
  return { message: '', turns: [], undone: [] }
}

export function saveChat(key: string, state?: ConversationState) {
  const storage = tabStorage()
  if (!storage) return false
  try {
    if (!state || (!state.turns.length && !state.undone.length && !state.message)) storage.removeItem(key)
    else storage.setItem(key, JSON.stringify(state))
    return true
  } catch {
    // Never silently restore an older revision when the latest write did not fit.
    try { storage.removeItem(key) } catch { /* Storage is disabled. */ }
    return false
  }
}

// A writer belongs to one mounted conversation. Switching flushes its last
// edit, while ending invalidates it before any cleanup or timer can run.
export function chatWriter(key: string) {
  const owner = ownerOfChatKey(key)
  let pending: ConversationState | undefined
  let ended = false
  let release = () => {}
  const register = () => {
    if (ended || typeof owner !== 'string') return
    release()
    release = registerDrawingWriter(owner, end)
  }
  const end = () => {
    ended = true
    pending = undefined
    release()
    release = () => {}
    return saveChat(key)
  }
  register()
  return {
    key,
    track() {
      register()
      return () => {
        release()
        release = () => {}
      }
    },
    isEnded: () => ended,
    stage(state: ConversationState) {
      if (!ended) pending = state
    },
    flush() {
      if (ended || !pending) return
      // A cached page can resume after pagehide. Keep a refused write available for another attempt.
      if (!saveChat(key, pending)) return false
      pending = undefined
      return true
    },
    end,
  }
}
