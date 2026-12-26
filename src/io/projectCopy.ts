import { isRef } from '../model/standIn.ts'
import type { Step } from '../model/types.ts'
import { reidentified, storedDiagram } from './diagrams.ts'
import { bundleText } from './importExport.ts'
import type { ProjectDocument, projectResolver } from './projectLinks.ts'
import { MAX_RESOURCE_FILE_BYTES } from './resources/resourceFile.ts'
import type { DiagramParent, StoredDiagram } from './storage.ts'
import { treeProblems, uniqueNameInSystem } from './systems.ts'

type Item = { source: ProjectDocument; local: string; id: string; parent: DiagramParent | null; depth: number }

/** Make one private, portable system. The first incoming edge supplies its parent tree.
 * Other edges, including cycles, point at the same copy without duplicating the target. */
export async function projectCopy(project: ReturnType<typeof projectResolver>, start: ProjectDocument, entry: string) {
  const queue: Item[] = []
  const ids = new Map<ProjectDocument, Map<string, string>>()
  const targets = new Map<string, Map<string, string>>()
  const diagrams: StoredDiagram[] = []
  let links = 0
  function add(source: ProjectDocument, local: string, parent: DiagramParent | null, depth: number) {
    const map = ids.get(source) ?? new Map<string, string>()
    const previous = map.get(local)
    if (previous) return previous
    if (!source.diagrams.has(local)) throw Error(source.path + ' has no diagram ' + local)
    if (depth > 32 || queue.length >= 100) throw Error('A copy can contain up to 100 diagrams and 32 levels.')
    const id = 'copy-' + (queue.length + 1)
    map.set(local, id)
    ids.set(source, map)
    queue.push({ source, local, id, parent, depth })
    return id
  }
  const root = add(start, entry, null, 1)
  for (const { source, local, id, depth } of queue) {
    const diagram = source.diagrams.get(local)!
    const external = new Map(source.links.filter(link => link.diagram === local).map(link => [link.block, link]))
    const opens = new Map<string, string>()
    targets.set(id, opens)
    for (const node of diagram.model.nodes) {
      const at = { diagramId: id, blockId: node.id }
      const link = external.get(node.id)
      links += Number(!!link || !!node.opens) + (node.views?.length ?? 0)
      if (links > 1000) throw Error('A copy can contain up to 1,000 links.')
      if (link) {
        try {
          const target = await project.follow(source, link)
          opens.set(node.id, add(target.target, target.diagram.id, at, depth + 1))
        } catch (error) {
          throw Error(`${source.path}#${local}/${node.id} → ${link.document}: ${error instanceof Error ? error.message : String(error)}`)
        }
      }
      if (node.opens !== undefined) add(source, node.opens, at, depth + 1)
      for (const view of node.views ?? []) add(source, view.diagram, at, depth + 1)
    }
    for (const child of source.diagrams.values()) {
      if (child.parent?.diagramId === local) add(source, child.id, { ...child.parent, diagramId: id }, depth + 1)
    }
  }

  // Resolve cross-diagram references only once all reachable local IDs are known.
  for (const { source, local, id, parent } of queue) {
    const diagram = source.diagrams.get(local)!
    const opens = targets.get(id)!
    const map = ids.get(source)!
    function requireLocal(ref: string) {
      if (!map.has(ref)) throw Error(`${source.path}#${local} refers to ${ref} outside the copy. Link the diagram first.`)
    }
    function checkStep(step: Step) {
      if (step.diagram !== undefined) requireLocal(step.diagram)
      step.parallel?.forEach(checkStep)
    }
    for (const node of diagram.model.nodes) if (isRef(node.standIn)) requireLocal(node.standIn.diagram)
    for (const journey of diagram.model.overview?.journeys ?? []) requireLocal(journey.diagram)
    for (const flow of diagram.model.flows ?? []) flow.steps.forEach(checkStep)
    const name = diagram.name || (parent ? diagrams.find(d => d.id === parent.diagramId)?.model.nodes.find(n => n.id === parent.blockId)?.name : 'Project overview') || 'Diagram'
    const copy = storedDiagram(diagram.model, null, { id: local, name: uniqueNameInSystem(name, diagrams.map(item => item.name)), systemId: 'project' })
    const [mapped] = reidentified([copy], map)
    const model = { ...mapped!.model }
    Reflect.deleteProperty(model, 'documentId')
    Reflect.deleteProperty(model, 'projectLinks')
    model.nodes = model.nodes.map(node => opens.has(node.id) ? { ...node, opens: opens.get(node.id)! } : node)
    diagrams.push({ ...mapped!, model, parent })
  }

  // The editor opens a primary child by parent, so a second route to an already
  // attached diagram needs a named view to stay reachable from the canvas.
  const parents = new Map(diagrams.map(item => [item.id, item.parent]))
  for (const diagram of diagrams) {
    diagram.model.nodes = diagram.model.nodes.map(node => {
      if (!node.opens || node.standIn) return node
      const parent = parents.get(node.opens)
      if (parent?.diagramId === diagram.id && parent.blockId === node.id) return node
      if (node.views?.some(view => view.diagram === node.opens)) return node
      return { ...node, views: [...(node.views ?? []), { label: 'Linked diagram', diagram: node.opens }] }
    })
  }
  const now = new Date().toISOString()
  const system = { id: 'project', rootDiagramId: root, name: diagrams[0]!.name, createdAt: now, updatedAt: now }
  const [problem] = treeProblems({ version: 3, prefs: {}, open: root, diagrams, systems: { project: system } })
  if (problem) throw Error(problem.detail)
  // Keep identity even if the only link leads back to the starting diagram.
  const text = bundleText(diagrams, [system], { keepSystem: true })
  if (new TextEncoder().encode(text).length > MAX_RESOURCE_FILE_BYTES) throw Error('The copy exceeds 5 MiB. Start from a smaller diagram.')
  return { text, files: Array.from(ids.keys(), source => source.path), count: diagrams.length }
}
