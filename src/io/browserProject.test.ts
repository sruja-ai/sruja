import { expect, it, vi } from 'vitest'
import { createRegistry } from '../packs/registry.ts'
import { browserProject } from './browserProject.ts'

const link = { diagram: 'root', block: 'api', document: './services/api.json', documentId: 'api', diagramId: 'root' }
const drawing = (documentId: string) => ({
  version: 1, documentId, nodes: [{ id: 'api', name: 'Service', type: 'service', props: {} }], edges: [],
})
function file(path: string, data: unknown) {
  const file = new File([JSON.stringify(data)], path.split('/').at(-1)!)
  Object.defineProperty(file, 'webkitRelativePath', { value: path.includes('/') ? path : '' })
  return file
}

it('only reads selected JSON documents on demand and shares a pending read', async () => {
  const system = file('shop/system.json', { ...drawing('shop'), projectLinks: [link] })
  const child = file('shop/services/api.json', drawing('api'))
  const read = vi.spyOn(child, 'arrayBuffer')
  const project = browserProject([child, system, file('shop/notes.txt', 'ignore')], createRegistry([]))
  expect(project.entries).toEqual(['system.json', 'services/api.json'])
  const source = await project.open('system.json')
  expect(read).not.toHaveBeenCalled()
  const [first, second] = await Promise.all([project.follow(source, link), project.follow(source, link)])
  expect(first.target).toBe(second.target)
  expect(read).toHaveBeenCalledTimes(1)
})

it('does not substitute a similarly named file or reuse a previous selection', async () => {
  const root = file('shop/system.json', { ...drawing('shop'), projectLinks: [link] })
  const registry = createRegistry([])
  const project = browserProject([root, file('shop/other/api.json', drawing('api'))], registry)
  const source = await project.open('system.json')
  await expect(project.follow(source, link)).rejects.toThrow(/services\/api.json/)
  const next = browserProject([file('system.json', drawing('other'))], registry)
  expect((await next.open('system.json')).documentId).toBe('other')
})

it('refuses ambiguous or unsafe file names and empty selections', () => {
  const registry = createRegistry([])
  expect(() => browserProject([file('a.json', {}), file('a.json', {})], registry)).toThrow(/same path/)
  expect(() => browserProject([file('shop/../file.json', {})], registry)).toThrow(/path/)
  expect(() => browserProject([file('notes.md', {})], registry)).toThrow(/JSON/)
})

it('supports retry after a read error, refuses oversized files before reading and validates bundle limits', async () => {
  const entry = file('index.json', drawing('home'))
  vi.spyOn(entry, 'arrayBuffer').mockRejectedValueOnce(new Error('permission lost'))
  const big = file('large.json', {})
  Object.defineProperty(big, 'size', { value: 5 * 1024 * 1024 + 1 })
  const read = vi.spyOn(big, 'arrayBuffer')
  const bundle = file('many.json', { documentId: 'many', diagrams: Array(101).fill({}) })
  const project = browserProject([entry, big, bundle], createRegistry([]))
  await expect(project.open('index.json')).rejects.toThrow(/index.json/)
  expect((await project.open('index.json')).documentId).toBe('home')
  await expect(project.open('large.json')).rejects.toThrow(/5 MiB/)
  expect(read).not.toHaveBeenCalled()
  await expect(project.open('many.json')).rejects.toThrow(/100 diagrams/)
})

it('stops at the shared read budget without touching the next file', async () => {
  const documents = Array.from({ length: 6 }, (_, i) => file(i + '.json', drawing('doc-' + i)))
  for (const item of documents) Object.defineProperty(item, 'size', { value: 5 * 1024 * 1024 })
  const read = vi.spyOn(documents[5]!, 'arrayBuffer')
  const project = browserProject(documents, createRegistry([]))
  for (let i = 0; i < 5; i++) await project.open(i + '.json')
  await expect(project.open('5.json')).rejects.toThrow(/limit/)
  expect(read).not.toHaveBeenCalled()
})

it('adds a relative link to the selected diagram and keeps the owning document identity', async () => {
  const source = file('shop/views/home.json', drawing('home'))
  const child = file('shop/domain/api.json', drawing('api'))
  const project = browserProject([source, child], createRegistry([]))
  const home = await project.open('views/home.json')
  const draft = await project.revise(home, 'root', 'api', 'domain/api.json', 'root')
  const revised = JSON.parse(draft)
  expect(revised).toEqual({ ...drawing('home'), projectLinks: [{ ...link, document: '../domain/api.json' }] })
  const reopened = browserProject([file('shop/views/home.json', revised), child], createRegistry([]))
  expect((await reopened.follow(await reopened.open(home.path), revised.projectLinks[0])).target.documentId).toBe('api')
  expect(home.links).toEqual([])
  await expect(project.revise(home, 'root', 'api', home.path, 'root')).rejects.toThrow(/another file/)
  await expect(project.revise(home, 'root', 'api', 'domain/api.json', 'missing')).rejects.toThrow(/diagram/)
  await expect(project.revise(home, 'root', 'unknown', 'domain/api.json', 'root')).rejects.toThrow(/block/)
})

it('repairs a moved target without reserializing unrelated values or silently changing IDs', async () => {
  const original = JSON.stringify({ ...drawing('home'), projectLinks: [{ ...link, extension: 'keep' }] })
    .replace('{"version"', '{"extra":{"projectLinks":[],"n":9007199254740993}, "version"')
  const source = new File([original], 'system.json')
  const project = browserProject([source, file('new.json', drawing('api')), file('wrong.json', drawing('wrong'))], createRegistry([]))
  const home = await project.open('system.json')
  await expect(project.revise(home, 'root', 'api', 'wrong.json', 'root')).rejects.toThrow(/documentId/)
  expect(await project.revise(home, 'root', 'api', 'new.json', 'root')).toBe(original.replace(link.document, './new.json'))
  vi.spyOn(source, 'arrayBuffer').mockResolvedValue(new TextEncoder().encode(original + ' ').buffer)
  await expect(project.revise(home, 'root', 'api', 'new.json', 'root')).rejects.toThrow(/changed/)
})

it('refuses unrepresentable source IDs and ambiguous targets even when the first target was cached', async () => {
  const bad = drawing('bad')
  bad.nodes[0]!.id = 'ok\n'
  const project = browserProject([file('bad.json', bad), file('home.json', drawing('home')),
    file('a.json', drawing('api')), file('b.json', drawing('api'))], createRegistry([]))
  const home = await project.open('home.json')
  const other = await project.open('bad.json')
  await expect(project.revise(other, 'root', 'ok\n', 'a.json', 'root')).rejects.toThrow(/block ID/)
  const cached = await project.open('a.json')
  await expect(project.open('b.json')).rejects.toThrow(/duplicate/)
  await expect(project.revise(home, 'root', 'api', 'a.json', 'root')).rejects.toThrow(/duplicate/)
  await expect(project.revise(cached, 'root', 'api', 'home.json', 'root')).rejects.toThrow(/duplicate/)
})
