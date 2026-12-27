import { isDeploymentFinding } from '../packs/core/deployment.ts'
import { mergeFindings, presentationKey, runRules } from '../rules/engine.ts'
import { findingKey } from '../rules/types.ts'
import { fileIdOf, useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { findingIn, FINDING_UNREADABLE, type FindingAddress } from './findingAddress.ts'

// Load the parser and rules only after a link with finding fields opens.
export async function landFromLink(hash: string, version: number | undefined, imported: readonly string[]): Promise<void> {
  const finding = findingIn(hash)
  if (!finding || finding === 'malformed' || version === undefined) {
    useUi.getState().toast('info', FINDING_UNREADABLE)
    return
  }
  await landOnFinding(finding, version, imported)
}

const NOT_IN_VERSION = 'That diagram is not in the version the link opened, so its question cannot be shown.'

/** What is said where the version does not ask the finding: that, and what became of what it was about. */
function notAskedWords(version: number, target: 'block' | 'connection' | null): string {
  const notAsked = `Version ${version} does not ask that question`
  if (target === 'block') return `${notAsked}. The block it was about is selected.`
  if (target === 'connection') return `${notAsked}. The connection it was about is selected.`
  return `${notAsked}, and the block or connection it was about is not in it either.`
}

/**
 * Lands the version `version` that a finding link opened at the finding it names, as `landAt` lands a block: the diagram the
 * finding is in is opened, what the finding is about is selected, and the review opens on the card asking it, wherever it
 * stands. Only a diagram of `imported`, the diagrams the opening just made, is reached: one is found by the id the version
 * gave it, and an id the version does not have reaches nothing, though a diagram kept in this browser carries it or a copy
 * of an earlier opening does. A version of one diagram is the one that opened. Where the version does not ask that question,
 * that is said, and the review opens anyway with the target selected where the version has it. Nothing stands in for the
 * finding: no other card, no other version. Says so, and lands on nothing, where the diagram is not of the import.
 */
export async function landOnFinding(here: FindingAddress, version: number, imported: readonly string[]): Promise<void> {
  const id = here.diagram === null ? useDiagrams.getState().id : imported.find((one) => fileIdOf(one) === here.diagram)
  if (id === undefined || !imported.includes(id)) {
    useUi.getState().toast('info', NOT_IN_VERSION)
    return
  }
  if (id !== useDiagrams.getState().id) await useDiagrams.getState().open(id, { history: 'replace' })
  const ui = useUi.getState()
  const { model, packs } = useDiagram.getState()
  const node = model.nodes.find((one) => one.id === here.target)
  const edge = node === undefined ? model.edges.find((one) => one.id === here.target) : undefined
  const nameOf = (id: string) => model.nodes.find((one) => one.id === id)?.name ?? id
  const asksIt = (finding: { ruleId: string; targetId: string }) => finding.ruleId === here.rule && finding.targetId === here.target
  const asked = mergeFindings(runRules(model, packs, { includeDismissed: true })).find((card) => card.findings.some(asksIt))
  if (node !== undefined) ui.select({ nodes: [here.target] }, { keepTab: true, fromReview: true })
  else if (edge !== undefined) ui.select({ edges: [here.target] }, { keepTab: true, fromReview: true })
  ui.showReview()
  useUi.setState({ reviewScope: 'diagram' })
  if (asked === undefined) {
    ui.toast('info', notAskedWords(version, node !== undefined ? 'block' : edge !== undefined ? 'connection' : null))
    return
  }
  const key = presentationKey(asked)
  const finding = asked.findings.find(asksIt)!
  useUi.setState({
    reviewOpen: ui.reviewOpen.includes(key) ? ui.reviewOpen : [...ui.reviewOpen, key],
    reviewDeploymentOpen: ui.reviewDeploymentOpen || isDeploymentFinding(finding),
    // The review lands on this card once it is drawn, in the section it stands in; the mark says which row of a card about several things.
    reviewReturn: { key, question: asked.question, followed: { key: findingKey(finding), about: edge === undefined ? nameOf(here.target) : `${nameOf(edge.from)} → ${nameOf(edge.to)}` }, order: [] },
    reviewFocus: { target: here.target, keys: [key], byKeys: false, at: Date.now() },
  })
}
