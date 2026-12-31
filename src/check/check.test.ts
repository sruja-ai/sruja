import { afterEach, expect, it, vi } from 'vitest'
import sample from '../io/deployed/samples/compose-nginx-flask-mongo.yaml?raw'
import { analyze } from './analyze.ts'
import { finding, summary } from './finding.ts'
import { CheckError, fileLimit, githubTarget, localFile, lookup } from './github.ts'

afterEach(() => vi.unstubAllGlobals())

it('follows the whole path to mongo without inferring a runtime call', () => {
  const result = analyze(sample, false)!
  expect(result.targets[0]?.paths[0]?.steps.map(step => step.name)).toEqual(['web', 'backend', 'mongo'])
  expect(result.model.edges.map(edge => [edge.label, edge.props.interaction])).toEqual([
    ['depends_on', 'unspecified'], ['depends_on', 'unspecified'],
  ])
  expect(summary(['depends_on', 'depends_on'])).toContain('Runtime behavior is unknown')
})

it('separates voting seed, non-required dependencies and health gates', () => {
  const result = analyze(`services:
  seed:
    profiles: ["seed"]
    depends_on: [vote]
  vote:
    depends_on:
      redis:
        condition: service_healthy
      db:
        required: false
  db: {}
  redis: {}`, false)!
  expect(result.optional).toEqual(['seed', 'vote → db'])
  expect(result.targets.map(t => t.name)).toEqual(['redis', 'vote', 'db'])
  expect(result.model.edges.map(e => e.label)).toEqual(['depends_on · healthy'])
  expect(finding(['depends_on · healthy']).next).toContain('timeout')
})

it('retains both Immich dependencies without inventing a machine learning connection', () => {
  const result = analyze(`services:
  immich-server:
    depends_on: [redis, database]
  immich-machine-learning: {}
  redis: {}
  database: {}`, false)!
  expect(result.targets.map(t => [t.name, t.paths.length])).toEqual([
    ['redis', 1], ['database', 1], ['immich-server', 0], ['immich-machine-learning', 0],
  ])
})

it('keeps environment values out of the model and names out of the shared text', () => {
  const result = analyze(`services:
  frontend:
    environment:
      DB_HOST: datastore
      COMMENT: private-marker
  datastore: {}`, true)!
  expect(result.model.edges[0]?.label).toBe('environment address')
  expect(JSON.stringify(result)).not.toContain('private-marker')
  expect(summary(result.model.edges.map(edge => edge.label!))).not.toMatch(/frontend|datastore|private-marker/)
})

it('accepts local Kubernetes YAML and handles missing evidence', () => {
  const yaml = 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: worker'
  expect(analyze(yaml, true)?.targets[0]?.paths).toEqual([])
  expect(analyze(yaml, false)).toBeNull()
  expect(analyze('services:\n  bad: text', true)).toBeNull()
  expect(analyze('services:\n  job:\n    profiles: [batch]', true)).toBeNull()
})

it('refuses oversized local files before reading', async () => {
  await expect(localFile(new File(['a'.repeat(fileLimit + 1)], 'large.yaml'))).rejects.toThrow(/smaller/)
})

it.each(['https://other.example/a/b', 'http://github.com/a/b', 'https://user@github.com/a/b',
  'https://github.com/a/b?token=invalid', 'github.com/a/b/blob/main/../file.yml',
  'github.com/a/b/blob/main/%2f.yml', 'github.com/a/b/blob/main/run.sh', 'github.com/a/b/tree/main/#frag',
])('rejects %s before network access', async input => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  await expect(lookup(input, AbortSignal.timeout(500))).rejects.toThrow(CheckError)
  expect(fetch).not.toHaveBeenCalled()
})

it('accepts raw public links and never uses the supplied host for fetching', () => {
  expect(githubTarget('https://raw.githubusercontent.com/org/project/main/test.yaml')).toEqual({
    repo: 'org/project', ref: 'main', path: 'test.yaml', file: true,
  })
})

it('bounds discovery to the root, docker directory and one recognized file', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json([{ type: 'dir', name: 'docker' }]))
    .mockResolvedValueOnce(Response.json([{ type: 'file', name: 'docker-compose.yml', url: 'https://other.example' }]))
    .mockResolvedValueOnce(Response.json({ type: 'file', encoding: 'base64', content: btoa('test'), size: 4 }))
  vi.stubGlobal('fetch', fetch)
  const signal = AbortSignal.timeout(12000)
  expect(await lookup('immich-app/immich', signal)).toMatchObject({ text: 'test' })
  expect(fetch.mock.calls.map(([url]) => String(url))).toEqual(['', '/docker', '/docker/docker-compose.yml']
    .map(path => 'https://api.github.com/repos/immich-app/immich/contents' + path))
  for (const [, options] of fetch.mock.calls) expect(options).toMatchObject({ signal, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' })
})

it('offers explicit folder selection instead of crawling a monorepo', async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json([{ type: 'dir', name: 'nginx-flask-mongo' }]))
  vi.stubGlobal('fetch', fetch)
  expect(await lookup('docker/awesome-compose', AbortSignal.timeout(500))).toMatchObject({ folders: ['nginx-flask-mongo'] })
  expect(fetch).toHaveBeenCalledTimes(1)
})

it.each([403, 404, 429, 500, 200])('stops on refusal or oversized response (%i)', async status => {
  const fetch = vi.fn().mockResolvedValue(new Response('a'.repeat(524289), { status }))
  vi.stubGlobal('fetch', fetch)
  await expect(lookup('org/repo', AbortSignal.timeout(500))).rejects.toThrow(CheckError)
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('names the exact readiness gap and carries it into a layered Sruja drawing', async () => {
  const { deploymentDiagram } = await import('./diagram.ts')
  const result = analyze(sample, false)!
  for (const portrait of [false, true]) {
    const model = await deploymentDiagram(result.model, portrait)
    const positions = model.nodes.map(node => model.layout[node.id]!)
    const centres = positions.map(box => portrait ? box.x + box.w / 2 : box.y + box.h / 2)
    expect(Math.max(...centres) - Math.min(...centres)).toBeLessThan(2)
    const axis = portrait ? 'y' : 'x'
    expect(positions[0]![axis]).toBeLessThan(positions[1]![axis])
    expect(positions[1]![axis]).toBeLessThan(positions[2]![axis])
    expect(model.nodes[1]?.notes).toContain('backend waits for mongo')
    expect(model.nodes[1]?.notes).toContain('service_healthy')
  }
})

it('flags shared dependencies and explicit single instances without assuming missing counts', async () => {
  const { architectureIssues } = await import('./finding.ts')
  const result = analyze('services:\n  a:\n    depends_on: [db]\n  b:\n    depends_on: [db]\n  db:\n    image: postgres\n    scale: 1', true)!
  expect(architectureIssues(result.model).map(i => i.title)).toEqual(['One declared instance', 'Shared dependency'])
})

it('does not route a staging Service to production pods with matching labels', () => {
  const result = analyze(`apiVersion: v1
kind: Service
metadata: {name: entry, namespace: staging}
spec: {selector: {app: api}}
---
apiVersion: apps/v1
kind: Deployment
metadata: {name: api, namespace: production}
spec:
  template:
    metadata: {labels: {app: api}}`, true)!
  expect(result.model.edges).toEqual([])
})

it.each(['{DB_HOST: db}', '[DB_HOST=db]'])('retains independent environment evidence for optional startup with %s', environment => {
  const result = analyze(`services:
  web:
    depends_on:
      db: {required: false}
    environment: ${environment}
  db: {}`, true)!
  expect(result.model.edges.map(e => e.label)).toEqual(['environment address'])
  expect(result.targets[0]?.name).toBe('db')
  expect(result.optional).toEqual([])
})

it('resolves raw refs/heads URLs with a single bounded contents request', async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ type: 'file', encoding: 'base64', content: btoa('test'), size: 4 }))
  vi.stubGlobal('fetch', fetch)
  await lookup('https://raw.githubusercontent.com/org/project/refs/heads/main/docker/compose.yml', AbortSignal.timeout(500))
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(String(fetch.mock.calls[0]![0])).toBe('https://api.github.com/repos/org/project/contents/docker/compose.yml?ref=main')
  expect(() => githubTarget('https://raw.githubusercontent.com/org/project/refs/heads/file.yml')).toThrow(CheckError)
})
