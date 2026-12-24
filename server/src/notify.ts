/*
 * Tells a team link's chat channels: one JSON post per webhook url, five seconds to answer, true on any 2xx. A hang is
 * cut off by the timeout, so a dead channel cannot hold a publish's tell, or anything else, up.
 */

/** The part of `fetch` the poster uses, so a test can stand in for it. */
export type Post = (url: string, options: RequestInit) => Promise<Response>

/** Posts to one chat channel. `fetch` is taken as a parameter, so the running service gives the real one. */
export function chatPoster(post: Post = (url, options) => fetch(url, options)) {
  return {
    async post(url: string, text: string): Promise<boolean> {
      try {
        const back = await post(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text }),
          // The channel's own answer is the whole of it: where it says to go is nowhere the service posts.
          redirect: 'manual',
          signal: AbortSignal.timeout(5000),
        })
        return back.ok
      } catch {
        return false
      }
    },
  }
}
