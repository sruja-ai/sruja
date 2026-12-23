import { afterEach, beforeEach, expect, it } from 'vitest'
import { firebaseAuth, firebaseAuthIs } from '../io/firebaseAuth.ts'
import { shareFetchIs } from '../io/share.ts'
import { BEN, listedSystems } from '../testing/listedSystems.ts'
import { useDirectorySearch } from './directorySearch.ts'

const EVERYTHING = { words: '', team: '' }
const now = () => useDirectorySearch.getState()
const titles = () => now().found?.systems.map((system) => system.title)
const idOf = (at: number) => `link${String(at).padStart(12, '0')}`

let team: ReturnType<typeof listedSystems>
beforeEach(() => {
  team = listedSystems()
  now().keepFor(null)
  now().keepFor(BEN)
})
afterEach(() => team.dispose())

it('finds systems by a block inside a nested diagram, and by team', async () => {
  await team.list({ id: idOf(1), title: 'Checkout', owner: 'Payments' })
  await team.list({ id: idOf(2), title: 'Billing', owner: 'Finance' })
  await team.list({ id: idOf(3), title: 'Search', owner: 'Finance', inside: 'Index' })

  await now().search({ words: 'ledger', team: '' })
  expect(titles()).toEqual(['Billing', 'Checkout'])
  expect(now().found?.systems[0]?.matches).toMatchObject([{ name: 'Ledger', diagramName: 'API, inside' }])

  await now().search({ words: 'ledger', team: 'Payments' })
  expect(titles()).toEqual(['Checkout'])
})

it('adds the next page, without a system it already has', async () => {
  for (let at = 0; at < 22; at += 1) await team.list({ id: idOf(at), title: `System ${String(at).padStart(2, '0')}` })
  await now().search(EVERYTHING)
  const first = titles()!
  await now().searchNextPage()

  expect(first.length).toBeLessThan(22)
  expect(titles()).toHaveLength(22)
  expect(new Set(titles()).size).toBe(22)
  expect(now().found?.cursor).toBeUndefined()
})

it('adds no page to results of another query, while it is asked or after it was refused', async () => {
  for (let at = 0; at < 22; at += 1) await team.list({ id: idOf(at), title: `System ${String(at).padStart(2, '0')}` })
  await now().search(EVERYTHING)
  const shown = titles()
  const filtered = now().search({ words: 'system 21', team: '' })
  await now().searchNextPage()
  await filtered
  expect(titles()).toEqual(['System 21'])

  await now().search(EVERYTHING)
  shareFetchIs(async () => Promise.reject(new Error('offline')))
  await now().search({ words: 'system 21', team: '' })
  shareFetchIs(team.service.request)
  await now().searchNextPage()
  expect(titles()).toEqual(shown)
})

it('reads every page on show again, without what has gone since', async () => {
  for (let at = 0; at < 45; at += 1) await team.list({ id: idOf(at), title: `System ${String(at).padStart(2, '0')}` })
  await now().search(EVERYTHING)
  await now().searchNextPage()
  const shown = titles()!
  expect(shown.length).toBeGreaterThan(20)
  await now().refresh()
  expect(titles()).toEqual(shown)
  expect(now().found?.cursor).toBeDefined()

  await team.unlist(idOf(0))
  await now().refresh()
  expect(titles()).not.toContain('System 00')
})

it('clears the results of a search that is over when the account changes', async () => {
  await team.list({ id: idOf(1), title: 'Checkout' })
  await now().search(EVERYTHING)
  team.signIn(null)
  expect(now()).toMatchObject({ owner: null, found: null })
})

it('drops an answer when another account came and went while it was on its way', async () => {
  await team.list({ id: idOf(1), title: 'Checkout' })
  shareFetchIs(async (input, init) => {
    team.signIn({ ...BEN, uid: 'eve', hd: 'other.example' })
    team.signIn(BEN)
    return team.service.request(input, init)
  })
  await now().search({ words: 'checkout', team: '' })
  expect(now()).toMatchObject({ owner: 'ben acme.example', found: null, query: EVERYTHING, isSearching: false })
})

it.each([1, 2])('stops at page %i when the account changes with the Library closed, and never asks for the new account', async (page) => {
  for (let at = 0; at < 45; at += 1) await team.list({ id: idOf(at), title: `System ${String(at).padStart(2, '0')}` })
  await now().search(EVERYTHING)
  await now().searchNextPage()
  const tokens: (string | null)[] = []
  shareFetchIs(async (input, init) => {
    tokens.push(new Headers(init?.headers).get('Authorization'))
    const answer = await team.service.request(input, init)
    if (tokens.length === page) team.signIn({ ...BEN, uid: 'eve', hd: 'other.example' })
    return answer
  })
  await now().refresh()
  expect(tokens).toEqual(Array(page).fill('Bearer ben'))
  expect(now()).toMatchObject({ owner: 'eve other.example', found: null, query: EVERYTHING, isSearching: false })
})

it('keeps the results when the service does not answer, and says why', async () => {
  await team.list({ id: idOf(1), title: 'Checkout' })
  await now().search(EVERYTHING)
  shareFetchIs(async () => Promise.reject(new Error('offline')))
  await now().search(EVERYTHING)
  expect(now()).toMatchObject({ refusal: 'no-answer', isSearching: false })
  expect(titles()).toEqual(['Checkout'])
})

it('ends the search when the sign-in could not be renewed', async () => {
  await team.list({ id: idOf(1), title: 'Checkout' })
  await now().search(EVERYTHING)
  firebaseAuthIs({ ...firebaseAuth(), idToken: async () => Promise.reject(new Error('offline')) })
  await now().search(EVERYTHING)
  expect(now()).toMatchObject({ refusal: 'no-answer', isSearching: false })
  expect(titles()).toEqual(['Checkout'])
})

it('shows the answer to the last search, whichever comes first', async () => {
  await team.list({ id: idOf(1), title: 'Checkout' })
  await team.list({ id: idOf(2), title: 'Billing' })
  let answerFirst = () => {}
  shareFetchIs(async (input, init) => {
    if (String(input).includes('checkout')) await new Promise<void>((resolve) => (answerFirst = resolve))
    return team.service.request(input, init)
  })
  const slow = now().search({ words: 'checkout', team: '' })
  await now().search({ words: 'billing', team: '' })
  answerFirst()
  await slow
  expect(titles()).toEqual(['Billing'])
})

it.each([
  ['sign-out', null],
  ['another account', { ...BEN, uid: 'eve' }],
  ['another Workspace', { ...BEN, hd: 'other.example' }],
])('clears the results on %s, and drops an answer that comes after it', async (_name, next) => {
  await team.list({ id: idOf(1), title: 'Checkout' })
  await now().search({ words: 'checkout', team: '' })
  now().keepFor(BEN)
  expect(titles()).toEqual(['Checkout'])

  const late = now().search(EVERYTHING)
  now().keepFor(next)
  await late
  expect(now()).toMatchObject({ found: null, query: EVERYTHING, isSearching: false })
})
