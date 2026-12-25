/*
 * Opening a team link, or one version of one, from a panel's row: beside what is on screen, and at
 * the block the version or the row names, where one is named.
 */

import type { Landing } from '../io/compare.ts'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { fetchTeamVersion, shareRefusalReason } from '../io/share.ts'
import type { Watching } from '../io/share.ts'
import { landAt } from '../io/landAt.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'
import { watchForInput } from './watchForInput.ts'

type OpenOptions = { land?: () => Promise<void>; isWanted?: () => boolean }

/** Opens a watched team link from My links and, when the latest version names a landing, goes straight to the changed block. */
export async function openWatched(one: Watching): Promise<void> {
  useUi.getState().setSharing(false)
  // My links now lives in the Library, and was reachable from the Share sheet too: both go, whichever stood.
  useUi.getState().setLibrary(false)
  let isOpen = false
  await useDiagrams.getState().openShared({ id: one.id, key: null }, () => (isOpen = true))
  if (isOpen && one.landing) await landAt(one.landing)
}

/**
 * Opens one version of a team link beside what is on screen and, when the version (or its head/history
 * row) names a landing, goes to the changed diagram and selects the changed block. `land` goes somewhere else instead.
 * Once `isWanted` returns false, because the sheet that asked was closed, nothing is opened and nothing is said.
 * Where no sheet asked, the diagram stays usable while the version loads. Text still in a field would be lost when the
 * version replaces that diagram, so after any input the version is not opened, and a toast says so.
 * Returns the id of the new copy on show, or null where none is.
 */
export async function openVersionAt(share: string, n: number, fallbackLanding?: Landing, { land, isWanted }: OpenOptions = {}): Promise<string | null> {
  if (isWanted) return fetchAndOpenVersion(share, n, fallbackLanding, { land, isWanted, keepsSheet: true })
  const input = watchForInput()
  try {
    const opened = await fetchAndOpenVersion(share, n, fallbackLanding, { land, isWanted: () => !input.isHeard(), keepsSheet: false })
    if (opened === null && input.isHeard()) {
      useUi.getState().toast('info', `Version ${n} was not opened, because you made a change while it was loading. Open it again when you are done.`)
    }
    return opened
  } finally {
    input.stop()
  }
}

async function fetchAndOpenVersion(share: string, n: number, fallbackLanding: Landing | undefined, { land, isWanted, keepsSheet }: { land?: () => Promise<void>; isWanted: () => boolean; keepsSheet: boolean }): Promise<string | null> {
  // What one account may open is not shown once another is signed in, even while the first one's token is on its way.
  const uid = firebaseAuth().current()?.uid
  const token = await firebaseAuth().idToken()
  if (uid !== firebaseAuth().current()?.uid || !isWanted()) return null
  if (!token) {
    useUi.getState().toast('error', 'Sign in to open a version of this team link.')
    return null
  }
  const fetched = await fetchTeamVersion(share, n, token)
  if (uid !== firebaseAuth().current()?.uid || !isWanted()) return null
  if (!fetched.ok) {
    useUi.getState().toast('error', shareRefusalReason(fetched.reason, 'open'))
    return null
  }
  const before = new Set(useDiagrams.getState().listing.map((item) => item.id))
  const opened = await useDiagrams.getState().openTeamVersion(share, n, JSON.stringify(fetched.value.diagram), isWanted, keepsSheet)
  if (!opened) return null
  // Only a newly imported copy (including a nested landing) can own a timeline visit.
  const copies = useDiagrams.getState().listing.filter((item) => !before.has(item.id))
  const landing = fetched.value.landing ?? fallbackLanding
  if (land) await land()
  else if (landing) await landAt(landing)
  const id = useDiagrams.getState().id
  return copies.some((copy) => copy.id === id) ? id : null
}
