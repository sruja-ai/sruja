import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { model, node } from '../testing/fixtures.ts'
import { readBackstageCatalog, backstageConflicts, applyBackstage, matchBackstage, collectSelections } from './backstage.ts'
import { parseModel } from '../model/validate.ts'

const catalog = `
apiVersion: backstage.io/v1alpha1
kind: Component
metadata:
  name: orders-api
  annotations:
    github.com/project-slug: acme/orders-api
    backstage.io/techdocs-ref: dir:.
    backstage.io/unknown-thing: yes
  links:
    - url: https://grafana.example.com/orders
      title: Dashboard
    - url: https://wiki.example.com/orders
      title: Runbook
    - url: javascript:alert(1)
      title: Docs
spec:
  owner: team-payments
  lifecycle: production
  type: service
`

const secondNamespace = `
apiVersion: backstage.io/v1alpha1
kind: Component
metadata:
  name: orders-api
  namespace: payments
  annotations:
    github.com/project-slug: acme/other-orders
spec:
  owner: team-other
`

describe('readBackstageCatalog (roadmap #178)', () => {
  it('reads each component with its owner and the links it recognises, and names what it leaves out', () => {
    const result = readBackstageCatalog(catalog)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.components).toHaveLength(1)
    const component = result.components[0]!
    expect(component.name).toBe('orders-api')
    expect(component.owner).toBe('team-payments')
    expect(component.links).toEqual({
      repository: 'https://github.com/acme/orders-api',
      dashboard: 'https://grafana.example.com/orders',
      runbook: 'https://wiki.example.com/orders',
    })
    expect(component.unsupported.join(' ')).toContain('unknown-thing')
    // A link that would not open is named, never carried.
    expect(JSON.stringify(component.links)).not.toContain('javascript:')
    expect(component.unsupported.join(' ')).toContain('would not open')
  })

  it('keeps components of several namespaces apart, by the namespace they name', () => {
    const result = readBackstageCatalog(`${catalog}---${secondNamespace}`)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.components.map((one) => one.name)).toEqual(['orders-api', 'payments/orders-api'])
  })

  it('says when the file is not a catalog at all', () => {
    expect(readBackstageCatalog('not: [a, catalog').ok).toBe(false)
    expect(readBackstageCatalog('just: some yaml').ok).toBe(false)
  })
})

describe('mapping and applying (roadmap #178)', () => {
  const blocks = () =>
    model([
      { ...node('svc1', 'service'), name: 'Orders API' },
      { ...node('other', 'service'), name: 'Billing API', about: { owner: 'Billing team', repository: 'https://github.com/acme/billing' } },
    ])

  it('maps a component to a block by the names they share, and says where a value would come from', () => {
    const result = readBackstageCatalog(catalog)
    if (!result.ok) throw new Error('catalog failed')
    const m = blocks()

    const matches = matchBackstage(result.components[0]!, m)
    expect(matches.blockId).toBe('svc1')
    expect(matches.conflicts).toEqual([])
  })

  it('a field the block already carries is a conflict, and the local value wins until it is confirmed', () => {
    const result = readBackstageCatalog(catalog)
    if (!result.ok) throw new Error('catalog failed')
    const m = blocks()
    const billing = result.components[0]!
    void billing
    const other = { ...result.components[0]!, name: 'billing-api', owner: 'team-other', links: { repository: 'https://github.com/acme/other' } }

    const matches = matchBackstage(other, m)
    expect(matches.blockId).toBe('other')
    expect(matches.conflicts).toEqual([
      { field: 'owner', imported: 'team-other', local: 'Billing team' },
      { field: 'repository', imported: 'https://github.com/acme/other', local: 'https://github.com/acme/billing' },
    ])
    expect(backstageConflicts(other, m.nodes[1]!)).toEqual(matches.conflicts)
  })

  it('fills only what was chosen, in one step, and a repeat import changes nothing', async () => {
    const result = readBackstageCatalog(catalog)
    if (!result.ok) throw new Error('catalog failed')
    const m = blocks()
    const component = result.components[0]!

    const applied = applyBackstage(m, [{ component, blockId: 'svc1', fields: ['owner', 'repository', 'runbook'] }])
    const block = applied.nodes.find((one) => one.id === 'svc1')!
    expect(block.about).toEqual({ owner: 'team-payments', repository: 'https://github.com/acme/orders-api', runbook: 'https://wiki.example.com/orders' })
    // The untouched block keeps its own words.
    expect(applied.nodes.find((one) => one.id === 'other')!.about).toEqual({ owner: 'Billing team', repository: 'https://github.com/acme/billing' })

    const again = applyBackstage(applied, [{ component, blockId: 'svc1', fields: ['owner', 'repository', 'runbook'] }])
    expect(again).toBe(applied)

    // The applied model still opens as a file.
    const parsed = await parseModel(JSON.parse(JSON.stringify(applied)), [core])
    expect(parsed.ok).toBe(true)
  })

  it('a field left out of the catalog never erases what the block carries', () => {
    const result = readBackstageCatalog(catalog)
    if (!result.ok) throw new Error('catalog failed')
    const withDocs = blocks()
    withDocs.nodes = withDocs.nodes.map((one) => (one.id === 'svc1' ? { ...one, about: { docs: 'https://docs.example.com/orders' } } : one))

    const applied = applyBackstage(withDocs, [{ component: result.components[0]!, blockId: 'svc1', fields: ['owner'] }])
    expect(applied.nodes.find((one) => one.id === 'svc1')!.about!.docs).toBe('https://docs.example.com/orders')
    expect(applied.nodes.find((one) => one.id === 'svc1')!.about!.owner).toBe('team-payments')
  })
})

describe('the techdocs word (whole-PR review)', () => {
  it('names the techdocs annotation where Backstage keeps it, under annotations', () => {
    const result = readBackstageCatalog(`
apiVersion: backstage.io/v1alpha1
kind: Component
metadata:
  name: orders-api
  annotations:
    backstage.io/techdocs-ref: dir:.
spec:
  owner: team-payments
`)
    expect(result.ok).toBe(true)
    if (!result.ok) return

    expect(result.components[0]!.unsupported.join(' ')).toContain('techdocs-ref points at a folder')
  })
})

describe('collectSelections (PR review: per-field choice)', () => {
  it('asks per field: a non-conflicting field is chosen by default, a conflicting one is not, and a person can flip either', () => {
    const result = readBackstageCatalog(`
apiVersion: backstage.io/v1alpha1
kind: Component
metadata:
  name: billing-api
  annotations:
    github.com/project-slug: acme/billing
spec:
  owner: team-billing
`)
    if (!result.ok) throw new Error(result.error)
    const m = model([{ ...node('svc9', 'service'), name: 'Billing API', about: { owner: 'Local team' } }])

    const byDefault = collectSelections(result, m, {})
    expect(byDefault).toEqual([{ component: result.components[0]!, blockId: 'svc9', fields: ['repository'] }])

    const confirmed = collectSelections(result, m, { 'billing-api:owner': true })
    expect(confirmed[0]!.fields).toEqual(['owner', 'repository'])

    // Everything declined: there is nothing to apply, so no selection at all.
    const declined = collectSelections(result, m, { 'billing-api:repository': false })
    expect(declined).toEqual([])
  })
})

describe('sruja#1228: stop Backstage components matching blocks named in another script', () => {
  const catalogWithPayments = `
apiVersion: backstage.io/v1alpha1
kind: Component
metadata:
  name: payments-api
  annotations:
    github.com/project-slug: acme/payments-api
spec:
  owner: team-payments
`

  it('a component should not match a block whose name normalizes to empty when only in another script (注文)', () => {
    const blocks = model([
      { ...node('svc1', 'service'), name: '注文' },
    ])

    const result = readBackstageCatalog(catalogWithPayments)
    if (!result.ok) throw new Error('catalog failed')
    const component = result.components[0]!

    const matches = matchBackstage(component, blocks)
    expect(matches.blockId).toBeUndefined()
    expect(matches.conflicts).toEqual([])
  })

  it('a component should match the first block with an exact/partial match, not a later block that normalizes to empty', () => {
    const blocks = model([
      { ...node('svc1', 'service'), name: '注文' },
      { ...node('svc2', 'service'), name: 'Payments' },
    ])

    const result = readBackstageCatalog(catalogWithPayments)
    if (!result.ok) throw new Error('catalog failed')
    const component = result.components[0]!

    const matches = matchBackstage(component, blocks)
    expect(matches.blockId).toBe('svc2')
    expect(matches.conflicts).toEqual([])
  })
})
