/*
 * The line under the name: one short sentence that says where the diagram lives, worked out from
 * what the app already knows — how the last save went, the file the diagram is linked to, the share
 * it was given, and the team link it came from or published. The words are the answer to the
 * question the design holds the bar to: where did I save this, and can the team see my changes?
 * A successful save here is never taken to mean the team has the changes; only a version of its own
 * says that. And a linked file is only "Saved to" where what this browser has now is what the file
 * was last confirmed written: a link, or the browser's own autosave, is "Linked to", with the way
 * to update the file beside it.
 */

import { useMemo } from 'react'
import { diffDesigns, publishedAside } from '../io/compare.ts'
import type { PublishedEntry } from '../io/compare.ts'
import { providerOf } from '../io/files/providers.ts'
import { shareOf } from '../io/shareRecords.ts'
import { publishBundleOf, useDiagrams } from '../state/diagrams.ts'
import { fileWriteCurrent } from '../state/diagramFiles.ts'
import { originOf, ownedRecordOf } from '../state/teamLinks.ts'
import { usePublishOffer, useTeamLinkRevision } from '../state/publishOffer.ts'
import { useTeamHead } from '../state/teamHead.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { copyLinkLabel } from '../canvas/contextMenuItems.ts'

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
  /** The file the diagram is linked to, with its provider's label, and whether what is kept now is what the file was last confirmed written. */
  file: { name: string; label: string; written: boolean } | null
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
  // A file is "Saved to" only where a write confirmed it: a browser autosave keeps the diagram here,
  // and says nothing of the file. What is not confirmed is said as what it is — a link, with the way
  // to true the file up beside it.
  const file =
    told.file !== null
      ? told.file.written
        ? `Saved to "${told.file.name}" on ${told.file.label}`
        : `Linked to "${told.file.name}" on ${told.file.label} · save to update it`
      : null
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
    // "The latest" is said only where the service agreed the link stands at the version this copy holds: a service
    // standing behind it — a rollback, or a word out of the past — is said as the mismatch it is, never as fresh.
    if (told.head === null) return { words: `Copy of version ${version} · could not check for a newer version`, title: TITLES.share, act: 'share' }
    if (told.head.version > version) return { words: `Copy of version ${version} · version ${told.head.version} is newer`, title: TITLES.latest, act: 'latest' }
    if (told.head.version < version) return { words: `Copy of version ${version} · the service says version ${told.head.version}`, title: TITLES.share, act: 'share' }
    return { words: `Copy of version ${version} · the latest`, title: TITLES.share, act: 'share' }
  }

  // The publisher asks its own link's head as a copy does, and the answer outranks everything the
  // local comparison found: a newer version on the service is the first fact under the name, for
  // the next publish would be beaten by it and "the latest" would be a lie.
  if (told.head !== null && told.head.version > version) {
    return { words: `Team link · version ${version} · version ${told.head.version} is newer`, title: TITLES.latest, act: 'latest' }
  }

  // The count is said only where the comparison made one, and what it found is what is said: nothing
  // found is "the latest" only where the service agreed the link stands exactly there — a head
  // behind the record is said as the mismatch it is — so a publish just gone out leaves no lie of
  // unpublished changes standing under the name, and a head that said nothing — however few changes
  // stand — is never dressed up as fresh. Where no comparison can be made, the line promises neither way.
  const behind = told.head !== null && told.head.version < version ? ` · the service says version ${told.head.version}` : ''
  const unpublished =
    told.changes === undefined
      ? `unpublished changes${behind}`
      : told.changes === 0
        ? told.head === null
          ? 'no unpublished changes · could not check for a newer version'
          : told.head.version < version
            ? `no unpublished changes${behind}`
            : 'the latest'
        : told.changes === 1
          ? `1 change not published${behind}`
          : `${told.changes} changes not published${behind}`
  return { words: `Team link · version ${version} · ${unpublished}`, title: TITLES.share, act: 'share' }
}

/**
 * The line as the open diagram stands right now: the sentence, and the moved pieces the bar's own
 * buttons still need — the copy-link wording, and the team link's origin and head for the way to
 * the newest version. The Library reads the sentence too, where the bar hides its line.
 */
export function useWhereItLives() {
  const saved = useUi((state) => state.saved)
  const linkedFile = useDiagrams((state) => state.file)
  const model = useDiagram((state) => state.model)
  const openId = useDiagrams((state) => state.id)
  // The copy-link wording is the one predicate's answer — the open diagram is served by a share
  // (spec 19, N.2b) — worked out at each draw. The Share sheet is watched beside the diagram, so a
  // link made in it is followed the moment the sheet closes.
  const sheetOpen = useUi((state) => state.sharing)
  const publishing = useUi((state) => state.publishing)
  const linkRevision = useTeamLinkRevision()
  const canPublish = usePublishOffer(openId)
  const settingsFor = useUi((state) => state.linkSettings)
  const { record, changed } = useMemo(() => {
    // toShare reads the live model from the store. Sheet actions can change the stored link.
    void sheetOpen
    void publishing
    void settingsFor
    void model
    const share = shareOf(openId)
    return { record: share, changed: share ? { changed: share.of !== useDiagrams.getState().toShare().of } : null }
  }, [openId, sheetOpen, publishing, settingsFor, model])
  const label = useMemo(() => copyLinkLabel(record !== null), [record])

  // Where the diagram lives: the file, the link, the team link and the save, as the app knows them.
  const origin = useMemo(() => {
    // originOf reads storage outside React. Refresh after edits and sheet actions.
    void model
    void sheetOpen
    void publishing
    void settingsFor
    void linkRevision
    const from = originOf(openId)
    if (from === null) return null
    return { share: from.share, version: from.version, own: canPublish }
  }, [openId, model, sheetOpen, publishing, settingsFor, linkRevision, canPublish])
  const head = useTeamHead((state) => state.head)
  // How much of what is on screen has not gone out, said only where the link's own last publish can
  // be read. Whether changes stand at all is the published bundle's own word: every drawing's name,
  // its place and its content, compared whole as the link carries them — so a question put aside, a
  // drawing checked, a level moved, a block shifted, anything the publish takes along, is a change
  // however little the blocks and connections moved. The number is the detailed diff's to say where
  // it can count it; where it cannot, the line stays vague rather than countless. Read again when a
  // sheet that may publish has closed, so "the latest" follows a publish at once.
  const changes = useMemo(() => {
    void sheetOpen
    void publishing
    void settingsFor
    if (origin === null || !origin.own) return undefined
    const record = ownedRecordOf(origin.share)
    if (record?.version !== origin.version) return undefined
    let bundle: { diagrams?: PublishedEntry[] }
    try {
      bundle = JSON.parse(record.diagramJson) as { diagrams?: PublishedEntry[] }
    } catch {
      return undefined
    }
    // The link ships the whole system, so the comparison is the whole system's — against exactly
    // what a publish would carry now: the drawings this one opens beneath, selected, brought up to
    // date and rebased as the publish selects them, the open one read live. What this browser keeps
    // of other systems says nothing here.
    const diagrams = Array.isArray(bundle.diagrams) ? bundle.diagrams : []
    if (diagrams.length === 0) return undefined
    const kept = publishBundleOf(openId, model)
    const aside = publishedAside(diagrams, kept)
    if (aside.same) return 0
    let changes = 0
    for (const one of diagrams) {
      if (typeof one?.id !== 'string') {
        changes += 1
        continue
      }
      const live = kept.find((has) => has.id === one.id)
      if (live === undefined || typeof one.model !== 'object' || one.model === null) continue
      const diff = diffDesigns(one.model as Parameters<typeof diffDesigns>[0], live.model)
      changes +=
        diff.blocksAdded.length +
        diff.blocksRemoved.length +
        diff.blocksRenamed.length +
        diff.blocksChanged.length +
        diff.connectionsAdded.length +
        diff.connectionsRemoved.length +
        diff.connectionsChanged.length +
        diff.diagramsBeneathAdded.length +
        diff.commentsAdded.length +
        diff.commentsRemoved.length +
        diff.commentsChanged.length +
        diff.flowsAdded.length +
        diff.flowsRemoved.length +
        diff.flowsChanged.length
    }
    return changes > 0 ? changes : undefined
  }, [origin, openId, model, sheetOpen, publishing, settingsFor])
  // The file, with whether the linked file was last confirmed written with what is on screen now:
  // "Saved to" says a write, a link alone — or the browser's autosave — does not. Read again when a
  // sheet that may save or link a file has closed.
  const file = useMemo(() => {
    void sheetOpen
    void publishing
    void settingsFor
    if (linkedFile === null) return null
    return {
      name: linkedFile.name,
      label: providerOf(linkedFile.provider)?.label ?? linkedFile.provider,
      written: fileWriteCurrent(openId, model),
    }
  }, [linkedFile, openId, model, sheetOpen, publishing, settingsFor])
  const said = whereItLives({ saved, file, share: changed, origin, head, changes })

  return { said, label, origin, head }
}
