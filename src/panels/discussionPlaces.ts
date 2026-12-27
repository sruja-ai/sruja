import { importDiagram } from '../io/importExport.ts'
import type { FeedbackAnchor, FeedbackTarget } from '../io/linkFeedback.ts'
import { fetchTeamVersion } from '../io/share.ts'
import { withToken } from '../io/withToken.ts'
import { flowsOf, stepsOf } from '../model/flows.ts'
import type { Model } from '../model/types.ts'
import { otherPacksOf } from '../packs/appRegistry.ts'
import { questionKey, questionsAbout, runRules } from '../rules/engine.ts'
import { fileIdOf } from '../state/diagrams.ts'
import type { Selection } from '../state/uiSelection.ts'
import { unreadableVersionWords } from './discussionWords.ts'
import { shareRefusalReason } from '../io/shareRequest.ts'

/** Something a question can be about, in the words of the published version. */
export type AskPlace = { label: string; anchor: FeedbackAnchor; scenarios?: Model }

const WHOLE_LINK: AskPlace = { label: 'The whole link', anchor: { kind: 'link' } }

/**
 * What a question about this version can be about, the closest first: what is selected, the open review questions about
 * it, its diagram, and the whole link.
 * The names come from the version and not from the open copy, where the same id can have become something else. Returns
 * the reason in words where the version cannot be read.
 */
export async function askPlaces(share: string, version: number, openId: string, selected: Selection): Promise<AskPlace[] | string> {
  const reply = await withToken((token) => fetchTeamVersion(share, version, token))
  if (reply === null) return 'Sign in again to ask a question.'
  if (!reply.ok) return reply.reason === 'none' ? `Version ${version} is no longer kept. Open the latest version to ask about it.` : shareRefusalReason(reply.reason, 'open')
  try {
    return await placesIn(reply.value.diagram, version, openId, selected)
  } catch {
    return unreadableVersionWords(version)
  }
}

async function placesIn(published: unknown, version: number, openId: string, selected: Selection): Promise<AskPlace[] | string> {
  const read = await importDiagram(JSON.stringify(published), undefined, { keepExtraBlockTypes: true })
  if (!read.ok) return unreadableVersionWords(version)
  const { id, name, model, others } = read
  const diagrams = [{ id, name, model }, ...others]
  // The owner's own diagram has the published id. A copy has its own, and remembers the published one.
  const here = diagrams.find((one) => one.id === openId) ?? diagrams.find((one) => one.id === fileIdOf(openId)) ?? (id === '' ? diagrams[0] : undefined)
  if (here === undefined) return [WHOLE_LINK]
  // A version of one diagram gives it no id.
  const diagram = here.id || null
  const chosen = selectedPlace(here.model, diagram, selected)
  return [
    ...(chosen ? [chosen, ...(await reviewPlaces(here.model, chosen))] : []),
    ...(diagram === null ? [] : [{ label: `The diagram ${here.name}`, anchor: { kind: 'diagram' as const, diagram } }]),
    ...(flowsOf(here.model).length ? [{
      label: 'A scenario or step',
      scenarios: here.model,
      anchor: diagram === null ? WHOLE_LINK.anchor : { kind: 'diagram' as const, diagram },
    }] : []),
    WHOLE_LINK,
  ]
}

type SelectedPlace = { label: string; anchor: FeedbackTarget & { diagram: string | null } }

/** The one selected block or connection, where the version has it. */
function selectedPlace({ nodes, edges }: Model, diagram: string | null, selected: Selection): SelectedPlace | null {
  if (selected.nodes.length + selected.edges.length !== 1) return null
  const nameOf = (id: string) => nodes.find((node) => node.id === id)?.name
  const [block] = selected.nodes
  if (block !== undefined) {
    const name = nameOf(block)
    return name === undefined ? null : { label: name, anchor: { kind: 'block', diagram, id: block } }
  }
  const edge = edges.find((one) => one.id === selected.edges[0])
  return edge ? { label: `${nameOf(edge.from)} → ${nameOf(edge.to)}`, anchor: { kind: 'connection', diagram, id: edge.id } } : null
}

/** The questions the review of this version asks about the selected block or connection. */
async function reviewPlaces(model: Model, { anchor: { kind, id, diagram } }: SelectedPlace): Promise<AskPlace[]> {
  const findings = runRules(model, await otherPacksOf(model))
  return questionsAbout(findings, id).map((question) => ({
    label: `Review question: ${question.question}`,
    anchor: { kind: 'question', diagram, question: questionKey(question), about: { kind, id } },
  }))
}

/** Require an explicit scenario choice. A step belongs to the selected scenario's playable sequence. */
export function questionAnchor(place: AskPlace, flow: string, step: string): FeedbackAnchor | null {
  const { scenarios, anchor } = place
  if (!scenarios) return anchor
  if (anchor.kind !== 'link' && anchor.kind !== 'diagram') return null
  const match = flowsOf(scenarios).find((one) => one.id === flow)
  if (!flow || !match || (step && !stepsOf(scenarios, match).some((one) => one.id === step))) return null
  return { ...anchor, scenario: step ? { flow, step } : { flow } }
}
