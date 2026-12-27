import { visitLens } from '../state/lensNavigation.ts'
import { plural } from '../model/summary.ts'
import { CheckerUnavailableError, parseModel } from '../model/validate.ts'
import type { Model } from '../model/types.ts'
import { packRegistry } from '../packs/appRegistry.ts'
import { besidesCore } from '../packs/registry.ts'
import type { LeftOut, Registry } from '../packs/registry.ts'
import { keptSave, localIdOf, useDiagrams } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { tellPackLeftOut } from '../state/packRetry.ts'
import { tellOverlapping } from '../state/overlaps.ts'
import { keptUndo } from '../state/undoKeeper.ts'
import { noteLoaded } from '../state/staleTab.ts'
import { useUi } from '../state/ui.ts'
import { treeProblems, wayTo } from './systems.ts'
import { remember, screenOf } from '../state/navHistory.ts'
import { landingFor, lensOf, localRouteIn, overviewTabOf, overviewForLens, searchFor } from './navLink.ts'
import { newSystem, openOf, summariesOf, viewToShow, removeDiagram } from './diagrams.ts'
import type { Start } from '../state/diagrams.ts'
import { tellLeftOut, tellOverBlockLimit } from './importExport.ts'
import { packRefsOf } from '../packs/registry.ts'
import { exampleLinkIn, talkAskedIn, withoutExample } from './exampleLink.ts'
import { landAt } from './landAt.ts'
import { linkTargetIn, sharedLinkIn } from './share.ts'
import type { SlackFinishOutcome } from './linkSlack.ts'
import { slackFinishIn } from './slackFinishAddress.ts'
import type { TeamsFinishOutcome } from './linkTeams.ts'
import { withToken } from './withToken.ts'
import { markTipsShown, tipsPutAway, tipsStillOpen } from './tips.ts'
import { openExampleLink } from '../state/examples.ts'
import { blockCount, loadSaved, pageStorage, parseSaved, saveSaved } from './storage.ts'
import { emptyModel } from '../model/defaults.ts'
import type { Prefs, Saved, StorageLike, Stop, StoredDiagram } from './storage.ts'
import { UNREADABLE_KEY } from './storage.ts'
import { SaveChangedError, adoptEarlierSave, readStartupPrevious, readStartupSave, saveRecovery } from './startupStorage.ts'
import { presentFromLink } from '../state/playback.ts'

/** How many more times the saved diagrams are read when another tab changes them during startup. */
const NEW_TRIES = 3

/** What the app starts from: the open diagram, where its view was left, the list of diagrams, and a few preferences. */
export type Startup = Start & { prefs: Prefs; unavailableDiagramIds?: readonly string[] }

/**
 * Opens the diagram that a shared link in the page's address names, and then calls `clear` with the ids its diagrams have in
 * the file, which takes the link out of the address: a reload finds the diagram among those kept in this browser, and the
 * key is left in no history. Says whether a link was there. One that opens nothing is said of by the opening, and stays in
 * the address to be tried again.
 */
export async function followSharedLink(hash: string, clear: (fileIds: readonly string[]) => void): Promise<boolean> {
  const link = sharedLinkIn(hash)
  if (!link) return false
  await useDiagrams.getState().openShared(link, clear)
  return true
}

/** What came of the links a page was reached by. */
export type Followed = {
  /** Whether a talk is to start once the diagram is on screen. */
  talk: boolean
  /** Whether a link opened a diagram: then nothing of a first visit is to stand in its place. */
  opened: boolean
  /** What came of the Slack connect a window Slack sent back finished, where the address carried one. */
  slack?: SlackFinishOutcome
  /** What came of the Microsoft Teams connect or account-binding callback, when `VITE_TEAMS_NOTIFY=1`. */
  teams?: TeamsFinishOutcome
}

/**
 * Follows the links a page was reached by, before anything is shown. A link to a shared diagram comes first, since its
 * diagram is what the person came for; then a link to an example (`?example=<id>`). Each is taken out of the address by
 * `takeOutOfAddress` once it has opened its diagram, so that a reload does not open another copy: the search it is given
 * is what is left of the address's, and the hash is kept for an example and not for a shared diagram, whose key is left
 * in no history. A link that opened nothing stays in the address, to be seen. One that asked for a talk (`&present=1`)
 * says so, for the caller to start once the canvas is on screen.
 */
export async function followPageLinks(address: { hash: string; search: string }, takeOutOfAddress: (search: string, keepHash: boolean) => void, unavailableDiagramIds: readonly string[] = []): Promise<Followed> {
  // Read before anything changes the address.
  const talk = talkAskedIn(address.search)
  // A window Slack sent back finishes a connect from this session, as the owner who started it: the code and the state come out of
  // the address at once, so they stay in no history and a reload finishes nothing twice.
  const finish = slackFinishIn(address.hash)
  if (finish) {
    takeOutOfAddress(address.search, false)
    const slack = await import('./linkSlack.ts').catch(() => null)
    if (!slack) return { talk: false, opened: false, slack: { kind: 'refused', reason: 'no-answer' } }
    const { finishSlackConnect, slackFinishOutcome } = slack
    const reply = await withToken((token) => finishSlackConnect(finish.link, finish.code, finish.state, token))
    return { talk: false, opened: false, slack: slackFinishOutcome(reply, finish) }
  }
  if (import.meta.env.VITE_TEAMS_NOTIFY === '1') {
    const { teamsFinishIn } = await import('./teamsFinishAddress.ts')
    const teamsFinish = teamsFinishIn(address.hash)
    if (teamsFinish) {
      takeOutOfAddress(address.search, false)
      const teams = await import('./linkTeams.ts').catch(() => null)
      if (!teams) return { talk: false, opened: false, teams: { kind: 'refused', purpose: teamsFinish.purpose, reason: 'no-answer' } }
      return { talk: false, opened: false, teams: await teams.completeTeamsHandoff(teamsFinish) }
    }
  }
  const link = sharedLinkIn(address.hash)
  if (link) {
    const before = useDiagrams.getState().id
    const hash = address.hash
    const fields = new URLSearchParams(hash.replace(/^#/, ''))
    const hasFinding = fields.has('r') || fields.has('t')
    const version = link.key === null ? link.version : undefined
    let landed: Promise<void> | null = null
    const openedWith = (fileIds: readonly string[]) => {
      takeOutOfAddress(withoutExample(address.search), false)
      if (!hasFinding) return
      // Resolve the imported ids before another opening can replace the file-to-local mapping.
      const imported = fileIds.map(localIdOf)
      landed = import('./landFinding.ts')
        .then(({ landFromLink }) => landFromLink(hash, version, imported))
        .catch(() => useUi.getState().toast('info', 'The linked question could not be shown. Try opening the link again.'))
    }
    await followSharedLink(address.hash, openedWith)
    const opened = useDiagrams.getState().id !== before
    const here = hasFinding ? null : linkTargetIn(hash)
    if (opened && here) await landAt(here)
    if (opened && here?.lens) visitLens(here.lens, true)
    await landed
    return { talk: talk && opened, opened }
  }
  // The address's own way here: the system and diagram it names, when it does. What it names is
  // decided once (navLink); the landing stands in the place of the entry the restore wrote, and the
  // address is left saying exactly where the person has landed.
  const route = localRouteIn(address.search)
  if (route !== null) {
    const landing = landingFor(route, keptSave())
    if (landing !== null && !unavailableDiagramIds.includes(landing.diagramId)) {
      const store = useDiagrams.getState()
      let landed = landing.diagramId === store.id
      if (!landed) {
        await store.open(landing.diagramId, { history: 'replace' })
        landed = useDiagrams.getState().id === landing.diagramId
      }
      if (!landed) return { talk: false, opened: false }
      if (landing.stale) useUi.getState().toast('info', "That diagram isn't in this browser.")
      const tab = overviewTabOf(new URLSearchParams(address.search).get('overview')) ?? (route.diagramId === null ? 'home' : undefined)
      const lens = landing.stale ? undefined : lensOf(new URLSearchParams(address.search).get('lens'))
      const shown = tab && !landing.stale ? overviewForLens(tab, lens) : undefined
      // The address names the tab as well, so the one replace below strips only what is not kept.
      takeOutOfAddress(searchFor(address.search, landing.systemId, landing.diagramId, shown, lens), true)
      if (lens) {
        useUi.getState().setOverview(Boolean(shown), shown)
        visitLens(lens, true)
      } else if (shown) {
        useUi.getState().setOverview(true, shown)
        remember({ id: landing.diagramId, systemId: landing.systemId, trail: useDiagrams.getState().trail, overview: shown, ...screenOf(useUi.getState()) }, true)
      }
    }
    return { talk: false, opened: false }
  }
  const example = exampleLinkIn(address.search)
  if (!example) return { talk: false, opened: false }
  // Where the opening first has to be confirmed, this is what the link asked for once it is: its talk starts, and it comes
  // out of the address, so a reload opens no second copy of it and does not ask again. The caller has already gone back
  // from such a link by then, so nothing of this would happen without it.
  const confirmed = () => {
    takeOutOfAddress(withoutExample(address.search), true)
    if (example.present) presentFromLink()
  }
  const opened = await openExampleLink(example, { confirmed })
  if (opened !== 'in place' && opened !== 'new') return { talk: false, opened: false }
  takeOutOfAddress(withoutExample(address.search), true)
  return { talk: example.present, opened: true }
}

/**
 * Whether this is a first visit: nothing saved holds a block, and the help of a first visit was never put away in this
 * browser. A page with nothing saved starts with a blank system, whose one diagram holds no block, so a diagram is not
 * what is counted: a block is. The second part matters to someone who has removed every block of theirs since: they are
 * not starting again. Every reaching of the browser's storage is guarded; where nothing can be read, nothing is saved.
 */
export function firstVisit(storage: StorageLike = pageStorage()): boolean {
  return blockCount(loadSaved(storage)) === 0 && !tipsPutAway(storage)
}

/**
 * What a first visit gets, since #243: an offer of the walkthrough, and nothing opened. The canvas stays blank until
 * the person chooses the sample, and the offer stands until it is put away, without touching the diagram or the panels
 * of a returning visit. Where a link has already opened a diagram, that one is what the person came for: nothing is
 * offered over it — not now, and not on a reload of the same link — but a first visit's promise is kept for later, by
 * marking the offer shown, so the next visit of their own is offered still. A put-away stays put away. Says whether
 * the offer is to be shown.
 */
export function welcome(first: boolean, linkOpenedDiagram: boolean, storage: StorageLike = pageStorage()): boolean {
  if (linkOpenedDiagram) {
    if (first && !tipsPutAway(storage)) markTipsShown(storage)
    return false
  }
  if (!first) return tipsStillOpen(storage)
  markTipsShown(storage)
  return true
}

function fresh(prefs: Prefs, keep: (saved: Saved) => void): Startup {
  const made = newSystem({ version: 3, open: null, prefs, diagrams: [], systems: {} }, emptyModel().packs)
  keep(made.saved)
  return { id: made.diagram.id, name: made.diagram.name, viewport: null, listing: summariesOf(made.saved), prefs }
}

/**
 * Puts back the diagram that was open last time, with the packs it lists. A diagram that cannot
 * be read, or that no longer holds together, is set aside rather than erased: a copy of
 * everything as it was saved is kept, the person is told, and the next diagram is opened instead.
 *
 * Starts again from the newer save when another tab writes one meanwhile. Rejects with `SaveChangedError` when that
 * keeps happening, and with another error when the checker could not load or recovery could not safely keep the original save.
 */
export async function restore(storage: StorageLike = pageStorage(), registry: Registry = packRegistry): Promise<Startup> {
  for (let newTries = 0; ; newTries++) {
    try {
      return await restoreLatest(storage, registry)
    } catch (error) {
      if (!(error instanceof SaveChangedError) || newTries === NEW_TRIES) throw error
      // The newer save may open no diagram, so nothing of the one read before it can stay on screen.
      useDiagram.setState(createInitialState(), true)
      noteLoaded(null)
    }
  }
}

async function restoreLatest(storage: StorageLike, registry: Registry): Promise<Startup> {
  const snapshot = readStartupSave(storage)
  if (snapshot.unpacked.unreadable) {
    // Check the previous save before writing, while the latest save is still intact.
    const offer = await prepareKeptSave(storage, registry)
    snapshot.confirm()
    const start = await restoreSaved(storage, registry, snapshot)
    offer?.()
    return start
  }
  const start = await restoreSaved(storage, registry, snapshot)
  if (blockCount(loadSaved(storage)) === 0) (await prepareKeptSave(storage, registry))?.()
  return start
}

async function restoreSaved(storage: StorageLike, registry: Registry, snapshot: ReturnType<typeof readStartupSave>): Promise<Startup> {
  const { raw, unpacked: { saved, unreadable, error } } = snapshot
  const keep = (next: Saved) => saveSaved(next, storage)

  if (unreadable) {
    return fresh({}, (next) => {
      const recovered = saveRecovery(next, unreadable, storage)
      if (recovered === 'unavailable') throw new Error('The unreadable save could not be backed up.')
      if (recovered === 'protected') {
        const replaced = keep(next)
        const detail = replaced ? 'The latest unreadable save was replaced without a backup.' : 'The latest unreadable save is still in storage.'
        useUi.getState().toast('error', 'An earlier unreadable copy is still kept.', { detail, stays: true })
      } else {
        tell(error ?? 'What was saved could not be read, so you are starting fresh.')
      }
      adoptEarlierSave(storage)
    })
  }
  if (raw === null || !saved) {
    snapshot.finish()
    return fresh({}, keep)
  }

  let remaining = saved
  let start: Startup | undefined
  let tellOpened: (() => void) | undefined
  const problems: { id: string; name: string; problem: OpenProblem }[] = []
  let unexpected: UnexpectedOpenProblem | undefined

  for (let pick = openOf(remaining); pick; pick = openOf(remaining)) {
    const opened = await openSaved(pick, remaining, registry)
    if (opened.ok) {
      start = opened.start
      tellOpened = opened.tell
      break
    }

    if ('cause' in opened) unexpected = opened
    problems.push({ id: pick.id, name: pick.name, problem: opened })
    remaining = removeDiagram(remaining, pick.id).saved
    if (treeProblems(remaining).length > 0) {
      throw new Error('Setting aside the diagram would break the saved diagram tree.')
    }
  }

  // An exception is insufficient evidence to replace the whole save with a blank diagram.
  if (!start && unexpected) throw unexpected.cause
  snapshot.confirm()
  tellOpened?.()
  if (problems.length === 0) {
    snapshot.finish()
    return start ?? fresh(saved.prefs, keep)
  }

  if (start) {
    if (saveRecovery(remaining, raw, storage) !== 'saved') {
      // A legacy save still needs its migration backup before the app can write to it.
      snapshot.finish()
      noteLoaded(saved)
      useUi.getState().toast('error', 'A diagram could not be opened or backed up. It was left in storage.', { stays: true })
      return { ...start, listing: summariesOf(saved), unavailableDiagramIds: problems.map(({ id }) => id) }
    }
  } else if (blockCount({ saved }) === 0) {
    // This diagram is being replaced. Keep the backup out of the migration report's dismissal.
    snapshot.finish({ showReport: false })
    useUi.getState().toast('error', 'An empty diagram could not be opened. A new blank diagram is open.', { stays: true })
    return fresh(saved.prefs, keep)
  }

  const result = start ?? fresh(saved.prefs, (next) => {
    if (saveRecovery(next, raw, storage) !== 'saved') throw new Error('The unreadable save could not be backed up.')
  })
  adoptEarlierSave(storage)
  for (const { name, problem } of problems) tellSetAside(name, problem)
  return result
}

type InvalidDiagram = { ok: false; reason: 'no longer holds together'; detail: string | undefined }
type UnexpectedOpenProblem = { ok: false; reason: 'could not be opened'; detail: string | undefined; cause: unknown }
type OpenProblem = InvalidDiagram | UnexpectedOpenProblem
/** `tell` shows what the person should know about the opened diagram, once its save is confirmed. */
type OpenedSaved = { ok: true; start: Startup; tell: () => void } | OpenProblem

function tellSetAside(name: string, problem: OpenProblem): void {
  tell(`The diagram "${name}" ${problem.reason}, so it was set aside.`, problem.detail)
}

/**
 * Checks one saved diagram and puts it on screen, or says why it cannot be opened.
 * Throws `CheckerUnavailableError` when the checker could not be loaded: that says nothing about the diagram, so the
 * caller must not set it aside.
 */
async function openSaved(pick: StoredDiagram, saved: Saved, registry: Registry): Promise<OpenedSaved> {
  try {
    const around = (id: string) => saved.diagrams.find((diagram) => diagram.id === id)?.model
    const checked = await check(pick, registry, around)
    if (!checked.ok) return { ok: false, reason: 'no longer holds together', detail: checked.errors[0] }

    // The steps kept with the tab for this diagram come back with it, so a reload takes nothing back.
    await useDiagram.getState().open(checked.model, keptUndo(pick.id, pick.model, checked.model))
    const tell = () => {
      // A challenge opens on its goals; any other diagram on the review.
      useUi.getState().setTab(checked.model.challenge ? 'challenge' : 'review')
      for (const leftOut of checked.leftOut) tellPackLeftOut(leftOut)
      tellLeftOut(pick.name, checked.warnings)
      tellOverBlockLimit(pick.name, checked.model)
      tellOverlapping(checked.model)
    }
    // The way back to it as it was kept, so a reload, or a new tab, opens where the last one stood.
    const trail = wayBackTo(saved, pick.id)
    // What was read here is what this tab knows of the kept diagrams, so its saves can tell their own writing from another tab's.
    noteLoaded(saved)
    return { ok: true, tell, start: { id: pick.id, name: pick.name, viewport: viewToShow(pick), listing: summariesOf(saved), prefs: saved.prefs, ...(trail ? { trail } : {}) } }
  } catch (error) {
    if (error instanceof CheckerUnavailableError) throw error
    return { ok: false, reason: 'could not be opened', detail: error instanceof Error ? error.message : undefined, cause: error }
  }
}

/**
 * The way back to the open diagram as it was kept: each diagram above it that is still here, named as it is now rather
 * than as it was when the way back was written. Nothing when none of them is.
 */
function wayBackTo(saved: Saved, open: string): Stop[] | undefined {
  // The way is what the tree says now, except the opener of a named view, which the visit recorded
  // and the tree cannot know: a view may hang from one block and be named by another. A recorded
  // opener that no longer exists is dropped and the tree's ancestry stands (roadmap #199).
  const stops = wayTo(open, saved.diagrams, saved.trail)
  return stops.length === 0 ? undefined : stops
}

/**
 * When nothing saved holds anything any more, but the save kept one step back does, offers to
 * open that one: the way back after a page that went wrong saved emptiness over a diagram.
 */
async function prepareKeptSave(storage: StorageLike, registry: Registry): Promise<(() => void) | undefined> {
  const raw = readStartupPrevious(storage)
  const previous = parseSaved(raw).saved
  const kept = previous?.diagrams.find((diagram) => diagram.model.nodes.length > 0)
  if (!kept) return
  const around = (id: string) => previous?.diagrams.find((diagram) => diagram.id === id)?.model
  const checked = await check(kept, registry, around)
  if (!checked.ok) return

  return () => {
    if (readStartupPrevious(storage) !== raw) return
    useUi.getState().toast('info', `Nothing saved here holds any blocks, but an earlier save of "${kept.name}" is kept, with ${plural(kept.model.nodes.length, 'block')} in it.`, {
      action: { label: 'Open it', run: () => void useDiagrams.getState().importModel(checked.model, `${kept.name} (recovered)`) },
    })
  }
}

/** Checks one saved diagram the way a file is checked, loading the packs it lists first. */
async function check(
  diagram: StoredDiagram,
  registry: Registry,
  around?: (id: string) => Pick<Model, 'nodes' | 'edges'> | undefined,
): Promise<{ ok: true; model: Model; leftOut: LeftOut[]; warnings: string[] } | { ok: false; errors: string[] }> {
  const listed = packRefsOf(diagram.model)
  // The bundled packs are fetched only when the diagram uses one besides core, which is always on.
  if (besidesCore(listed).length > 0) await registry.whenLoaded()
  const active = registry.activeFor(listed)
  const result = await parseModel(diagram.model, active.packs, { keepExtraBlockTypes: true, ...(around ? { around } : {}) })
  return result.ok ? { ok: true, model: result.model, leftOut: active.leftOut, warnings: result.warnings } : result
}

function tell(message: string, problem?: string): void {
  const kept = `A copy is kept in this browser under "${UNREADABLE_KEY}".`
  useUi.getState().toast('error', message, { detail: [problem, kept].filter(Boolean).join('\n') })
}

