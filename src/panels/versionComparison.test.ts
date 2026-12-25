import { afterEach, describe, expect, it, vi } from 'vitest'
import { firebaseAuth, firebaseAuthIs } from '../io/firebaseAuth.ts'
import { shareFetchIs, shareServiceIs } from '../io/share.ts'
import { changesBetween, fetchVersionChanges } from './versionComparison.ts'

const block = (id: string, name: string) => ({ id, type: 'service', name, props: {} })
const drawing = (nodes: ReturnType<typeof block>[], x = 0) => ({
  version: 1, nodes, edges: [], dismissed: [], packs: [], layout: Object.fromEntries(nodes.map(({ id }, at) => [id, { x: x + at * 400, y: 0, w: 200, h: 64 }])),
})
type Drawing = ReturnType<typeof drawing>
const bundle = (...diagrams: [string, string, Drawing][]) => ({ version: 2, diagrams: diagrams.map(([id, name, model]) => ({ id, name, model })) })
const API = block('api', 'Orders API')
const ORDERS = bundle(['orders', 'Orders', drawing([API])])

describe('what changed between two versions', () => {
  it('finds a block that was added, in the diagram it was added to', async () => {
    const found = await changesBetween(ORDERS, bundle(['orders', 'Orders', drawing([API, block('queue', 'Order queue')])]))
    expect(found?.changes).toMatchObject([{ name: 'Orders', kind: 'changed' }])
    expect(JSON.stringify(found?.changes[0]?.delta)).toContain('Order queue')
  })

  it('compares the main diagrams with each other even where the id is another one', async () => {
    const found = await changesBetween(ORDERS, bundle(['orders-2', 'Orders', drawing([API])]))
    expect(found?.changes).toEqual([])
  })

  it('does not call two versions the same where only the layout differs', async () => {
    expect(await changesBetween(ORDERS, ORDERS)).toEqual({ changes: [], isSame: true })
    expect(await changesBetween(ORDERS, bundle(['orders', 'Orders', drawing([API], 50)]))).toEqual({ changes: [], isSame: false })
  })

  it('returns null for a version this app cannot read', async () => {
    expect(await changesBetween(ORDERS, { nothing: true })).toBeNull()
  })
})

describe('fetching the two versions', () => {
  const ORIGINAL = firebaseAuth()
  const signIn = (uid: string) => firebaseAuthIs({ ...ORIGINAL, available: true, current: () => ({ uid, email: null, hd: null }), idToken: async () => 'token' })
  afterEach(() => {
    firebaseAuthIs(ORIGINAL)
    shareServiceIs(null)
    shareFetchIs(fetch)
  })

  it('says why where one of them is refused', async () => {
    signIn('ben')
    shareServiceIs('https://share.example')
    shareFetchIs(async () => Response.json({ error: 'restricted' }, { status: 403 }))
    expect(await fetchVersionChanges('abcdefghijklmnop', 1, 2)).toEqual({ refusal: 'restricted' })
  })

  it('shows nothing that was read for an account that has since signed out', async () => {
    signIn('ben')
    shareServiceIs('https://share.example')
    shareFetchIs(vi.fn(async () => {
      signIn('eve')
      return Response.json({ error: 'restricted' }, { status: 403 })
    }))
    expect(await fetchVersionChanges('abcdefghijklmnop', 1, 2)).toEqual({ refusal: 'signed-out' })
  })
})
