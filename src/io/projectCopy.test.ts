import { expect, it } from 'vitest'
import { createRegistry } from '../packs/registry.ts'
import { parseDrawing } from './parseDrawing.ts'
import { projectResolver } from './projectLinks.ts'
import { projectCopy } from './projectCopy.ts'

const registry = createRegistry([])
const block = { id: 'api', name: 'API', type: 'service', props: {} }
const drawing = { version: 1, nodes: [block], edges: [] }
const link = (id: string) => ({ diagram: 'root', block: 'api', document: './' + id + '.json', documentId: id, diagramId: 'root' })

it('opens the example offline with one shared ledger and no project paths', async () => {
  const fixtures = import.meta.glob<string>('../../examples/project-links/**/*.json', { eager: true, query: '?raw', import: 'default' })
  const project = projectResolver(async path => JSON.parse(fixtures['../../examples/project-links/' + path]!), registry)
  const source = await project.open('system.json')
  const before = JSON.stringify(source.diagrams.get('root'))
  const copy = await projectCopy(project, source, 'root')
  expect(copy.files).toHaveLength(4)
  expect(copy.text).not.toMatch(/\.json|projectLinks|documentId/)
  const result = await parseDrawing(copy.text, registry)
  if (!result.ok) throw Error(result.errors.join())
  expect(result.warnings).toEqual([])
  expect(result.others).toHaveLength(3)
  const services = result.model.nodes.map(node => result.others.find(item => item.id === node.opens))
  expect(new Set(services).size).toBe(2)
  const targets = services.map(service => service!.model.nodes.find(node => node.opens)!.opens)
  expect(targets[0]).toBe(targets[1])
  expect(result.others.some(item => item.id === targets[0])).toBe(true)
  expect(JSON.stringify(source.diagrams.get('root'))).toBe(before)
})

it('terminates a cycle and omits unrelated diagrams and their outgoing links', async () => {
  const project = projectResolver(async path => path === 'a.json'
    ? { version: 2, documentId: 'a', diagrams: [{ id: 'root', name: 'Start', model: drawing }, { id: 'private', name: 'Unrelated', model: drawing }],
      projectLinks: [link('b'), { ...link('unread'), diagram: 'private' }] }
    : { ...drawing, documentId: 'b', projectLinks: [link('a')] }, registry)
  const copy = await projectCopy(project, await project.open('a.json'), 'root')
  expect(copy.files).toEqual(['a.json', 'b.json'])
  expect(copy.text).not.toContain('Unrelated')
  const [a,b] = JSON.parse(copy.text).diagrams
  expect(a.model.nodes[0].opens).toBe(b.id)
  expect(b.model.nodes[0].opens).toBe(a.id)
  expect(b.model.nodes[0].views).toContainEqual({ label: "Linked diagram", diagram: a.id })
})

it('refuses an unresolved target with a source and block', async () => {
  const project = projectResolver(async () => ({ ...drawing, documentId: 'a', projectLinks: [link('b')] }), registry)
  await expect(projectCopy(project, await project.open('a.json'), 'root')).rejects.toThrow(/a.json.*api.*b.json/)
})

it('rejects an overview reference that would silently point into a different document', async () => {
  const project = projectResolver(async () => ({ ...drawing, documentId: 'a',
    overview: { journeys: [{ diagram: 'copy-1', flow: 'missing' }] },
  }), registry)
  await expect(projectCopy(project, await project.open('a.json'), 'root')).rejects.toThrow(/copy-1/)
})

it('keeps a parent-only child, its outgoing project link and case-insensitive duplicate names', async () => {
  const project = projectResolver(async path => path === 'a.json' ? {
    version: 2, documentId: 'a', diagrams: [
      { id: 'root', name: 'Overview', model: drawing },
      { id: 'child', name: 'overview', model: drawing, parent: { diagramId: 'root', blockId: 'api' } },
    ], projectLinks: [{ ...link('b'), diagram: 'child' }],
  } : { ...drawing, documentId: 'b' }, registry)
  const copy = await projectCopy(project, await project.open('a.json'), 'root')
  expect(copy.count).toBe(3)
  const result = await parseDrawing(copy.text, registry)
  if (!result.ok) throw Error(result.errors.join())
  expect(result.others[0]?.name.toLowerCase()).not.toBe('overview')
  expect(result.others[0]?.parent?.diagramId).toBe(result.id)
  expect(result.others[0]?.model.nodes[0]?.opens).toBe(result.others[1]?.id)
})

it('keeps the identity of a single diagram linking back to itself', async () => {
  const project = projectResolver(async () => ({ ...drawing, documentId: 'a', projectLinks: [link('a')] }), registry)
  const copy = await projectCopy(project, await project.open('a.json'), 'root')
  const result = await parseDrawing(copy.text, registry)
  if (!result.ok) throw Error(result.errors.join())
  expect(result.systems?.[0]?.rootDiagramId).toBe(result.id)
  expect(result.model.nodes[0]?.opens).toBe(result.id)
})
