import { describe, expect, it } from 'vitest'
import { readCompose } from './compose.ts'
import { readKubernetes } from './k8s.ts'
import { servicesAddressedIn } from './serviceAddresses.ts'
import type { DeployedReadResult } from './shared.ts'

const FILE = new Map([['db', undefined], ['redis', undefined], ['worker', undefined], ['cart', 'shop']])
const found = (setting: string, value: string) => servicesAddressedIn({ [setting]: value }, FILE)

describe('services addressed in environment settings', () => {
  it.each([
    ['REDIS_ADDR', 'redis:6379', ['redis']],
    ['DB_HOST', 'db', ['db']],
    ['DATABASE_URL', 'postgres://user:p@ss@db:5432/orders', ['db']],
    ['SPRING_DATASOURCE_URL', 'jdbc:postgresql://db:5432/orders?ssl=false', ['db']],
    ['DATABASE_URL', 'postgres://app:${PASSWORD}@db:${DB_PORT:-5432}/orders', ['db']],
    ['DSN', 'host=db port=5432 user=app', ['db']],
    ['NODES', 'db:27017,redis:6379', ['db', 'redis']],
    ['LINKS', 'http://db:80,http://redis:81', ['db', 'redis']],
    ['CART', 'http://cart.shop.svc.cluster.local', ['cart']],
    ['CART_ADDR', 'cart.shop:7070', ['cart']],
  ])('reads %s=%s', (setting, value, services) => {
    expect(found(setting, value)).toEqual(services)
  })

  it.each([
    ['ROLE', 'worker'],
    ['MODE', 'redis'],
    ['API_URL', 'https://db.example.com/redis'],
    ['API_URL', 'https://redis.io'],
    ['CART_ADDR', 'cart.other:7070'],
    ['CACHE_PATH', '/var/redis'],
    ['ALLOWED_HOSTS', 'db,worker'],
    ['CORS_ORIGIN', 'http://worker:3000'],
    ['PASSWORD', 'redis'],
  ])('finds no service in %s=%s', (setting, value) => {
    expect(found(setting, value)).toEqual([])
  })
})

/** The connections a reader drew, by name. */
function drawn(result: DeployedReadResult): string[] {
  if (!result.ok) throw new Error(result.error)
  const { nodes, edges } = result.model
  const nameOf = (id: string) => nodes.find((node) => node.id === id)!.name
  return edges.map((edge) => `${nameOf(edge.from)} → ${nameOf(edge.to)}: ${edge.props.interaction ?? 'calls'}`)
}

describe('connections drawn from service addresses', () => {
  it('reads both forms of environment in docker-compose, once for each pair, and keeps no value', () => {
    const result = readCompose(`
services:
  api:
    image: org/api
    depends_on: [db]
    environment:
      DATABASE_URL: postgres://app:hunter2@db:5432/orders
      REDIS_HOST: redis
      SELF_URL: http://api:8080
  worker:
    image: org/worker
    environment:
      - BROKER_URL=amqp://queue:5672
      - DEBUG
  db:
    image: postgres:16
  redis:
    image: redis:7
  queue:
    image: rabbitmq:3
`)
    expect(drawn(result)).toEqual(['api → db: unspecified', 'api → redis: unspecified', 'worker → queue: unspecified'])
    expect(JSON.stringify(result)).not.toContain('hunter2')
  })

  it('follows a Kubernetes Service to its workload, or to the door drawn for it, from Deployments and CronJobs', () => {
    const workload = (name: string, env: string) => `
apiVersion: apps/v1
kind: Deployment
metadata: { name: ${name} }
spec:
  template:
    metadata: { labels: { app: ${name} } }
    spec:
      containers:
        - name: main
          image: org/${name}
          env:
${env}
---`
    const service = (name: string, app: string, type: string) => `
apiVersion: v1
kind: Service
metadata: { name: ${name} }
spec: { type: ${type}, selector: { app: ${app} } }
---`
    const result = readKubernetes(`${workload('web', `            - { name: CART_ADDR, value: "cart:7070" }
            - { name: PUBLIC_API, value: "http://api-public" }
            - { name: TOKEN, valueFrom: { secretKeyRef: { name: cart, key: token } } }`)}${workload('cart', '            - { name: MODE, value: web }')}${workload('api', '            - { name: PORT, value: "80" }')}${service('cart', 'cart', 'ClusterIP')}${service('api-public', 'api', 'LoadBalancer')}
apiVersion: batch/v1
kind: CronJob
metadata: { name: sweep }
spec:
  jobTemplate:
    spec:
      template:
        spec:
          containers:
            - name: main
              image: org/sweep
              env:
                - { name: CART_ADDR, value: "cart:7070" }
`)
    expect(drawn(result)).toEqual(['api-public → api: calls', 'web → cart: unspecified', 'web → api-public: unspecified', 'sweep → cart: unspecified'])
  })
})

it('keeps duplicate Service and workload names distinct and respects qualified DNS targets', () => {
  const pair = (namespace: string) => `
apiVersion: apps/v1
kind: Deployment
metadata: { name: db, namespace: ${namespace} }
spec:
  template:
    metadata: { labels: { app: db } }
---
apiVersion: v1
kind: Service
metadata: { name: db, namespace: ${namespace} }
spec: { selector: { app: db } }
---`
  const result = readKubernetes(`${pair('staging')}${pair('prod')}
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata: { name: entry, namespace: staging }
spec: { defaultBackend: { service: { name: db } } }
---
apiVersion: batch/v1
kind: Job
metadata: { name: importer, namespace: staging }
spec:
  template:
    spec:
      containers:
        - name: job
          env:
            - { name: DB_HOST, value: db }
            - { name: SOURCE_HOST, value: db.prod.svc.cluster.local }
            - { name: OTHER_HOST, value: db.other.svc.cluster.local }`)
  expect(drawn(result)).toEqual([
    'entry.staging → db.staging: calls',
    'importer.staging → db.staging: unspecified',
    'importer.staging → db.prod: unspecified',
  ])
})

it('does not infer a direct Ingress route to a same-name workload in a different namespace', () => {
  const result = readKubernetes(`apiVersion: networking.k8s.io/v1
kind: Ingress
metadata: { name: entry, namespace: staging }
spec: { defaultBackend: { service: { name: api } } }
---
apiVersion: apps/v1
kind: Deployment
metadata: { name: api, namespace: production }`)
  expect(drawn(result)).toEqual([])
  expect(result.ok && result.warnings).toHaveLength(1)
})

it('does not resolve an unqualified address using a Service in another namespace', () => {
  const result = readKubernetes(`apiVersion: batch/v1
kind: Job
metadata: { name: worker, namespace: staging }
spec:
  template:
    spec:
      containers:
        - name: main
          env:
            - { name: DB_HOST, value: db }
---
apiVersion: v1
kind: Service
metadata: { name: db, namespace: prod }`)
  expect(drawn(result)).toEqual([])
})
