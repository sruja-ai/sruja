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
/** Every bound of a session, so the app can say what is refused before the service refuses it. */
export const LIVE_LIMITS = {
  /** The most one message may hold. A snapshot is a diagram, which a share holds within `SHARE_MAX_BYTES`. */
  wireBytes: SHARE_MAX_BYTES + 4096,
  /** The most one frame of changes may hold, as JSON. */
  changesBytes: 32 * 1024,
  /** The most changes in one frame. */
  changes: 100,
  /** How deep the service looks into a frame for what a shared copy leaves out. */
  depth: 12,
  /** Frames kept a second, after a burst. A frame past both is refused `fast` and may be sent again. */
  framesPerSecond: 15,
  burst: 30,
  /** The most frames in one session, and its longest life. Cloud Run ends any request after an hour. */
  frames: 30_000,
  minutes: 55,
  /** How many frames of changes are kept for a reader that joins late, or for an instance that skipped some. */
  ring: 16,
  /** The writer's instance renews the session's lease this often, and a lease this old ends the session. */
  heartbeatSeconds: 30,
  leaseSeconds: 90,
  /** How long a socket has to answer `renew` with a fresh sign-in. */
  renewSeconds: 60,
  /** Readers on one link, on one service instance. */
  readers: 100,
  /** Writing this much to one socket that is not reading ends it, so one slow reader cannot hold a session. */
  bufferBytes: 1024 * 1024,
} as const

/** What a shared copy leaves out unless evidence is asked for, and the two fields an evidence entry keeps (`model/sharedModel.ts`). */
export const LIVE_PRIVATE_FIELDS: readonly string[] = ['policyRecords', 'externalLinks']
export const LIVE_EVIDENCE_FIELDS: readonly string[] = ['origin', 'tool']

/**
 * Why a socket closed. Each is followed by an `ended` message where there is a session to end, except `taken`.
 * `refused` is a message that broke the bounds or the protocol; `taken` is a second tab asking to write.
 */
export const LIVE_CLOSE = { ended: 4000, unauthorized: 4001, forbidden: 4003, unknown: 4004, refused: 4008, taken: 4009 } as const

/** Why a session ended. `lease`: its writer's instance stopped renewing it. `limit`: its frames or minutes ran out. */
export type LiveEnd = 'owner' | 'access' | 'link' | 'expired' | 'limit' | 'lease' | 'shutdown'

/** Why the service did not keep a frame. `stale`: its `n` was written already. `gap`: its `n` skips one or more. `base`: a frame of changes before any snapshot. */
export type LiveRefusal = 'stale' | 'gap' | 'base' | 'fast' | 'size' | 'shape' | 'private'

/** The owner begins the live session of the link the socket was opened for. `linkMadeAt` names the exact link, as every change to a link does. */
export type LiveStart = { type: 'start'; token: string; linkMadeAt: string }

/** A reader opts in to the live session of the link. With `session`, only that one: another one by now closes the socket. */
export type LiveJoin = { type: 'join'; token: string; linkMadeAt: string; session?: string }

/**
 * The owner sends the diagram. `n` counts the frames of the session from 1, one at a time. The first is a `snapshot`,
 * the whole diagram as a shared copy carries it; a later frame is either another snapshot or `changes` since the frame
 * before. A change is one object with an `op` of `add`, `move`, `edit`, `connect` or `delete`; what else it holds is the
 * app's to say. The service bounds a frame and looks for what a shared copy leaves out; it does not read the diagram.
 */
export type LiveFrame = { type: 'frame'; n: number; snapshot?: unknown; changes?: unknown[] }

export type LiveClientMessage = LiveStart | LiveJoin | LiveFrame | { type: 'renew'; token: string } | { type: 'end' }

export type LiveServerMessage =
  | { type: 'started'; session: string }
  | { type: 'joined'; session: string; n: number }
  | { type: 'snapshot'; session: string; n: number; diagram: unknown }
  | { type: 'changes'; session: string; n: number; changes: unknown[] }
  | { type: 'ack'; n: number }
  | { type: 'refused'; reason: LiveRefusal; n?: number; kept?: number }
  /** To the owner: a reader lost frames. Send a snapshot with the `n` after this one. */
  | { type: 'snapshot-please'; after: number }
  | { type: 'renew' }
  | { type: 'ended'; reason: LiveEnd }

/** What `GET /s/<id>/live` says to someone who may open the link: the live session, if one is running now. */
export type LiveStatus = { live: { session: string; startedAt: string; n: number } | null }
