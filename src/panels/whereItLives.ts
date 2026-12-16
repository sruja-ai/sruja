/*
 * The line under the name: one short sentence that says where the diagram lives, worked out from
 * what the app already knows — how the last save went, the file the diagram is linked to, the share
 * it was given, and the team link it came from or published. The words are the answer to the
 * question the design holds the bar to: where did I save this, and can the team see my changes?
 * A successful save here is never taken to mean the team has the changes; only a version of its own
 * says that.
 */

/** How the line acts when it is pressed: each one goes to a place that already exists. */
export type WhereItLivesAct = 'library' | 'save' | 'download' | 'share' | 'latest'

export type WhereItLives = {
  words: string
  /** What a click does, said for the one who cannot see the words as a place. */
  title: string
  act: WhereItLivesAct
}

/** What the line is told of the open diagram. Everything but how the last save went is optional, as the app finds it. */
export type WhereItLivesTold = {
  saved: 'idle' | 'saving' | 'saved' | 'unsaved'
  /** The file the diagram is linked to, with its provider's label. */
  file: { name: string; label: string } | null
  /** The anonymous link this browser made for the diagram, and whether the diagram changed since. */
  share: { changed: boolean } | null
  /** The team link the diagram came from (`own` where this browser published it). */
  origin: { share: string; version: number; own: boolean } | null
  /** How far the link has come, where it has been asked. Null where it is not known. */
  head: { version: number } | null
  /** How many changes are not published, where the comparison can say so. */
  changes?: number
}

/** The click each action stands for. */
const TITLES: Record<WhereItLivesAct, string> = {
  library: 'Open the Library',
  save: 'Save now (Ctrl/Cmd+S)',
  download: 'Download a copy',
  share: 'Open Share',
  latest: 'Open the newer version beside this one',
}

/** Says where the diagram lives, and what a click on the line does about it. */
export function whereItLives(told: WhereItLivesTold): WhereItLives {
  // A save that did not go out is said first: nothing else matters until it is kept somewhere.
  if (told.saved === 'unsaved') return { words: 'Not saved — download a copy', title: TITLES.download, act: 'download' }

  const place = placeOf(told)
  // While the save is going out, the words say so; the click stays the place's own.
  if (told.saved === 'saving') return { words: 'Saving…', title: place.title, act: place.act }
  return place
}

/** Where the diagram lives, a save aside. */
function placeOf(told: WhereItLivesTold): WhereItLives {
  const file = told.file !== null ? `Saved to "${told.file.name}" on ${told.file.label}` : null
  const link = told.share !== null ? (told.share.changed ? 'Anyone with the link · changed since the link was made' : 'Anyone with the link') : null

  // The file is named beside where the team stands — the team link's own state, said for itself — so
  // a successful local save never stands in for the team's answer, and never hides it. Where no team
  // link is known, the anonymous link's word stands beside the file as it did. The click goes to the
  // file, the surer of the two.
  if (file !== null) {
    const where = told.origin !== null ? teamOf(told).words : link
    return { words: where !== null ? `${file} · ${where}` : file, title: TITLES.save, act: 'save' }
  }

  if (told.origin !== null) return teamOf(told)
  if (link !== null) return { words: link, title: TITLES.share, act: 'share' }
  return { words: 'Only in this browser', title: TITLES.library, act: 'library' }
}

/** What the team link says: its version, and how far the changes have gone out. */
function teamOf(told: WhereItLivesTold): WhereItLives {
  const { version, own } = told.origin!

  if (!own) {
    // A copy says how far the link has come, as far as this page knows, and how far it has really gone where it asked.
    if (told.head === null) return { words: `Copy of version ${version} · could not check for a newer version`, title: TITLES.share, act: 'share' }
    if (told.head.version > version) return { words: `Copy of version ${version} · version ${told.head.version} is newer`, title: TITLES.latest, act: 'latest' }
    return { words: `Copy of version ${version} · the latest`, title: TITLES.share, act: 'share' }
  }

  // The count is said only where the comparison made one, and what it found is what is said: nothing
  // found is "the latest", so a publish just gone out leaves no lie of unpublished changes standing
  // under the name. Where no comparison can be made, the line promises neither way.
  const unpublished =
    told.changes === undefined
      ? 'unpublished changes'
      : told.changes === 0
        ? 'the latest'
        : told.changes === 1
          ? '1 change not published'
          : `${told.changes} changes not published`
  return { words: `Team link · version ${version} · ${unpublished}`, title: TITLES.share, act: 'share' }
}
