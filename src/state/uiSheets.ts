import type { Viewport } from '@xyflow/react'
import type { StateCreator } from 'zustand'
import type { MigrationReport } from '../io/migrate.ts'
import type { Policy } from '../io/policy.ts'
import type { OverviewTab } from '../io/navLink.ts'
import type { Stop } from '../io/storage.ts'
import type { UiState } from './ui.ts'
import type { Tab } from './uiTabs.ts'

export type ControlVisit = { diagram: string; check: string; version: string }

/** Original diagram visit saved before opening an older revision from the architecture timeline. */
export type TimelinePresent = {
  diagramId: string
  trail: Stop[]
  viewport: Viewport | null
  selected: { nodes: string[]; edges: string[] }
  tab: Tab
  panelOpen: boolean
}

/*
 * The sheets, dialogs and choosers: whether each stands over the page, and the little state some of
 * them hold while they are open — the comparison's tab, the choosing of a new place, the migration's
 * report, the policies a check runs against, the asking about a removal. Opening the system search
 * yields to a talk, so the slice reads the presentation slice.
 */

/** A page of the sheet under the top bar's More button: its rows, every shortcut, or the account in a narrow window. */
export type MorePage = 'file-links' | 'main' | 'shortcuts' | 'account'

/** A heading of the Library that it can open at. */
export type LibraryPlace = 'my-links' | 'watching'

/** A diagram being started from a block, or blocks being moved to one, waiting for a name. */
export type DetailRequest = { kind: 'move'; blocks: string[] }

/** One thread of the discussion of a team link, which can be another link than that of the open diagram. */
export type DiscussionThreadPlace = { share: string; title: string; thread: string }

export type CompareMode = 'target' | 'diagrams' | 'deployed' | 'resources' | 'proposal'

/** The deletion the dialog asks about: blocks with their insides, one diagram with what is beneath it, or a whole system. */
export type DeleteRequest =
  | { kind: 'blocks'; blocks: { id: string; name: string }[]; edges: string[]; withContents?: boolean; diagrams: number }
  | { kind: 'diagram'; diagramId: string; name: string; diagrams: number }
  | { kind: 'system'; systemId: string; name: string; diagrams: number }

export type SheetsSlice = {
  /** Whether the system search (`Ctrl/Cmd+K`) is open. */
  searchOpen: boolean
  /** The page the More sheet is on, under the top bar, or null when it is closed. The ? key opens it on the shortcuts. */
  morePage: MorePage | null
  moreOpenerId: string | null
  /** Whether the sheet for exporting the diagram is open. */
  exporting: boolean
  illustration?: { target?: string }
  /** Whether the comparison sheet is open. */
  comparing: boolean
  /** Whether the architecture evolution timeline dialog is open. */
  timeline: boolean
  /** Saved present visit keyed by opened revision copy ID, so independent chains never bleed into each other. */
  timelineVisits: Record<string, TimelinePresent>
  /** Whether the discussion of the open diagram's team link is open. */
  discussion: boolean
  /** The thread the discussion was opened at from the Library, with its link, or null when it is that of the open diagram. */
  discussionThread: DiscussionThreadPlace | null
  /** Whether the inbox of waiting reviews and discussions is open. */
  inbox: boolean
  /** Whether the reviews of the versions of the open diagram's team link are open. */
  versionReview: boolean
  reviewTarget: { share: string; version: number; linkMadeAt: string; id: string } | null
  /** Which tab CompareDialog opens on. */
  compareMode: CompareMode
  /** Whether the sheet for tidying the drawing is open. */
  tidying: boolean
  /** Whether the sheet for describing a system in words is open. */
  describing: boolean
  /** Whether the sheet for importing a system that exists already is open. */
  importing: boolean
  /** The diagram the visitor is choosing a new place for, by its id. Nothing when no such choosing is on. */
  movingInto: { childId: string } | null
  /** The system the open choosing has picked, by its id. Nothing until a system is picked, and nothing again when another choosing begins. */
  movingIntoPicked: string | null
  /** The report a migration left to be shown once, with the moment it happened. Nothing once it is shown and dismissed. */
  migrationReport: { at: number; report: MigrationReport } | null
  /** Whether the sheet for the block types the drawing defines is open. */
  customBlocks: boolean
  /** Whether the sheet that shows a scenario as a sequence is open, for the flow open in the Flows tab. */
  sequencing: boolean
  /** Whether the sheet that reads the whole system's dossier is open. */
  dossier: boolean
  needsAttention: boolean
  attentionFilters: { owner: string; reason: string }
  /** The system the list opens at, and the id of the element that takes the focus back when the list closes. */
  attentionAt: { systemId: string; returnTo: string } | null
  /** Whether the whole page below the top bar is the system overview, in place of the drawing. */
  overview: boolean
  overviewTab: OverviewTab
  /** The block the impact sheet is asked about, or null when it is closed. */
  impact: { diagramId: string; blockId: string } | null
  /** The link the link impact sheet is asked about, with the name to show for it, or null when it is closed. */
  linkImpact: { url: string; name: string } | null
  /** The block a published system is being chosen for, or null when that sheet is closed. */
  linkingSystem: string | null
  /** Whether the sheet that reads a Backstage catalog is open. */
  backstage: boolean
  /** False closes the policy sheet. True opens its overview, and a visit opens a specific control. */
  checking: boolean | ControlVisit
  /** The ids of the policies chosen in that sheet: the standard ones, and any imported here. */
  checkedPolicies: readonly string[]
  /** Policies read from a file or an address in this visit, kept until the page is left. */
  importedPolicies: readonly { policy: Policy; source: string; content: string }[]
  /** Why a check of a policy is not for this drawing, by the policy and rule IDs. */
  policyAside: Record<string, string>
  /** Whether the sheet for sharing the diagram by a link is open. */
  sharing: boolean
  /** Whether the Library — the one list of every diagram — is open. It is opened from the name on the bar. */
  allSystems: boolean
  library: boolean
  /** The heading the Library opens at, or null for its top. */
  libraryAt: LibraryPlace | null
  /** How many watched links have something not seen yet: said on the name button, and cleared by the seen rules. */
  unseenWatched: number
  /** How many versions wait for this person's review. Said on the name button too. */
  waitingReviews: number
  /** Whether the sheet that saves the diagram to Google Drive is open. */
  driveSaving: boolean
  recoveryCopy: { blob: Blob; filename: string } | null
  /** Whether the sheet that publishes the next version of the diagram's team link is open. */
  publishing: boolean
  /** The link whose settings are open, with what the sheet needs of it, or null when none is. */
  linkSettings: { id: string; mode: 'team' | 'link'; title: string; expiresAt: string } | null
  /** Groups about to be removed that have blocks inside them. They wait here until the person says whether those blocks go too. */
  removing: { nodes: string[]; edges: string[] } | null
  /** The deletion waiting to be asked about: the dialog reads it and answers to the store. */
  deleting: DeleteRequest | null
  /** This tab has fallen behind another tab's save of the diagram on screen: the card reads it, and stays until it is answered. */
  staleTab: { name: string; deleted: boolean } | null
  /** A diagram about to be started from a block, or blocks about to be moved to one, while it is asked what to call it. */
  detail: DetailRequest | null

  /** Opens or closes the system search (`Ctrl/Cmd+K`). */
  setSearchOpen: (open: boolean) => void
  setMorePage: (page: MorePage | null, openerId?: string) => void
  setExporting: (open: boolean, illustration?: { target?: string }) => void
  setComparing: (open: boolean, mode?: CompareMode) => void
  setTimeline: (open: boolean) => void
  setTimelineVisit: (copyId: string, present: TimelinePresent | null) => void
  /** Opens or closes the discussion: of the open diagram's link, or of the link of `thread`, at that thread. */
  setDiscussion: (open: boolean, thread?: DiscussionThreadPlace) => void
  /** Opens or closes the inbox. */
  setInbox: (open: boolean) => void
  setVersionReview: (open: boolean) => void
  setTidying: (open: boolean) => void
  setDescribing: (open: boolean) => void
  setImporting: (open: boolean) => void
  /** Opens and shuts the choosing of a new place for a diagram. */
  setMovingInto: (movingInto: { childId: string } | null) => void
  setMigrationReport: (report: { at: number; report: MigrationReport } | null) => void
  setCustomBlocks: (open: boolean) => void
  setSequencing: (open: boolean) => void
  setDossier: (open: boolean) => void
  /** Opens or closes the list. Opening it at a system clears the filters, which could hide that system. */
  setNeedsAttention: (open: boolean, at?: { systemId: string; returnTo: string }) => void
  /** Opens or closes the system overview. */
  setOverview: (open: boolean, tab?: OverviewTab) => void
  setImpact: (at: { diagramId: string; blockId: string } | null) => void
  setLinkImpact: (link: { url: string; name: string } | null) => void
  setLinkingSystem: (block: string | null) => void
  setBackstage: (open: boolean) => void
  setChecking: (open: boolean | ControlVisit) => void
  /** Chooses a policy to check the drawing against, or leaves it out. Its findings follow. */
  choosePolicy: (id: string, checked: boolean) => void
  /** Says why a check is not for this drawing. No reason given: it is not put aside. */
  setPolicyAside: (key: string, reason: string) => void
  setSharing: (open: boolean) => void
  /** Opens the Library, at a heading where one is given, or closes it. */
  setLibrary: (open: boolean, at?: LibraryPlace) => void
  /** Says how many watched links have something not seen. */
  setUnseenWatched: (count: number) => void
  setWaitingReviews: (count: number) => void
  setDriveSaving: (open: boolean) => void
  setPublishing: (open: boolean) => void
  setLinkSettings: (row: { id: string; mode: 'team' | 'link'; title: string; expiresAt: string } | null) => void
  setRemoving: (request: { nodes: string[]; edges: string[] } | null) => void
  setDeleting: (request: DeleteRequest | null) => void
  setStaleTab: (staleTab: { name: string; deleted: boolean } | null) => void
  setDetail: (request: DetailRequest | null) => void
}

export const createSheetsSlice: StateCreator<UiState, [], [], SheetsSlice> = (set) => ({
  searchOpen: false,
  morePage: null,
  moreOpenerId: null,
  exporting: false,
  comparing: false,
  timeline: false,
  timelineVisits: {},
  discussion: false,
  discussionThread: null,
  inbox: false,
  versionReview: false,
  reviewTarget: null,
  compareMode: 'diagrams',
  tidying: false,
  describing: false,
  importing: false,
  movingInto: null,
  movingIntoPicked: null,
  migrationReport: null,
  customBlocks: false,
  sequencing: false,
  dossier: false,
  needsAttention: false,
  attentionFilters: { owner: '', reason: '' },
  attentionAt: null,
  overview: false,
  overviewTab: 'home',
  impact: null,
  linkImpact: null,
  linkingSystem: null,
  backstage: false,
  checking: false,
  checkedPolicies: [],
  importedPolicies: [],
  policyAside: {},
  sharing: false,
  allSystems: false,
  library: false,
  libraryAt: null,
  unseenWatched: 0,
  waitingReviews: 0,
  driveSaving: false,
  recoveryCopy: null,
  publishing: false,
  linkSettings: null,
  removing: null,
  deleting: null,
  staleTab: null,
  detail: null,

  setSearchOpen: (searchOpen) => set((state) => ({ searchOpen: state.presenting ? false : searchOpen })),
  setMorePage: (morePage, openerId) => set({ morePage, moreOpenerId: openerId ?? null }),
  setExporting: (exporting, illustration) => set({ exporting, illustration: exporting ? illustration : undefined }),
  setComparing: (comparing, mode) => set((state) => ({ comparing, compareMode: mode ?? (comparing ? state.compareMode : 'diagrams') })),
  setTimeline: (timeline) => set({ timeline }),
  setTimelineVisit: (copyId, present) =>
    set((state) => {
      const next = { ...state.timelineVisits }
      if (present === null) delete next[copyId]
      else next[copyId] = present
      return { timelineVisits: next }
    }),
  setDiscussion: (discussion, thread) => set({ discussion, discussionThread: discussion ? thread ?? null : null }),
  setInbox: (inbox) => set({ inbox }),
  setVersionReview: (versionReview) => set({ versionReview, reviewTarget: null }),
  setTidying: (tidying) => set({ tidying }),
  setDescribing: (describing) => set({ describing }),
  setImporting: (importing) => set({ importing }),
  // A new choosing begins with no system picked: the one the choosing before it had picked says
  // nothing of this one.
  setMovingInto: (movingInto) => set({ movingInto, movingIntoPicked: null }),
  setMigrationReport: (migrationReport) => set({ migrationReport }),
  setCustomBlocks: (customBlocks) => set({ customBlocks }),
  setSequencing: (sequencing) => set({ sequencing }),
  setDossier: (dossier) => set({ dossier }),
  setNeedsAttention: (needsAttention, at) => set({ needsAttention, attentionAt: at ?? null, ...(at && { attentionFilters: { owner: '', reason: '' } }) }),
  setOverview: (overview, overviewTab = 'home') => set({ overview, overviewTab }),
  setImpact: (impact) => set({ impact }),
  setLinkImpact: (linkImpact) => set({ linkImpact }),
  setLinkingSystem: (linkingSystem) => set({ linkingSystem }),
  setBackstage: (backstage) => set({ backstage }),
  setChecking: (checking) => set({ checking }),
  choosePolicy: (id, checked) => set((state) => ({
    checkedPolicies: checked ? [...new Set([...state.checkedPolicies, id])] : state.checkedPolicies.filter((own) => own !== id),
  })),
  setPolicyAside: (key, reason) =>
    set((state) => {
      const aside = { ...state.policyAside }
      if (reason.trim() === '') delete aside[key]
      else aside[key] = reason.trim()
      return { policyAside: aside }
    }),
  setSharing: (sharing) => set({ sharing }),
  setLibrary: (library, at) => set({ library, libraryAt: at ?? null, allSystems: false }),
  setUnseenWatched: (unseenWatched) => set({ unseenWatched }),
  setWaitingReviews: (waitingReviews) => set({ waitingReviews }),
  setDriveSaving: (driveSaving) => set({ driveSaving }),
  setPublishing: (publishing) => set({ publishing }),
  setLinkSettings: (linkSettings) => set({ linkSettings }),
  setRemoving: (removing) => set({ removing }),
  setDeleting: (deleting) => set({ deleting }),
  setStaleTab: (staleTab) => set({ staleTab }),
  setDetail: (detail) => set({ detail }),
})
