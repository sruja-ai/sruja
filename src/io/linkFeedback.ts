export type FeedbackTask = { owner: string; due: string; text: string }
export type FeedbackTarget = { kind: 'block' | 'connection'; id: string }

export type ScenarioTarget = { flow: string; step?: string }

/** A single published diagram has no file id. Its block, connection and question anchors use null. */
export type FeedbackAnchor =
  | { kind: 'link'; scenario?: ScenarioTarget }
  | { kind: 'diagram'; diagram: string; scenario?: ScenarioTarget }
  | (FeedbackTarget & { diagram: string | null })
  | { kind: 'question'; diagram: string | null; question: string; about?: FeedbackTarget }

/** `linkMadeAt` is copied from the list, so a question written for one link cannot reach a later link with the same id. */
export type FeedbackRequest =
  | { action: 'start'; linkMadeAt: string; version: number; anchor: FeedbackAnchor; text: string }
  | { action: 'follow-up'; id: string; revision: number; task: FeedbackTask | null }
  | { action: 'verify'; id: string; version: number; eventCount: number; note: string }
  | { action: 'reply'; id: string; text: string }
  | { action: 'resolve' | 'reopen'; id: string }

export type FeedbackActor = { by: string; at: string }
export type FeedbackEvent = FeedbackActor & (
  | { action: 'follow-up'; revision: number; task: FeedbackTask | null }
  | { action: 'resolve' | 'reopen'; verification?: { version: number; note: string } }
)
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
  events?: FeedbackEvent[]
  omittedEvents?: number
  followUp?: FeedbackActor & { revision: number; task: FeedbackTask | null }
  canResolve: boolean
  latestVersion?: number
  current: boolean
  inHistory: boolean
}

export type LinkFeedback = { canComment?: boolean; linkMadeAt: string; threads: FeedbackThread[] }
export type FeedbackReceipt = { id: string }
