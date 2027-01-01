import type { Model } from '../model/types.ts'
import type { ViolatedBinding } from '../io/askScope.ts'

/*
 * What the Ask says to the person before they send: what they picked, the decisions recorded
 * about it, the binding a picked connection violates, and what the client receives. The words
 * mirror what the command puts in the prompt (cli/src/link/askPrompt.ts), so the person is told
 * what leaves the page.
 */

/** The name each block goes by on the drawing, by id: its own name, or the id when no block has it. */
function namesOf(model: Model): (id: string) => string {
  const names = new Map(model.nodes.map((node) => [node.id, node.name]))
  return (id) => names.get(id) ?? id
}

/** What the person picked, as words: each connection by what it joins, each block by its name. */
export function askedAbout(model: Model, selection: { nodes: string[]; edges: string[] }): string[] {
  const name = namesOf(model)
  const edges = model.edges.filter((edge) => selection.edges.includes(edge.id)).map((edge) => `${name(edge.from)} → ${name(edge.to)}`)
  const nodes = model.nodes.filter((node) => selection.nodes.includes(node.id)).map((node) => node.name)
  return [...nodes, ...edges]
}

/** Each violated binding as the person reads it: the decision, the one permitted caller and the picked connection, by the names on the drawing and then by the ids that travel. */
export function violatedAbout(model: Model, violated: readonly ViolatedBinding[]): string[] {
  const name = namesOf(model)
  return violated.map((one) => `Decision ${one.decisionId}: only ${name(one.serviceId)} (${one.serviceId}) may reach ${name(one.databaseId)} (${one.databaseId}) directly; this connection is ${name(one.callerId)} (${one.callerId}) → ${name(one.databaseId)}`)
}

/** What the client receives from the page, in the prompt the command builds. */
export const WHAT_THE_CLIENT_RECEIVES = 'Your question, the selected blocks and connections with their names, types, properties and notes, the connections of a selected block, the names of the blocks they join, uncertainty labels, applicable decisions, and, for a picked connection that contradicts a decision, the decision, database, service, caller and connection ids. Investigation notes and sources are omitted from the prompt.'

/** What came of a turn, in a line, for the states that carry no answer of their own. */
export function outcomeOf(state: 'proposed' | 'refused' | 'error' | 'stale' | 'timed-out' | 'cancelled', client: string): string {
  switch (state) {
    case 'proposed':
      return `${client} proposed a change. Review it under the diagram.`
    case 'refused':
      return `${client} declined to answer.`
    case 'error':
      return `${client} did not finish.`
    case 'stale':
      return `The diagram changed since you asked ${client}.`
    case 'timed-out':
      return `${client} took longer than allowed and was ended.`
    default:
      return 'You stopped this question.'
  }
}
