/*
 * The checks of `smoke-webkit.mjs`, in groups that CI runs at the same time. `SMOKE_GROUP` names one group, and without it
 * every check runs. A new check goes into the group that takes the least time: each run prints how long its checks took.
 */
import { checkDrill } from './smoke-drill.mjs'
import { checkCompare } from './smoke-compare.mjs'
import { checkLinkPlaces } from './smoke-link-places.mjs'
import { checkBlockLibrary } from './smoke-block-library.mjs'
import { checkBlockLimit } from './smoke-block-limit.mjs'
import { checkCustomBlocks } from './smoke-custom-blocks.mjs'
import { checkCustomBlockEditor } from './smoke-custom-block-editor.mjs'
import { checkFieldNames } from './smoke-field-names.mjs'
import { checkPanelButtons } from './smoke-panel-buttons.mjs'
import { checkTooltips } from './smoke-tooltips.mjs'
import { checkRetryReview } from './smoke-retry-review.mjs'
import { checkConnections } from './smoke-connections.mjs'
import { checkOutline } from './smoke-outline.mjs'
import { checkExportScenarioFocus, checkMobileDialogs } from './smoke-mobile-dialogs.mjs'
import { checkConcerns } from './smoke-concerns.mjs'
import { checkProjectLinks } from './smoke-project-links.mjs'
import { checkLibraryActions } from './smoke-library-actions.mjs'
import { checkPreview } from './smoke-preview.mjs'
import { checkFieldActionFocus, checkKeyboardReview } from './smoke-keyboard-review.mjs'
import { checkReviewReturn } from './smoke-review-return.mjs'
import { checkReviewProperties } from './smoke-review-properties.mjs'
import { checkFit } from './smoke-fit.mjs'
import { checkLegend } from './smoke-legend.mjs'
import { checkAutoPlay, checkPresent, checkPresentClear } from './smoke-present.mjs'
import { checkPhoneProperties } from './smoke-phone-properties.mjs'
import { checkCanvasFocus } from './smoke-canvas-focus.mjs'
import { checkPolicyRetry } from './smoke-policy-retry.mjs'
import { checkPolicyEditor } from './smoke-policy-editor.mjs'
import { checkTeamPolicy } from './smoke-team-policy.mjs'
import { checkPolicyRecords, checkPolicyRecordsStartup, checkPolicyRecordsUnavailable, checkReplacedDecision } from './smoke-policy-records.mjs'
import { checkSheetFocus, checkSheetLoading } from './smoke-sheet-loading.mjs'
import { checkPolicyDismiss } from './smoke-policy-dismiss.mjs'
import { checkLazyPart } from './smoke-lazy-part.mjs'
import { checkLinkAccessFailure } from './smoke-link-access-failure.mjs'
import { checkPersonalLinks } from './smoke-personal.mjs'
import { checkAccountMenu } from './smoke-account.mjs'
import { checkDiscussion } from './smoke-discussion.mjs'
import { checkLinkedSystem } from './smoke-linked-system.mjs'
import { checkDependants } from './smoke-dependants.mjs'
import { checkPackRetry } from './smoke-pack-retry.mjs'
import { checkNotices } from './smoke-notices.mjs'
import { checkVersionReview } from './smoke-version-review.mjs'
import { checkSlackNotify } from './smoke-slack-notify.mjs'
import { checkStartupOffline } from './smoke-startup-offline.mjs'
import { checkStartupScript } from './smoke-startup-script.mjs'
import { checkStartupRecovery } from './smoke-startup-recovery.mjs'
import { checkSpanishPilot } from './smoke-spanish-pilot.mjs'
import { checkResponsibilities } from './smoke-responsibilities.mjs'
import { checkArchitectureCheck } from './smoke-architecture-check.mjs'
import { checkEmptyCanvas } from './smoke-empty-canvas.mjs'
import { checkBlocksButton } from './smoke-blocks-button.mjs'
import { checkAgentLink } from './smoke-agent-link.mjs'
import { checkDraftReload } from './smoke-draft-reload.mjs'
import { checkFindingLink } from './smoke-finding-link.mjs'
import { checkDecisionBinding } from './smoke-decision-binding.mjs'

/** Checks of what does not depend on the browser's engine. They run in Chromium alone. */
const CHROMIUM_ONLY = new Set([
  checkConnections,
  checkRetryReview,
  checkOutline,
  checkPolicyRetry,
  checkPolicyDismiss,
  checkPolicyRecords,
  checkPolicyRecordsUnavailable,
  checkPolicyRecordsStartup,
  checkReplacedDecision,
  checkLazyPart,
  checkLinkAccessFailure,
  checkAgentLink,
  checkDiscussion,
  checkPersonalLinks,
  checkAccountMenu,
  checkLinkedSystem,
  checkDependants,
  checkNotices,
  checkVersionReview,
  checkSlackNotify,
  checkStartupRecovery,
  checkDecisionBinding,
])

/** The groups by name, each in the order it runs. */
export const SMOKE_GROUPS = {
  'policies-and-sharing': [
    checkPolicyEditor,
    checkConnections,
    checkRetryReview,
    checkOutline,
    checkPolicyRetry,
    checkPolicyDismiss,
    checkPolicyRecords,
    checkPolicyRecordsUnavailable,
    checkPolicyRecordsStartup,
    checkReplacedDecision,
    checkLazyPart,
    checkLinkAccessFailure,
    checkDiscussion,
    checkPersonalLinks,
    checkAccountMenu,
    checkLinkedSystem,
    checkDependants,
    checkNotices,
    checkVersionReview,
    checkDecisionBinding,
  ],
  'startup-and-systems': [
    checkSlackNotify,
    checkStartupOffline,
    checkStartupScript,
    checkSpanishPilot,
    checkPackRetry,
    checkStartupRecovery,
    checkDrill,
    checkMobileDialogs,
    checkExportScenarioFocus,
    checkLibraryActions,
    checkProjectLinks,
    checkConcerns,
    checkCompare,
    checkLinkPlaces,
    checkBlockLibrary,
    checkBlockLimit,
    checkCustomBlocks,
    checkCustomBlockEditor,
  ],
  'review-and-canvas': [
    checkFieldNames,
    checkPanelButtons,
    checkBlocksButton,
    checkTooltips,
    checkPreview,
    checkKeyboardReview,
    checkReviewReturn,
    checkFieldActionFocus,
    checkReviewProperties,
    checkPhoneProperties,
    checkCanvasFocus,
    checkFit,
    checkLegend,
    checkPresent,
    checkAutoPlay,
    checkPresentClear,
    checkEmptyCanvas,
    checkArchitectureCheck,
    checkResponsibilities,
    checkFindingLink,
  ],
  'sheets-and-drafts': [
    checkAgentLink,
    checkSheetLoading,
    checkSheetFocus,
    checkTeamPolicy,
    checkDraftReload,
  ],
}

/** Returns the checks of one group, or of all of them without a name, that `browser` runs. Throws for a group that does not exist. */
export function checksFor(browser, group) {
  if (group && !Object.hasOwn(SMOKE_GROUPS, group)) throw new Error(`There is no smoke group ${group}. The groups are ${Object.keys(SMOKE_GROUPS).join(', ')}.`)
  const checks = group ? SMOKE_GROUPS[group] : Object.values(SMOKE_GROUPS).flat()
  return checks.filter((check) => browser === 'chromium' || !(CHROMIUM_ONLY.has(check) || (browser === 'firefox' && check === checkPolicyEditor)))
}
