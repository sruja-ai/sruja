import { afterEach, beforeEach, expect, it } from 'vitest'
import type { Model } from '../model/types.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { fakeTeamService } from '../testing/teamService.ts'
import { sendTeamShare } from './teamPublish.ts'
import { shareFetchIs, shareServiceIs } from './share.ts'
import { changeLinkAccess } from './teamAccess.ts'
import { fetchLinkFeedback, sendLinkFeedback } from './teamFeedback.ts'

const LINK = 'abcdefghijklmnop'
const READER_EMAIL = 'ben@acme.example'

function nestedBundle(childFlows: Model['flows']) {
  const root: Model = model([{ ...node('orders', 'service'), name: 'Orders', opens: 'orders-detail' }])
  const child: Model = {
    ...model(
      [{ ...node('api', 'service'), name: 'API' }, { ...node('db', 'database'), name: 'DB' }],
      [{ ...edge('api', 'db', {}, 'e1'), label: 'write' }],
    ),
    flows: childFlows,
  }
  return {
    version: 2,
    diagrams: [
      { id: 'root', name: 'System', model: root },
      { id: 'orders-detail', name: 'Orders flow', model: child },
    ],
  }
}

const v1Flows: Model['flows'] = [
  {
    id: 'checkout',
    name: 'Checkout',
    steps: [
      { id: 's1', type: 'message', caption: 'Validate cart', edge: 'e1' },
      { id: 's2', type: 'message', caption: 'Charge card', edge: 'e1' },
      { id: 's3', type: 'response', caption: 'Confirm order', edge: 'e1' },
    ],
  },
  {
    id: 'checkout-retry',
    name: 'Checkout retry',
    base: 'checkout',
    branchAfter: 's2',
    steps: [{ id: 's4', type: 'timeout', caption: 'Retry charge', edge: 'e1' }],
  },
]

const v2RenamedChangedFlows: Model['flows'] = [
  {
    id: 'checkout',
    name: 'Checkout v2',
    steps: [
      { id: 's1', type: 'message', caption: 'Validate cart', edge: 'e1' },
      { id: 's3', type: 'response', caption: 'Confirm order', edge: 'e1' },
    ],
  },
]

let service: ReturnType<typeof fakeTeamService>
let linkMadeAt: string

beforeEach(async () => {
  service = fakeTeamService()
  for (const uid of ['ana', 'ben']) service.signUp(uid, 'acme.example')
  shareServiceIs('https://share.example')
  shareFetchIs(service.request)

  const published = await sendTeamShare(
    LINK,
    { title: 'Orders', days: 30, note: 'Initial', summary: '', lastSeen: null, audience: 'named', diagram: nestedBundle(v1Flows) },
    'ana',
  )
  expect(published.ok).toBe(true)

  const added = await changeLinkAccess(LINK, { action: 'add-reader', email: READER_EMAIL }, 'ana')
  expect(added.ok).toBe(true)

  const initial = await fetchLinkFeedback(LINK, 'ben')
  if (!initial.ok) throw new Error(initial.reason)
  linkMadeAt = initial.value.linkMadeAt
})

afterEach(() => {
  shareServiceIs(null)
  shareFetchIs(fetch)
})

it('binds scenario step thread to v1 when v2 changes or removes the scenario, refuses disappeared steps, and blocks removed reader', async () => {
  const anchor = {
    kind: 'diagram' as const,
    diagram: 'orders-detail',
    scenario: { flow: 'checkout-retry', step: 's4' },
  }

  const started = await sendLinkFeedback(
    LINK,
    { action: 'start', linkMadeAt, version: 1, anchor, text: 'Does retry double charge?' },
    'ben',
  )
  if (!started.ok) throw new Error(started.reason)
  const threadId = started.value.id

  const onV1 = await fetchLinkFeedback(LINK, 'ben')
  expect(onV1).toMatchObject({
    ok: true,
    value: {
      threads: [{
        id: threadId,
        version: 1,
        anchor,
        words: 'Step 3 · Checkout retry',
        current: true,
        inHistory: true,
      }],
    },
  })

  // Publisher ships v2 removing the variant scenario and step s2/s4, and renaming the base flow.
  const republished = await sendTeamShare(
    LINK,
    {
      title: 'Orders',
      days: 30,
      note: 'Removed retry variant',
      summary: '',
      lastSeen: 1,
      expectedAudience: 'named',
      diagram: nestedBundle(v2RenamedChangedFlows),
    },
    'ana',
  )
  expect(republished.ok).toBe(true)

  // Existing thread keeps its original v1 anchor and words.
  const onV2 = await fetchLinkFeedback(LINK, 'ben')
  expect(onV2).toMatchObject({
    ok: true,
    value: {
      threads: [{
        id: threadId,
        version: 1,
        anchor,
        words: 'Step 3 · Checkout retry',
        current: false,
        inHistory: true,
        messages: [{ text: 'Does retry double charge?' }],
      }],
    },
  })

  // New question on the disappeared step (both removed variant and removed base step) is refused on v2.
  const refusedVariant = await sendLinkFeedback(
    LINK,
    { action: 'start', linkMadeAt, version: 2, anchor, text: 'Still happening?' },
    'ben',
  )
  expect(refusedVariant).toEqual({ ok: false, reason: 'none', status: 409 })

  const refusedStep = await sendLinkFeedback(
    LINK,
    {
      action: 'start',
      linkMadeAt,
      version: 2,
      anchor: { kind: 'diagram', diagram: 'orders-detail', scenario: { flow: 'checkout', step: 's2' } },
      text: 'Where did charge go?',
    },
    'ben',
  )
  expect(refusedStep).toEqual({ ok: false, reason: 'none', status: 409 })

  // Removing the named reader immediately blocks both fetching and replying.
  const removed = await changeLinkAccess(LINK, { action: 'remove-reader', email: READER_EMAIL }, 'ana')
  expect(removed.ok).toBe(true)

  const fetchAfterRemove = await fetchLinkFeedback(LINK, 'ben')
  expect(fetchAfterRemove.ok).toBe(false)
  if (!fetchAfterRemove.ok) expect(fetchAfterRemove.status).toBe(403)

  const replyAfterRemove = await sendLinkFeedback(
    LINK,
    { action: 'reply', id: threadId, text: 'Following up after removal' },
    'ben',
  )
  expect(replyAfterRemove.ok).toBe(false)
  if (!replyAfterRemove.ok) expect(replyAfterRemove.status).toBe(403)

  // Publisher can still see the original v1 thread without the blocked reply.
  const ownerRead = await fetchLinkFeedback(LINK, 'ana')
  expect(ownerRead).toMatchObject({
    ok: true,
    value: {
      threads: [{
        id: threadId,
        version: 1,
        anchor,
        words: 'Step 3 · Checkout retry',
        messages: [{ text: 'Does retry double charge?' }],
      }],
    },
  })
})
