import { recordQuestion, recordRetries } from '../model/retryReview.ts'
import { defaultsOfNode } from '../packs/properties.ts'
import { isServiceSetting, isUnknownSetting } from '../model/serviceSettings.ts'
import { confirmEvidence as confirmValue } from '../model/evidence.ts'
import { useUi } from './ui.ts'
import { structuralSnapshot } from '../io/reviewDelta.ts'
import { cleanConcerns, type Concern } from '../model/concerns.ts'
import * as decisions from '../model/decisions.ts'
import type { DatabaseAccessBinding } from '../model/databaseAccess.ts'
import * as decisionBindingEdits from '../model/decisionBindingEdits.ts'
import * as externalLinks from '../model/externalLinks.ts'
import type { ExternalLinkTarget } from '../model/externalLinks.ts'
import { setLinkedSystem } from '../model/linkedSystems.ts'
import * as overview from '../model/overview.ts'
import { setResponsibilities } from '../model/responsibilities.ts'
import type { BlockAbout, Model, EvidenceEvent, DecisionInput, ExternalLink, LinkedSystem, OverviewMeta, Responsibility } from '../model/types.ts'
import { withReadinessProfile } from '../packs/core/readiness.ts'
import * as ops from '../model/ops.ts'
import { calendarToday } from '../model/today.ts'
import type { DiagramCore } from './store.ts'

/*
 * The review's own controls (roadmaps #165–#173): marking a drawing as checked and the baseline that
 * goes with it, the optional-rule switches, the decisions kept beside what they are about, and the
 * diagram's About defaults. Each is one lasting change through the core, like every slice's.
 */

export type ReviewSlice = {
  recordQuestion: (target: Model['nodes'][number] | Model['edges'][number], key: string | null, record: EvidenceEvent) => void
  recordRetries: (id: string, record: EvidenceEvent) => void
  /** Confirms one recorded value (by property key, or '' for the block or connection itself) as the person's own check. The origin stays as it was. One undo step. */
  confirmEvidence: (targetId: string, key: string) => void
  setConcerns: (block: string | null, items: Concern[]) => void
  /** Sets one of the diagram's About defaults (roadmap #166). A field emptied is taken away. */
  setDiagramAbout: (patch: Partial<BlockAbout>) => void
  /** Replaces the list of who is responsible for each aspect. */
  setResponsibilities: (list: readonly Responsibility[]) => void
  /**
   * Writes the overview words (roadmap #206) on the diagram on screen: its purpose and the journeys
   * that stand for its outcomes. Where the words belong is the caller's to know — they live on the
   * system's top diagram, and when that is not the one on screen they are written to it directly
   * (state/overviewWrite.ts).
   */
  setOverviewWords: (meta: OverviewMeta | undefined) => void
  /** Marks the open diagram as checked by `by` today (or at `at`). */
  markChecked: (by: string, at?: string) => void
  /** Turns an optional rule (off by default) on or off for this diagram. */
  setRuleEnabled: (ruleId: string, on: boolean) => void
  /** Switches the Production readiness profile (roadmap #165): its three questions together, one undo step. */
  setReadinessProfile: (on: boolean) => void
  /** Records a decision beside a block, connection or the drawing itself (roadmap #172). */
  addDecision: (target: string, input: DecisionInput) => void
  /**
   * Binds a decision to the one service that may reach straight into one database (#1124), after a person read what it means for the
   * drawing. With `replaces`, the record of the decision it supersedes leaves in the same change. One undo step.
   */
  bindDecision: (binding: DatabaseAccessBinding, replaces?: string) => void
  /** Stops checking a decision against the drawing. One undo step. */
  unbindDecision: (decisionId: string) => void
  /** Takes out of the list the record at a place `at`, for one that does not read and names no decision. One undo step. */
  removeBindingRecord: (at: number) => void
  /** Supersedes a decision with a new one; the old words stand. */
  supersedeDecision: (oldId: string, input: DecisionInput) => void
  /** Attaches a link to a record kept elsewhere. Nothing changes when the address is refused or already there. */
  addExternalLink: (target: ExternalLinkTarget, link: ExternalLink) => void
  /** Takes a link away by its address. The record it led to is not touched. */
  removeExternalLink: (target: ExternalLinkTarget, url: string) => void
  /** Makes a block stand for a published system, by the id of its team link. Null takes the link away. */
  setLinkedSystem: (block: string, link: string | null, target?: LinkedSystem['target']) => void
}

export function createReviewSlice(core: DiagramCore): ReviewSlice {
  const change = core.change
  return {
    recordQuestion: (target, key, record) => change(model => recordQuestion(model, target, key, record)),
    recordRetries: (id, record) => change(model => recordRetries(model, id, record)),
    confirmEvidence: (targetId, key) => {
      // Said as the comments and the review say it: the app holds no account, and a name it wrote itself
      // ('You') would read as someone else's when the file is opened elsewhere.
      const by = useUi.getState().author.trim() || 'Someone'
      change((model, packs) => {
        const node = model.nodes.find((candidate) => candidate.id === targetId)
        const fallback = node && (isServiceSetting(packs, node.type, key) || isUnknownSetting(packs, node, key)) ? defaultsOfNode(packs, node.type)[key] : undefined
        return confirmValue(model, targetId, key, by, new Date().toISOString(), fallback)
      })
    },
    setConcerns: (block, items) => change(model => {
      const concerns = cleanConcerns(items, [])
      const update = <T extends { concerns?: Concern[] }>(target: T): T => {
        const next = { ...target }
        if (concerns) next.concerns = concerns
        else delete next.concerns
        return next
      }
      return block === null ? update(model) : { ...model, nodes: model.nodes.map(node => node.id === block ? update(node) : node) }
    }),
    setDiagramAbout: (patch) => change((model) => ops.setDiagramAbout(model, patch)),
    setResponsibilities: (list) => change((model) => setResponsibilities(model, list)),
    setOverviewWords: (meta) => change((model) => overview.setOverviewMeta(model, meta)),
    markChecked: (by, at = calendarToday()) =>
      change((model) => {
        const who = by.trim()
        if (who === '') return model
        // The baseline is what the drawing means as it is reviewed (roadmap #173): changes after this are said against it.
        return { ...model, checked: { by: who, at }, reviewBaseline: { at, by: who, snapshot: structuralSnapshot(model) } }
      }),
    setRuleEnabled: (ruleId, on) =>
      change((model) => {
        const current = new Set(model.enabledRules ?? [])
        if (on) current.add(ruleId)
        else current.delete(ruleId)
        const nextList = [...current]
        if (nextList.length === 0) {
          const { enabledRules: _gone, ...rest } = model
          return rest
        }
        return { ...model, enabledRules: nextList }
      }),
    setReadinessProfile: (on) =>
      change((model) => {
        const nextList = withReadinessProfile(model.enabledRules, on)
        if (nextList.length === 0) {
          const { enabledRules: _gone, ...rest } = model
          return rest
        }
        return { ...model, enabledRules: nextList }
      }),
    addDecision: (target, input) => change((model) => decisions.addDecision(model, target, input)),
    supersedeDecision: (oldId, input) => change((model) => decisions.supersedeDecision(model, oldId, input)),
    bindDecision: (binding, replaces) =>
      change((model) => decisionBindingEdits.bindDecision(replaces === undefined ? model : decisionBindingEdits.unbindDecision(model, replaces), binding)),
    unbindDecision: (decisionId) => change((model) => decisionBindingEdits.unbindDecision(model, decisionId)),
    removeBindingRecord: (at) => change((model) => decisionBindingEdits.removeBindingRecord(model, at)),
    addExternalLink: (target, link) => change((model) => externalLinks.addExternalLink(model, target, link)),
    removeExternalLink: (target, url) => change((model) => externalLinks.removeExternalLink(model, target, url)),
    setLinkedSystem: (block, link, target) => change((model) => setLinkedSystem(model, block, link, target)),
  }
}
