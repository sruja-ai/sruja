export type FeedbackTarget = { kind: 'block' | 'connection'; id: string }

/** A single published diagram has no file id. Its block, connection and question anchors use null. */
export type FeedbackAnchor =
  | { kind: 'link' }
  | { kind: 'diagram'; diagram: string }
  | (FeedbackTarget & { diagram: string | null })
  | { kind: 'question'; diagram: string | null; question: string; about?: FeedbackTarget }

export type FeedbackRequest =
  | { action: 'start'; version: number; anchor: FeedbackAnchor; text: string }
  | { action: 'reply'; id: string; text: string }
  | { action: 'resolve' | 'reopen'; id: string }

export type FeedbackActor = { by: string; at: string }
export type FeedbackMessage = FeedbackActor & { text: string }

/** The first message opens the thread. The latest change of state keeps its actor even after reopening. */
export type FeedbackThread = {
  id: string
  version: number
  anchor: FeedbackAnchor
  words: string
  messages: FeedbackMessage[]
  resolved: boolean
  changed?: FeedbackActor
  canResolve: boolean
  current: boolean
  inHistory: boolean
}

export type LinkFeedback = { threads: FeedbackThread[] }
export type FeedbackReceipt = { id: string }
