/*
 * Where live sessions may be kept. The default Firestore database is backed up every day and keeps its backups for days
 * (#1146), which is right for links and their history and wrong for a session: an owner's unfinished diagram, shown for
 * under an hour and meant to be gone. So sessions are kept only in a database of their own, on which no backup schedule
 * is made. With the switch on and no such database named, live sessions stay off, and the service says so at its start;
 * nothing else about the service changes.
 */

/** The setting that names the database of their own. Its value is a Firestore database id. */
export const LIVE_DATABASE = 'LIVE_FIRESTORE_DATABASE'

export type LiveStorage = { enabled: false; trouble: string } | { enabled: true; database: string }

/** Says whether live sessions may run on these settings, and in which database; with the reason where they may not. */
export function liveStorage(env: Record<string, string | undefined>): LiveStorage {
  if (env.LIVE_SESSIONS !== 'true') return { enabled: false, trouble: '' }
  const database = env[LIVE_DATABASE]?.trim()
  if (!database || database === '(default)') {
    return { enabled: false, trouble: `${LIVE_DATABASE} does not name a Firestore database of its own, so live sessions stay off: an unfinished diagram is not kept where backups are made.` }
  }
  return { enabled: true, database }
}
