import { MAX_FILE_BYTES } from '../readInput.ts'

/*
 * The limits of the local link. The file, shape and patch limits it shares with the MCP server are
 * reused from cli/src/limits.ts; these are the ones only a local link has: how long a pairing code
 * stands, how much one request may carry, and how long and how many it may hold open.
 */

/** How long a pairing code stands from the moment the command prints it. */
export const CODE_LIFETIME_MS = 60_000

/** The most suggestions waiting for the person at once. */
export const MAX_PENDING_SUGGESTIONS = 1

/** The most TCP connections the link serves at once. A page opens a handful for its files. */
export const MAX_LINK_CONNECTIONS = 16

/** How long a request may take to arrive once its first byte is read, and to send its headers. */
export const LINK_REQUEST_TIMEOUT_MS = 30_000
export const LINK_HEADERS_TIMEOUT_MS = 10_000

/** A save carries the file's text inside JSON, where a line break or a quote takes two characters: twice the file cap covers the worst case. */
export const MAX_LINK_BODY_BYTES = 2 * MAX_FILE_BYTES + 1024

/** The most characters a suggestion's reason and its source file name may hold. */
export const MAX_REASON_CHARS = 500
export const MAX_SOURCE_FILE_CHARS = 500

/** How long a linked page may stay silent before the agent can no longer read what it shared. A browser lets a hidden tab ask only once a minute. */
export const PAGE_SILENT_MS = 150_000

/** How many times an agent may open the editor within the window. */
export const MAX_LAUNCHES = 3
export const LAUNCH_WINDOW_MS = 5 * 60_000
