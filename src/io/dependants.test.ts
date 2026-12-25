import { afterEach, beforeEach, expect, it } from 'vitest'
import { fetchDependants } from './dependants.ts'
import { shareFetchIs, shareServiceIs } from './share.ts'

const LINK = 'abcdefghijklmnop'
const ORDERS = { id: 'link000000000001', title: 'Orders', team: 'Shop', version: 3, publishedAt: '2026-12-20T10:00:00.000Z' }
const answerWith = (status: number, body: unknown) => shareFetchIs(async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }))
const ask = () => fetchDependants(LINK, 'token')

beforeEach(() => shareServiceIs('https://share.example'))
afterEach(() => {
  shareServiceIs(null)
  shareFetchIs((input, init) => globalThis.fetch(input, init))
})

it('asks about one link as this person, and keeps only the fields it knows', async () => {
  const asked: unknown[] = []
  shareFetchIs(async (input, init) => {
    asked.push(input, new Headers(init?.headers).get('Authorization'))
    return Response.json({ systems: [{ ...ORDERS, purpose: 'secret' }, { ...ORDERS, publishedAt: 'soon' }] })
  })
  expect(await ask()).toEqual({ ok: true, value: [ORDERS, { ...ORDERS, publishedAt: '' }] })
  expect(asked).toEqual([`https://share.example/s/${LINK}/dependants`, 'Bearer token'])
})

it('tells a service with this switched off from one that failed', async () => {
  answerWith(404, { error: 'unknown' })
  expect(await ask()).toEqual({ ok: true, value: null })
  answerWith(503, { error: 'unknown' })
  expect(await ask()).toEqual({ ok: false, reason: 'unknown' })
})

it.each([
  [401, 'word'],
  [403, 'team'],
  [404, 'none'],
  [429, 'often'],
  [503, 'setup'],
])('gives the reason of a %i, %s', async (status, reason) => {
  answerWith(status, { error: reason })
  expect(await ask()).toEqual({ ok: false, reason })
})

it.each([
  ['no JSON', '<html>'],
  ['no list', {}],
  ['an id no link has', { systems: [ORDERS, { ...ORDERS, id: '../me' }] }],
  ['a title that is not text', { systems: [{ ...ORDERS, title: null }] }],
])('refuses an answer with %s, and never takes it for "none"', async (_what, body) => {
  answerWith(200, body)
  expect(await ask()).toEqual({ ok: false, reason: 'bad-answer' })
})

it('says when the service did not answer', async () => {
  shareFetchIs(async () => Promise.reject(new TypeError('offline')))
  expect(await ask()).toEqual({ ok: false, reason: 'no-answer' })
})
