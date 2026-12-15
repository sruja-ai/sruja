import { describe, expect, it } from 'vitest'
import { readKubernetes } from './k8s.ts'
import { readDeployedFile } from './readDeployed.ts'
// A real manifest, vendored from the Kubernetes documentation examples (kubernetes/website,
// application/nginx-app.yaml, commit 4297f3b), under CC BY 4.0 — the header comment inside
// the sample cites it.
import k8sSample from './samples/kubernetes-nginx-app.yaml?raw'

const K8S_YAML = `
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: orders-ingress
spec:
  rules:
    - host: api.orders.example
      http:
        paths:
          - path: /
            backend:
              service:
                name: orders-svc
---
apiVersion: v1
kind: Service
metadata:
  name: orders-svc
spec:
  type: LoadBalancer
  selector:
    app: orders-api
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: orders-api
spec:
  replicas: 4
  template:
    metadata:
      labels:
        app: orders-api
    spec:
      containers:
        - name: api
          image: ghcr.io/org/orders-api:1.2.0
---
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: orders-db
spec:
  replicas: 2
  template:
    metadata:
      labels:
        app: orders-db
    spec:
      containers:
        - name: postgres
          image: postgres:16
---
apiVersion: batch/v1
kind: CronJob
metadata:
  name: nightly-reconcile
spec:
  schedule: "0 2 * * *"
`

describe('Kubernetes manifest reader (spec 19, N.6)', () => {
  it('reads Deployments, StatefulSets, Jobs, Services, and Ingresses across multi-doc YAML', () => {
    const res = readKubernetes(K8S_YAML)
    expect(res.ok).toBe(true)
    if (!res.ok) return

    const byName = new Map(res.model.nodes.map((n) => [n.name, n]))
    expect(byName.get('orders-ingress')?.type).toBe('apiGateway')
    expect(byName.get('orders-svc')?.type).toBe('loadBalancer')
    expect(byName.get('orders-api')?.type).toBe('service')
    expect(byName.get('orders-api')?.props.instances).toBe(4)
    expect(byName.get('orders-db')?.type).toBe('database')
    expect(byName.get('orders-db')?.props.replicas).toBe(2)
    expect(byName.get('nightly-reconcile')?.type).toBe('job')

    const pairs = res.model.edges.map((e) => [
      res.model.nodes.find((n) => n.id === e.from)?.name,
      res.model.nodes.find((n) => n.id === e.to)?.name,
    ])
    expect(pairs).toContainEqual(['orders-ingress', 'orders-svc'])
    expect(pairs).toContainEqual(['orders-svc', 'orders-api'])
  })

  it('reads the vendored real nginx-app sample from the Kubernetes docs end to end', () => {
    const res = readDeployedFile(k8sSample, 'nginx-app.yaml')
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.source).toBe('kubernetes')
    expect(res.warnings).toEqual([])

    // The sample holds a LoadBalancer Service and a Deployment of nginx:1.14.2 with 3 replicas.
    // An nginx image reads as a proxy, so the door and the workload it fronts share the type.
    const byName = new Map(res.model.nodes.map((n) => [n.name, n]))
    expect([...byName.keys()].toSorted()).toEqual(['my-nginx', 'my-nginx-svc'])
    expect(byName.get('my-nginx-svc')?.type).toBe('loadBalancer')
    expect(byName.get('my-nginx')?.type).toBe('loadBalancer')
    expect(byName.get('my-nginx')?.props.instances).toBe(3)

    // The Service's selector (app: nginx) matches the Deployment, so the door is wired to it.
    const pairs = res.model.edges.map((e) => [
      res.model.nodes.find((n) => n.id === e.from)?.name,
      res.model.nodes.find((n) => n.id === e.to)?.name,
    ])
    expect(pairs).toEqual([['my-nginx-svc', 'my-nginx']])
  })

  it('reads 500 Kubernetes resources in under 2 seconds', () => {
    const docs: string[] = []
    for (let i = 0; i < 500; i++) {
      docs.push(
        `apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: svc-${i}\nspec:\n  replicas: 2\n  template:\n    metadata:\n      labels:\n        app: svc-${i}\n    spec:\n      containers:\n        - name: app\n          image: nginx:1.27`,
      )
    }
    const start = performance.now()
    const res = readDeployedFile(docs.join('\n---\n'), 'manifests.yaml')
    const elapsed = performance.now() - start

    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.model.nodes).toHaveLength(500)
    expect(elapsed).toBeLessThan(2000)
  })

  it('a same-named Service is no extra door, whichever order the documents come in', () => {
    const workload = `
apiVersion: apps/v1
kind: Deployment
metadata:
  name: orders-api
spec:
  selector:
    matchLabels:
      app: orders-api
  template:
    metadata:
      labels:
        app: orders-api
    spec:
      containers:
        - name: api
          image: ghcr.io/org/orders-api:1.2.0
`
    const service = `
apiVersion: v1
kind: Service
metadata:
  name: orders-api
spec:
  type: ClusterIP
  selector:
    app: orders-api
`
    const serviceFirst = readKubernetes(service + '\n---\n' + workload)
    const workloadFirst = readKubernetes(workload + '\n---\n' + service)
    for (const res of [serviceFirst, workloadFirst]) {
      expect(res.ok).toBe(true)
      if (!res.ok) continue
      expect(res.model.nodes.map((n) => n.type)).toEqual(['service'])
    }
  })
})
