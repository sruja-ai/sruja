import type { Model } from '../model/types.ts'
import { mergeFindings, presentationKey } from '../rules/engine.ts'
import type { Finding } from '../rules/types.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import type { Tab } from '../state/uiTabs.ts'
import { useUi } from '../state/ui.ts'
import { WALKTHROUGH_STAGES, useWalkthrough } from '../state/walkthrough.ts'
import type { WalkthroughStage } from '../state/walkthrough.ts'
import type { openFindingProperties } from './reviewFocus.ts'

/*
 * The walkthrough of a first review (#243), without its bar (WalkthroughBar.tsx): what it is about in the sample, which
 * step the open diagram is at, what each step says, and what its buttons do. It changes no review panel: it reads the
 * review's state and calls the actions the panel already has.
 */

/** A step, while another diagram is on screen: the step's button brings the sample back. */
export const WALKTHROUGH_AWAY = 'Another diagram is on screen. The button beside brings the sample back.'

/** The two blocks of the sample whose connection the walkthrough is about, by the names the sample gives them. */
const WALKTHROUGH_FROM = 'Notification service'
const WALKTHROUGH_TO = 'Email provider'
/** The rule that asks the question, and the setting that settles it. */
const QUESTION_RULE = 'core-no-timeout'
const TIMEOUT_FIELD = 'timeoutMs'

/** The connection of the model from Notification service to Email provider; null where the model has none, as another diagram has not. */
export function walkthroughConnection(model: Model): string | null {
  const nameOf = (id: string) => model.nodes.find((node) => node.id === id)?.name
  return model.edges.find((edge) => nameOf(edge.from) === WALKTHROUGH_FROM && nameOf(edge.to) === WALKTHROUGH_TO)?.id ?? null
}

/** How a card names the connection, as the review's cards do: the one block, the arrow, the other. */
export function walkthroughConnectionName(model: Model, connection: string): string {
  const edge = model.edges.find((one) => one.id === connection)
  const nameOf = (id: string | undefined) => model.nodes.find((node) => node.id === id)?.name ?? id ?? ''
  return `${nameOf(edge?.from)} → ${nameOf(edge?.to)}`
}

/** The key the review knows the card of the question about the connection by; null once no question is open about it. */
export function walkthroughQuestion(findings: readonly Finding[], connection: string): string | null {
  const finding = findings.find((one) => one.ruleId === QUESTION_RULE && one.targetId === connection)
  const [question] = finding ? mergeFindings([finding]) : []
  return question ? presentationKey(question) : null
}

/** Whether the connection's call has a timeout: the setting that settles the question. A timeout of 0 says there is none on purpose. */
function hasTimeout(edge: Pick<Model['edges'][number], 'props'> | undefined): boolean {
  return Number(edge?.props.timeoutMs ?? 0) > 0
}

/**
 * The step the open diagram is at, from what is on screen: the question until the connection is selected (what pressing
 * its card does), properties then, the timeout once the connection's properties are on show, and done once the call has a
 * timeout. A question put aside settles nothing, so that alone does not finish it.
 */
export function walkthroughStage(model: Model, selected: { nodes: readonly string[]; edges: readonly string[] }, tab: Tab, connection: string): WalkthroughStage {
  if (hasTimeout(model.edges.find((one) => one.id === connection))) return 'done'
  if (!selected.edges.includes(connection)) return 'question'
  return tab === 'properties' ? 'timeout' : 'properties'
}

/** The step the bar is to show: the furthest of the one reached and the one the diagram is at. */
export function walkthroughStep(reached: number, stage: WalkthroughStage): WalkthroughStage {
  return WALKTHROUGH_STAGES[Math.max(reached, WALKTHROUGH_STAGES.indexOf(stage))]!
}

/**
 * What the bar says at a step. `remaining` is how many questions the sample still asks once the step is done, and null
 * where that is not known, as on another diagram: then the count is left out.
 */
export function walkthroughWords(stage: WalkthroughStage, connection: string, remaining: number | null): string {
  switch (stage) {
    case 'question':
      return `In Review, find the question about ${connection} and press its card: that selects the connection on the canvas.`
    case 'properties':
      return `Press "Open the properties of ${connection}" on the card. Show the question brings the card back.`
    case 'timeout':
      return 'Set Timeout (ms) to 1500. The question leaves the review once the call has a timeout.'
    case 'done':
      return `The question is gone: the call has a timeout now. That is a review: a question, the connection it is about, a change, and the result.${remaining === null ? '' : ` ${remaining} ${remaining === 1 ? 'question remains' : 'questions remain'} in the sample.`}`
  }
}

/**
 * Brings the card of the question into view by the review's own mark, with the keys following to it when they were used.
 * The connection is left to be selected by the person, by pressing the card: that is the step.
 */
export async function showWalkthroughQuestion(byKeys: boolean): Promise<void> {
  const { sampleId } = useWalkthrough.getState()
  if (sampleId !== null && useDiagrams.getState().id !== sampleId) await useDiagrams.getState().open(sampleId)
  const { model, findings } = useDiagram.getState()
  const connection = walkthroughConnection(model)
  const question = connection === null ? null : walkthroughQuestion(findings, connection)
  if (connection === null || question === null) return
  const ui = useUi.getState()
  ui.showReview()
  ui.setReviewFocus({ target: connection, keys: [question], byKeys, at: Date.now() })
}

/** Opens the properties of the connection at its Timeout field, the way the card's own link does once the connection is selected. */
export async function showWalkthroughTimeoutField(byKeys: boolean, openProperties: typeof openFindingProperties): Promise<void> {
  const { sampleId } = useWalkthrough.getState()
  if (sampleId !== null && useDiagrams.getState().id !== sampleId) await useDiagrams.getState().open(sampleId)
  const ui = useUi.getState()
  // The bar is outside the panels: with the panel put away, the field would have nowhere to be shown.
  if (!ui.panelOpen) ui.togglePanel()
  const { model, findings } = useDiagram.getState()
  const connection = walkthroughConnection(model)
  if (connection === null) return
  ui.select({ edges: [connection] }, { keepTab: true })
  const finding = findings.find((one) => one.ruleId === QUESTION_RULE && one.targetId === connection)
  if (finding) openProperties(finding, byKeys)
  else ui.setTab('properties', TIMEOUT_FIELD)
}
