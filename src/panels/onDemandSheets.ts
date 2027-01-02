import type { ComponentType } from 'react'
import type { UiState } from '../state/ui.ts'

/*
 * Sheets that are not part of the first load. Fetch on open unless explicitly marked for idle loading.
 * A sheet that stays open while something else is done belongs in App.tsx.
 */

export type OnDemandSheet = {
  /** The title of the sheet, shown while it loads and in the message when it cannot be loaded. */
  name: string
  /** Keep local tools available if the connection drops after startup. */
  preload?: boolean
  load: () => Promise<ComponentType>
  isOpen: (ui: UiState) => boolean
  close: (ui: UiState) => void
}

export const ON_DEMAND_SHEETS: readonly OnDemandSheet[] = [
  { name: 'Custom blocks', preload: true, load: () => import('./CustomBlocksSheet.tsx').then((part) => part.CustomBlocksSheet), isOpen: (ui) => ui.customBlocks, close: (ui) => ui.setCustomBlocks(false) },
  { name: 'Illustrate', load: () => import('./IllustrateDialog.tsx').then(part => part.IllustrateDialog), isOpen: ui => ui.exporting && !!ui.illustration, close: ui => ui.setExporting(false) },
  { name: 'Export', preload: true, load: () => import('./ExportDialog.tsx').then(part => part.ExportDialog), isOpen: ui => ui.exporting && !ui.illustration, close: ui => ui.setExporting(false) },
  {
    name: 'Share',
    load: () => import('./ShareDialog.tsx').then((part) => part.ShareDialog),
    isOpen: (ui) => ui.sharing || ui.publishing || ui.linkSettings !== null,
    close: (ui) => {
      if (ui.linkSettings !== null) ui.setLinkSettings(null)
      else if (ui.publishing) ui.setPublishing(false)
      else ui.setSharing(false)
    },
  },
  { name: 'Check against a policy', load: () => import('./PolicySheet.tsx').then((part) => part.PolicySheet), isOpen: (ui) => Boolean(ui.checking), close: (ui) => ui.setChecking(false) },
  { name: 'Describe your system', load: () => import('./DescribeSheet.tsx').then((part) => part.DescribeSheet), isOpen: (ui) => ui.describing, close: (ui) => ui.setDescribing(false) },
  { name: 'Import existing system', preload: true, load: () => import('./ImportSheet.tsx').then((part) => part.ImportSheet), isOpen: (ui) => ui.importing, close: (ui) => ui.setImporting(false) },
  { name: 'Import from Backstage', load: () => import('./BackstageSheet.tsx').then((part) => part.BackstageSheet), isOpen: (ui) => ui.backstage, close: (ui) => ui.setBackstage(false) },
  { name: 'System dossier', load: () => import('./DossierSheet.tsx').then((part) => part.DossierSheet), isOpen: (ui) => ui.dossier, close: (ui) => ui.setDossier(false) },
  { name: 'Needs attention', load: () => import('./NeedsAttention.tsx').then((part) => part.NeedsAttention), isOpen: (ui) => ui.needsAttention, close: (ui) => ui.setNeedsAttention(false) },
  { name: 'Change impact', load: () => import('./impactSheets.ts').then((part) => part.ImpactSheet), isOpen: (ui) => ui.impact !== null, close: (ui) => ui.setImpact(null) },
  { name: 'What this link touches', load: () => import('./impactSheets.ts').then((part) => part.LinkImpactSheet), isOpen: (ui) => ui.linkImpact !== null, close: (ui) => ui.setLinkImpact(null) },
  { name: 'Link to a published system', load: () => import('./LinkSystemSheet.tsx').then((part) => part.LinkSystemSheet), isOpen: (ui) => ui.linkingSystem !== null, close: (ui) => ui.setLinkingSystem(null) },
  { name: 'Version history', load: () => import('./TimelineDialog.tsx').then((part) => part.TimelineDialog), isOpen: (ui) => ui.timeline, close: (ui) => ui.setTimeline(false) },
  { name: 'Compare designs', load: () => import('./CompareDialog.tsx').then((part) => part.CompareDialog), isOpen: (ui) => ui.comparing, close: (ui) => ui.setComparing(false) },
  { name: 'Sequence', load: () => import('./SequenceSheet.tsx').then((part) => part.SequenceSheet), isOpen: (ui) => ui.sequencing, close: (ui) => ui.setSequencing(false) },
  { name: 'Inbox', load: () => import('./InboxSheet.tsx').then((part) => part.InboxSheet), isOpen: (ui) => ui.inbox, close: (ui) => ui.setInbox(false) },
  // Whether this build offers the discussion of a team link. MoreMenu.tsx reads the same switch. Each reads it directly, so a build
  // with it off drops the import before it splits the files. The share service has its own switch for writing.
  ...(import.meta.env.VITE_TEAM_DISCUSSION === '1' ? [{ name: 'Team discussion', load: () => import('./DiscussionSheet.tsx').then((part) => part.DiscussionSheet), isOpen: (ui: UiState) => ui.discussion, close: (ui: UiState) => ui.setDiscussion(false) }] : []),
  // The same for the reviews of its versions. Library.tsx, MoreMenu.tsx, VersionBar.tsx and useUnseenWatched.ts read this switch too.
  ...(import.meta.env.VITE_VERSION_REVIEW === '1' ? [{ name: 'Version review', load: () => import('./VersionReviewSheet.tsx').then((part) => part.VersionReviewSheet), isOpen: (ui: UiState) => ui.versionReview, close: (ui: UiState) => ui.setVersionReview(false) }] : []),
]

/** Runs once the page has nothing better to do. Returns a function that cancels it. */
export function whenIdle(run: () => void): () => void {
  // Safari has no requestIdleCallback.
  if (typeof requestIdleCallback === 'undefined') {
    const timer = setTimeout(run, 2000)
    return () => clearTimeout(timer)
  }
  const request = requestIdleCallback(run, { timeout: 5000 })
  return () => cancelIdleCallback(request)
}
