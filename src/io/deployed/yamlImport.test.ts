import { describe, expect, it } from 'vitest'
import { readDeployedFile } from './readDeployed.ts'
import { parseYaml, parseYamlDocuments } from './yaml.ts'

describe('YAML used in deployment files', () => {
  it('preserves quoted keys, escaped quotes and URL fragments while removing trailing comments', () => {
    const input = String.raw`annotations:
  "example.org/status: message": "job \"ready\" #2" # a comment
  'example.org/title: short': 'status #2'
  docs: https://intranet/docs#deploy
  checkpoint: "001"
  retries: 2
  offset: -1.5`
    expect(parseYaml(input)).toEqual({ annotations: {
      'example.org/status: message': 'job "ready" #2', 'example.org/title: short': 'status #2',
      docs: 'https://intranet/docs#deploy', checkpoint: '001', retries: 2, offset: -1.5,
    } })
  })

  it('handles nested inline containers and command arguments with commas and quotes', () => {
    const command = String.raw`["sh", "-c", "printf \"a,b\""]`
    expect(parseYaml(command)).toEqual(['sh', '-c', 'printf "a,b"'])
    const config = '{labels: {app: web, tier: public}, ports: [80, 443], enabled: true, debug: false, extras: {}, flags: []}'
    expect(parseYaml(config)).toEqual({
      labels: { app: 'web', tier: 'public' }, ports: [80, 443], enabled: true, debug: false, extras: {}, flags: [],
    })
  })

  it('keeps anchors local to each document with CRLF and explicit document ends', () => {
    const input = ['---', 'name: &app orders', 'label: *app', '...', '---', 'label: *app', '...', '--- standalone', '...']
    expect(parseYamlDocuments(input.join('\r\n'))).toEqual([{ name: 'orders', label: 'orders' }, { label: null }, 'standalone'])
    expect(parseYamlDocuments('# comment only\n---\n...')).toEqual([])
  })

  it('reads literal commands in sequences and stops at the next mapping key', () => {
    const input = `containers:
-
  name: api
  args:
    - |
      echo starting
      exec api
  env:
    - name: MODE
      value: active
config: |
  port: 8080
  logging: enabled
restart: always`
    expect(parseYaml(input)).toEqual({
      containers: [{ name: 'api', args: ['echo starting\nexec api'], env: [{ name: 'MODE', value: 'active' }] }],
      config: 'port: 8080\nlogging: enabled', restart: 'always',
    })
  })

  it('distinguishes empty fields and omitted list entries from quoted text', () => {
    expect(parseYaml('empty:\nvalues:\n  -\n  - ~\n  - null\n  - "null"\n  - false')).toEqual({
      empty: null, values: [null, null, null, 'null', false],
    })
  })
})

describe('local deployment format detection', () => {
  it('expands Compose defaults and aliases, applies overrides and reports missing dependencies', () => {
    const input = `x-common: &default
  image: redis:7-alpine
  deploy: {replicas: 2}
x-db: &db postgres:16
services:
  primary:
    <<: *default
  reader:
    <<: *default
    image: *db
    scale: 3
    depends_on: [primary, external]`
    const result = readDeployedFile(input)
    if (!result.ok) throw new Error(result.error)
    expect(result.source).toBe('compose')
    const primary = result.model.nodes.find(n => n.name === 'primary')
    const reader = result.model.nodes.find(n => n.name === 'reader')
    expect(primary).toMatchObject({ type: 'cache', props: { instances: 2 } })
    expect(reader).toMatchObject({ type: 'database', props: { replicas: 3 } })
    expect(result.model.edges).toEqual([expect.objectContaining({ from: reader?.id, to: primary?.id })])
    expect(result.warnings).toEqual([expect.stringContaining('external')])
  })

  it('recognises a Kubernetes stream with inline documents and no filename hint', () => {
    const stream = `--- {apiVersion: batch/v1, kind: Job, metadata: {name: backfill}}
...
--- {apiVersion: batch/v1, kind: CronJob, metadata: {name: nightly}}
...`
    const result = readDeployedFile(stream)
    if (!result.ok) throw new Error(result.error)
    expect(result.source).toBe('kubernetes')
    expect(result.model.nodes.map(n => [n.name, n.type])).toEqual([['backfill', 'job'], ['nightly', 'job']])
  })

  it('links an Ingress to a same-name service workload and warns when a backend is absent', () => {
    const input = `apiVersion: networking.k8s.io/v1
kind: Ingress
metadata: {name: gateway}
spec:
  defaultBackend: {service: {name: landing, port: {number: 80}}}
  rules:
    - http:
        paths:
          - path: /api
            pathType: Prefix
            backend: {service: {name: orders, port: {number: 80}}}
          - path: /other
            pathType: Prefix
            backend: {service: {name: missing, port: {number: 80}}}
---
apiVersion: v1
kind: Service
metadata: {name: orders}
spec: {selector: {app: orders}}
---
apiVersion: apps/v1
kind: Deployment
metadata: {name: orders}
spec:
  template:
    metadata: {labels: {app: orders}}
---
apiVersion: apps/v1
kind: Deployment
metadata: {name: landing}`
    const result = readDeployedFile(input)
    if (!result.ok) throw new Error(result.error)
    const names = new Map(result.model.nodes.map(n => [n.id, n.name]))
    expect(names.size).toBe(3)
    const routes = result.model.edges.map(e => [names.get(e.from), names.get(e.to)])
    expect(routes).toHaveLength(2)
    expect(routes).toContainEqual(['gateway', 'landing'])
    expect(routes).toContainEqual(['gateway', 'orders'])
    expect(result.warnings).toEqual([expect.stringContaining('missing')])
  })

  it('accepts equivalent JSON arrays and Kubernetes List exports', () => {
    const items = [{ apiVersion: 'apps/v1', kind: 'DaemonSet', metadata: { name: 'metrics' } }]
    const list = readDeployedFile(JSON.stringify({ apiVersion: 'v1', kind: 'List', items }))
    const array = readDeployedFile(JSON.stringify(items))
    expect(list).toMatchObject({ ok: true, source: 'kubernetes', model: { nodes: [{ name: 'metrics' }] } })
    expect(array).toEqual(list)
  })

  it.each([
    ['# no services', 'compose.yaml', /does not look like/i],
    ['services: []', 'compose.yaml', /services/i],
    ['services: {}', 'compose.yaml', /no services/i],
    ['---\nmetadata: {}', 'manifest.yaml', /could not recognise/i],
    ['{"unexpected":', 'plan.json', /could not recognise/i],
  ])('declines %s instead of returning an empty diagram', (input, filename, reason) => {
    expect(readDeployedFile(input, filename)).toMatchObject({ ok: false, error: expect.stringMatching(reason) })
  })
})
