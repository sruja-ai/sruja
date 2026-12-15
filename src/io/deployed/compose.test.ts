import { describe, expect, it } from 'vitest'
import { readCompose } from './compose.ts'
import { readDeployedFile } from './readDeployed.ts'
// A real compose file, vendored from docker/awesome-compose (nginx-flask-mongo, commit 2fee7d3),
// under CC0 1.0 — the header comment inside the sample cites it.
import composeSample from './samples/compose-nginx-flask-mongo.yaml?raw'

const REAL_COMPOSE = `
services:
  proxy:
    image: nginx:1.27-alpine
    depends_on:
      - api
  api:
    build: ./api
    deploy:
      replicas: 3
    depends_on:
      postgres:
        condition: service_healthy
      redis:
        condition: service_started
      rabbitmq:
        condition: service_started
  postgres:
    image: postgres:16-alpine
    environment:
      POSTGRES_DB: orders
  redis:
    image: redis:7-alpine
  rabbitmq:
    image: rabbitmq:3-management
  minio:
    image: minio/minio:latest
`

describe('docker-compose reader (spec 19, N.6)', () => {
  it('reads services, classifies stores/caches/queues/proxies by image, reads replicas, and wires depends_on', () => {
    const res = readCompose(REAL_COMPOSE)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.source).toBe('compose')

    const byName = new Map(res.model.nodes.map((n) => [n.name, n]))
    expect(byName.get('proxy')?.type).toBe('loadBalancer')
    expect(byName.get('api')?.type).toBe('service')
    expect(byName.get('api')?.props.instances).toBe(3)
    expect(byName.get('postgres')?.type).toBe('database')
    expect(byName.get('redis')?.type).toBe('cache')
    expect(byName.get('rabbitmq')?.type).toBe('queue')
    expect(byName.get('minio')?.type).toBe('fileStore')

    const pairs = res.model.edges.map((e) => [
      res.model.nodes.find((n) => n.id === e.from)?.name,
      res.model.nodes.find((n) => n.id === e.to)?.name,
    ])
    expect(pairs).toEqual([
      ['proxy', 'api'],
      ['api', 'postgres'],
      ['api', 'redis'],
      ['api', 'rabbitmq'],
    ])
  })

  it('reads the vendored real nginx-flask-mongo sample from docker/awesome-compose end to end', () => {
    const res = readDeployedFile(composeSample, 'compose.yaml')
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.source).toBe('compose')
    expect(res.warnings).toEqual([])

    // Three services, each named as the sample names them: the nginx front, the Flask app
    // (built from ./flask, with no image), and the mongo store.
    const byName = new Map(res.model.nodes.map((n) => [n.name, n]))
    expect([...byName.keys()].toSorted()).toEqual(['backend', 'mongo', 'web'])
    expect(byName.get('web')?.type).toBe('loadBalancer')
    expect(byName.get('backend')?.type).toBe('service')
    expect(byName.get('mongo')?.type).toBe('database')

    // depends_on wires the front to the app and the app to the store.
    const pairs = res.model.edges.map((e) => [
      res.model.nodes.find((n) => n.id === e.from)?.name,
      res.model.nodes.find((n) => n.id === e.to)?.name,
    ])
    expect(pairs).toEqual([
      ['web', 'backend'],
      ['backend', 'mongo'],
    ])
  })

  it('auto-detects docker-compose.yml and reads 500 services in under 2 seconds', () => {
    const lines = ['services:']
    for (let i = 0; i < 500; i++) {
      lines.push(`  svc-${i}:`, `    image: ${i % 5 === 0 ? 'postgres:16' : 'node:22'}`)
      if (i > 0) lines.push(`    depends_on:`, `      - svc-${i - 1}`)
    }
    const start = performance.now()
    const res = readDeployedFile(lines.join('\n'), 'docker-compose.yml')
    const elapsed = performance.now() - start

    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.model.nodes).toHaveLength(500)
    expect(elapsed).toBeLessThan(2000)
  })
})
