import type { Decision, Model } from '../model/types.ts'

/*
 * What the Ask says to the person before they send: what they picked, the decisions recorded
 * about it, and what the client receives. The words mirror what the command puts in the prompt
 * (cli/src/link/askPrompt.ts), so the person is told what leaves the page.
 */

/** What the person picked, as words: each connection by what it joins, each block by its name. */
export function askedAbout(model: Model, selection: { nodes: string[]; edges: string[] }): string[] {
  const nameOf = (id: string) => model.nodes.find((node) => node.id === id)?.name ?? id
  const edges = model.edges.filter((edge) => selection.edges.includes(edge.id)).map((edge) => `${nameOf(edge.from)} → ${nameOf(edge.to)}`)
  const nodes = model.nodes.filter((node) => selection.nodes.includes(node.id)).map((node) => node.name)
  return [...nodes, ...edges]
}

/** The decisions recorded about what the person picked, and about the connections of a block they picked. */
export function decisionsAbout(model: Model, selection: { nodes: string[]; edges: string[] }): Decision[] {
  const joined = model.edges.filter((edge) => selection.edges.includes(edge.id) || selection.nodes.includes(edge.from) || selection.nodes.includes(edge.to))
  const about = new Set([...selection.nodes, ...joined.map((edge) => edge.id)])
  return (model.decisions ?? []).filter((decision) => about.has(decision.target))
}

/** What the client receives from the page, in the prompt the command builds. */
export const WHAT_THE_CLIENT_RECEIVES = 'Your question, the selected blocks and connections with their names, types, properties and notes, the connections of a selected block, the names of the blocks they join, and the decisions recorded about them.'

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
      return `The diagram changed while ${client} was thinking.`
    case 'timed-out':
      return `${client} took longer than allowed and was ended.`
    default:
      return 'You stopped this question.'
  }
}
