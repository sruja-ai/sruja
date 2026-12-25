import { addExternalLink, cleanExternalLinks, type ExternalLinkTarget } from './externalLinks.ts'
import { sharedModel } from './sharedModel.ts'
import type { ExternalLink, Model } from './types.ts'

type Choice = ExternalLink & { key: string; target: ExternalLinkTarget; place: string }

/** Each attachment needs its own consent, even if the same URL occurs many times. */
export function fileLinks(diagram: string, model: Model): Choice[] {
  const choices: Choice[] = []
  function collect(target: ExternalLinkTarget, place: string, links?: ExternalLink[]) {
    for (const { url, label } of cleanExternalLinks(links) ?? []) {
      const key = JSON.stringify([diagram, target, place, url, label])
      choices.push({ key, target, place, url, label })
    }
  }
  collect({ kind: 'diagram' }, 'Diagram', model.externalLinks)
  const names = new Map(model.nodes.map(node => [node.id, node.name]))
  for (const node of model.nodes) collect({ kind: 'block', id: node.id }, 'Block · ' + (node.name || node.id), node.externalLinks)
  for (const edge of model.edges) {
    collect({ kind: 'connection', id: edge.id }, (names.get(edge.from) || edge.from) + ' → ' + (names.get(edge.to) || edge.to), edge.externalLinks)
  }
  for (const flow of model.flows ?? []) collect({ kind: 'flow', id: flow.id }, 'Flow · ' + (flow.name || flow.id), flow.externalLinks)
  return choices
}

/** Local JSON only. Start with the normal stripped copy and restore only explicitly selected records. */
export function withFileLinks(diagram: string, model: Model, selected: ReadonlySet<string>): Model {
  let copy = sharedModel(model, false)
  for (const choice of fileLinks(diagram, model)) {
    if (selected.has(choice.key)) copy = addExternalLink(copy, choice.target, choice)
  }
  return copy
}

/** Returns every link that can be chosen, with the names to show. An ID is added only where two places would read the same. */
export function fileChoices(bundle: readonly { id: string; name: string; model: Model }[]) {
  const names = bundle.map(item => item.name)
  return bundle.flatMap(({ id, name, model }) => {
    const diagram = names.indexOf(name) === names.lastIndexOf(name) ? name : name + ' (' + id + ')'
    const links = fileLinks(id, model)
    return links.map(choice => {
      const { target, place } = choice
      const isShared = links.some(other => other.place === place && other.target.kind !== 'diagram' && target.kind !== 'diagram' && other.target.id !== target.id)
      return { ...choice, diagram, place: isShared && target.kind !== 'diagram' ? `${place} (${target.id})` : place }
    })
  })
}
