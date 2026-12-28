import { SHARE_MAX_BYTES } from './shareProtocol.ts'

/*
 * What the app and the share service agree on for a live session: the owner's diagram as it is being changed, shown to
 * readers of a team link until the owner ends it. Nothing of it is kept as a version, a decision or a discussion.
 *
 * The socket is opened at `wss://<service>/s/<id>/live`, from a page in the service's allowed origins. A browser cannot
 * put a header on a socket, so the sign-in is the first message, never the address: no token is in a URL, a header or
 * a log. Everything on the socket is one JSON object per text frame.
 */

/** How long a socket may stay open before its first message, which is the sign-in. */
export const LIVE_AUTH_SECONDS = 10
/** Every bound of a session, so the app can say what is refused before the service refuses it. Sizes are bytes of UTF-8. */
export const LIVE_LIMITS = {
  /** The most one message may hold. A snapshot is a diagram, which a share holds within `SHARE_MAX_BYTES`. */
  wireBytes: SHARE_MAX_BYTES + 4096,
  /** The most one frame of changes may hold, as JSON. */
  changesBytes: 32 * 1024,
  /** The most changes in one frame. */
  changes: 100,
  /** How deep the service looks into a snapshot for what a shared copy leaves out. */
  depth: 12,
  /** Frames kept a second, after a burst. A frame past both is refused `fast` and may be sent again. */
  framesPerSecond: 15,
  burst: 30,
  /** The most frames in one session, and its longest life. Cloud Run ends any request after an hour. */
  frames: 30_000,
  minutes: 55,
  /** How many frames of changes, and how many bytes of them, are kept for a reader that joins late or an instance that skipped some. */
  ring: 16,
  ringBytes: 64 * 1024,
  /** The writer's instance renews the session's lease this often, and a lease this old ends the session. */
  heartbeatSeconds: 30,
  leaseSeconds: 90,
  /** How long a socket has to answer `renew` with a fresh sign-in. */
  renewSeconds: 60,
  /** Readers on one link, on one service instance. */
  readers: 100,
  /** Writing this much to one socket that is not reading ends it, so one slow reader cannot hold a session. */
  bufferBytes: 1024 * 1024,
  /** The most text frames one message may be cut into. */
  fragments: 64,
  /** An id of a block or a connection, a name, and the words beside them. */
  idChars: 128,
  wordsChars: 2000,
} as const

/** What a shared copy leaves out unless evidence is asked for, and the fields an evidence entry keeps (`model/sharedModel.ts`): where a value came from, the source that named it, and whether a retry count or design question is still unsettled. */
export const LIVE_PRIVATE_FIELDS: readonly string[] = ['policyRecords', 'externalLinks']
export const LIVE_EVIDENCE_FIELDS: readonly string[] = ['origin', 'tool', 'certainty']
/** The states a certainty may have, as the inspector records them. Anything else under that name is refused. */
export const LIVE_CERTAINTY: readonly string[] = ['unknown', 'assumed', 'verified']

/**
 * Why a socket closed. Each is followed by an `ended` message where there is a session to end, except `taken`.
 * `refused` is a message that broke the bounds or the protocol; `taken` is a second tab asking to write;
 * `unavailable` is the service failing to answer a sign-in just then, which the socket may try again.
 */
export const LIVE_CLOSE = { ended: 4000, unauthorized: 4001, forbidden: 4003, unknown: 4004, refused: 4008, taken: 4009, unavailable: 4010 } as const

/**
 * Why a session ended. `lease`: its writer's instance stopped renewing it. `limit`: its frames or minutes ran out.
 * `fault`: the service lost its watch of the link or the session, and will not go on delivering what it can no longer
 * vouch for. `shutdown`: the service instance is stopping.
 */
export type LiveEnd = 'owner' | 'access' | 'link' | 'expired' | 'limit' | 'lease' | 'fault' | 'shutdown'

/** Every reason a session can end, to read one back from what is stored. */
export const LIVE_ENDS: readonly LiveEnd[] = ['owner', 'access', 'link', 'expired', 'limit', 'lease', 'fault', 'shutdown']

/**
 * Why the service did not keep a frame. `stale`: its `n` was written already. `gap`: its `n` skips one or more. `base`: a
 * frame of changes before any snapshot. `retry`: nothing is wrong with the frame, but the service could not keep it just
 * now; send it again with the same number, which stayed free.
 */
export type LiveRefusal = 'stale' | 'gap' | 'base' | 'fast' | 'size' | 'shape' | 'private' | 'retry'

/** The owner begins the live session of the link the socket was opened for. `linkMadeAt` names the exact link, as every change to a link does. */
export type LiveStart = { type: 'start'; token: string; linkMadeAt: string }

/** A reader opts in to the live session of the link. With `session`, only that one: another one by now closes the socket. */
export type LiveJoin = { type: 'join'; showName?: boolean; token: string; linkMadeAt: string; session?: string }

/** A block as a live session carries it: what the reader needs to draw it and ask about it. Where a value came from and links to records elsewhere never come (see `LIVE_PRIVATE_FIELDS`). */
export type LiveNode = { id: string; type: string; name: string; props?: Record<string, unknown>; parent?: string; layer?: string; notes?: string; locked?: boolean }

/** A connection as a live session carries it. */
export type LiveEdge = { id: string; from: string; to: string; props?: Record<string, unknown>; label?: string }

/** Where a block sits. */
export type LiveLayout = { x: number; y: number; w: number; h: number }

/** What an `edit` changes on one block: its id, and at least one of the rest. */
export type LiveNodePatch = { id: string; name?: string; type?: string; props?: Record<string, unknown>; parent?: string; layer?: string; notes?: string; locked?: boolean }

/** What an `edit` changes on one connection: its id, and at least one of the rest. */
export type LiveEdgePatch = { id: string; props?: Record<string, unknown>; label?: string }

/**
 * One change to the diagram, in the shape the reader applies it. The service checks every change against this shape and
 * refuses the whole frame (`shape`) where anything else is sent, so no field outside it, and nothing a shared copy leaves
 * out, can travel as a change. `props` is the pack's own: any JSON object, looked through for `LIVE_PRIVATE_FIELDS`.
 * A block added live carries the fields of `LiveNode`; anything else it has arrives with the next snapshot.
 */
export type LiveChange =
  | { op: 'add'; node: LiveNode }
  | { op: 'connect'; edge: LiveEdge }
  | { op: 'move'; layout: Record<string, LiveLayout> }
  | { op: 'edit'; node: LiveNodePatch; edge?: undefined }
  | { op: 'edit'; edge: LiveEdgePatch; node?: undefined }
  | { op: 'delete'; nodes?: string[]; edges?: string[] }

/**
 * The owner sends the diagram. `n` counts the frames of the session from 1, one at a time. The first is a `snapshot`,
 * the whole diagram as a shared copy carries it; a later frame is either another snapshot or `changes` since the frame
 * before. The service bounds a frame, checks its changes against `LiveChange`, and looks through a snapshot for what a
 * shared copy leaves out; it does not read the diagram.
 */
export type LiveFrame = { type: 'frame'; n: number; snapshot?: unknown; changes?: LiveChange[] }

export type LiveClientMessage = LiveStart | LiveJoin | LiveFrame | { type: 'renew'; token: string } | { type: 'end' }

export type ViewerList = { count: number; names: string[] }

export type LiveServerMessage =
  | { type: 'viewers'; list: ViewerList | null }
  | { type: 'started'; session: string }
  | { type: 'joined'; session: string; n: number }
  | { type: 'snapshot'; session: string; n: number; diagram: unknown }
  | { type: 'changes'; session: string; n: number; changes: LiveChange[] }
  | { type: 'ack'; n: number }
  | { type: 'refused'; reason: LiveRefusal; n?: number; kept?: number }
  /** To the owner: a reader lost frames. Send a snapshot with the `n` after this one. */
  | { type: 'snapshot-please'; after: number }
  | { type: 'renew' }
  | { type: 'ended'; reason: LiveEnd }

/** What `GET /s/<id>/live` says to someone who may open the link: the live session, if one is running now. */
export type LiveStatus = { live: { session: string; startedAt: string; n: number } | null }
