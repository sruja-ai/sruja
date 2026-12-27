import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import { firebaseAuth, firebaseAuthIs, onSignInChange } from '../io/firebaseAuth.ts'
import { sendTeamShare } from '../io/teamPublish.ts'
import { fetchLinkFeedback } from '../io/teamFeedback.ts'
import { shareFetchIs, shareServiceIs } from '../io/share.ts'
import type { StorageLike } from '../io/storage.ts'
import { mergeFindings, runRules } from '../rules/engine.ts'
import type { Finding } from '../rules/types.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { bindOriginTo, forgetOrigin, originMadeAtOf, ORIGIN_MADE_KEY, setOrigin } from '../state/teamLinks.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { tellSendSettled } from './discussionSends.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { fakeTeamService } from '../testing/teamService.ts'
import { FindingCard } from './FindingCard.tsx'
import { forgetPublishedFindings } from './publishedFindings.ts'
import { useFindingLinks, type LinkToFinding } from './useFindingLinks.ts'

/*
 * What the review is offered for a link to one finding: the card draws the way only where the version asks that finding, and
 * the hook that reads the version does so for the signed-in account, from the diagram's own origin.
 */

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('@xyflow/react', async (original) => ({ ...(await original<typeof import('@xyflow/react')>()), useReactFlow: () => ({}) }))
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

const LINK = 'abcdefghijklmnop'
const ORIGINAL = firebaseAuth()
const named = (id: string, name: string) => ({ ...node(id, 'service'), name })
const ORDERS = model([named('api', 'Orders API'), named('ledger', 'Ledger')], [edge('api', 'ledger', {}, 'call')])
const VERSION = { version: 2, diagrams: [{ id: 'orders', name: 'Orders', model: ORDERS }] }
let openId = ''
let madeAt = ''
/** What the review asked of the share service, so a read of the version is counted. */
let asked: string[] = []
const versionReads = () => asked.filter((url) => url.endsWith(`/s/${LINK}/versions/1`)).length
/** The person comes back to the page: the way `useFollowing` hears of it. */
const wake = () => (vi.mocked(document.addEventListener).mock.calls.findLast(([name]) => name === 'visibilitychange')![1] as () => void)()
let finding: Finding | null = null
/** Draws one button carrying what the hook gives for `finding`, or nothing where it gives nothing. */
function Probe() {
  const linkTo = useFindingLinks(openId)
  const link = finding === null ? null : linkTo(finding)
  return link === null ? <p>nothing</p> : <button data-link={link}>link</button>
}

const panel = panelTest(() => renderToStaticMarkup(<Probe />))
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  ...panelReactHooks(() => panel.slots(), { ref: true, callback: true }),
}))

function fakeStorage(): StorageLike {
  const entries = new Map<string, string>()
  return { getItem: (key) => entries.get(key) ?? null, setItem: (key, value) => void entries.set(key, value), removeItem: (key) => void entries.delete(key) }
}

/** A signed-in account standing in for Firebase, which tells its listeners as `firebaseAuthIs` swaps it. */
const auth = (uid: string | null) =>
  ({ ...ORIGINAL, available: true, current: () => (uid === null ? null : { uid, email: null, hd: null }), idToken: async () => uid, whenChanged: (listen: (who: unknown) => void) => onSignInChange(listen as never) }) as unknown as typeof ORIGINAL

beforeEach(async () => {
  // One storage for the page and for the store: the origins are kept by the one and read by the other.
  const storage = fakeStorage()
  vi.stubGlobal('localStorage', storage)
  vi.stubGlobal('document', { addEventListener: vi.fn(), removeEventListener: vi.fn(), visibilityState: 'visible' })
  vi.stubGlobal('window', { location: { href: 'http://localhost:3000/' } })
  useDiagrams.setState(createDiagramsState(), true)
  useDiagramStorage(storage)
  const service = fakeTeamService()
  service.signUp('ana', 'acme.example')
  firebaseAuthIs(auth('ana') as typeof ORIGINAL)
  shareServiceIs('https://share.example')
  asked = []
  shareFetchIs((input, init) => {
    asked.push(String(input))
    return service.request(input, init)
  })
  expect((await sendTeamShare(LINK, { title: 'Orders', days: 30, note: '', summary: '', lastSeen: null, diagram: VERSION }, 'ana')).ok).toBe(true)
  // The service gives the link its own `linkMadeAt`, which a pinned link must carry.
  const read = await fetchLinkFeedback(LINK, 'ana')
  if (!read.ok) throw new Error(read.reason)
  madeAt = read.value.linkMadeAt
  await useDiagrams.getState().openShared({ id: LINK, key: null, version: 1, linkMadeAt: madeAt }, () => {})
  openId = useDiagrams.getState().id
  expect(useDiagram.getState().model.nodes).toHaveLength(2)
  // From here the review alone is what asks: the opening's own read of the version is not counted.
  forgetPublishedFindings()
  asked = []
  finding = null
  panel.reset()
})
afterEach(() => {
  panel.dispose()
  vi.unstubAllGlobals()
  firebaseAuthIs(ORIGINAL)
  shareServiceIs(null)
  shareFetchIs(fetch)
})

/** Draws the card as the page has it once the links are there: the way to copy one is fetched with them, so a first draw starts that and a later one has it. */
async function drawn(element: ReactElement): Promise<string> {
  await import('./CopyFindingLink.tsx')
  renderToStaticMarkup(element)
  await new Promise((done) => setTimeout(done, 0))
  return renderToStaticMarkup(element)
}

/** A drawing one rule asks the same thing of two databases, and a copy of a version on show. */
async function openDrawing() {
  await useDiagram.getState().open(model([{ ...node('svc1', 'service'), name: 'Orders' }, { ...node('db1', 'database'), name: 'Ledger' }, { ...node('db2', 'database'), name: 'Archive' }], [edge('svc1', 'db1', {}, 'svc1->db1'), edge('svc1', 'db2', {}, 'svc1->db2')]))
  return runRules(useDiagram.getState().model, useDiagram.getState().packs)
}

it('offers the link to a finding in the review as an icon button of the actions row, and nothing where the version does not ask it', async () => {
  const question = mergeFindings((await openDrawing()).filter((one) => one.targetId === 'db1'))[0]!
  expect(question.findings).toHaveLength(1)
  const linkOf: LinkToFinding = (one) => (one.targetId === 'db1' ? 'https://app.sruja.ai/#s=x' : null)
  const html = async (linkTo?: LinkToFinding) => drawn(<FindingCard open={false} onToggle={() => {}} question={question} about="Ledger" nameOf={(id) => id} leave={() => undefined} linkTo={linkTo} />)
  const offered = (markup: string) => markup.match(/<div class="finding__actions">[\s\S]*?<\/div><\/div>/)?.[0] ?? ''

  // Where no link is given, or none for this finding, the way to copy one is not even fetched.
  expect(offered(await html())).not.toContain('Copy link')
  expect(offered(await html(() => null))).not.toContain('Copy link')
  const withLink = offered(await html(linkOf))
  expect(withLink).toContain('aria-label="Copy link to this finding"')
  expect(withLink).toContain('class="icon-button"')
  // The link stands first in the row, before the other icon and the two actions.
  expect(withLink.indexOf('Copy link to this finding')).toBeLessThan(withLink.indexOf('Copy context for an agent'))
  expect(withLink.indexOf('Copy context for an agent')).toBeLessThan(withLink.indexOf('Answer with a comment'))
})

it('offers the link on each row of a card about several things, for the rows the version asks about, and not on the card', async () => {
  const question = mergeFindings((await openDrawing()).filter((one) => one.ruleId === 'core-db-no-backup'))[0]!
  expect(question.findings.map((one) => one.targetId)).toEqual(['db1', 'db2'])
  const linkOf: LinkToFinding = (one) => (one.targetId === 'db2' ? 'https://app.sruja.ai/#s=x' : null)
  const html = await drawn(<FindingCard open onToggle={() => {}} question={question} about="2 blocks" nameOf={(id) => id} leave={() => undefined} linkTo={linkOf} />)
  expect(html).not.toContain('Copy link to this finding')
  expect(html).toContain('aria-label="Copy link to the question about db2"')
  expect(html).not.toContain('Copy link to the question about db1')
  // Each row keeps its own action beside the way to copy the link.
  expect(html.indexOf('Copy link to the question about db2')).toBeLessThan(html.indexOf('Put the question about db2 aside'))
})

it('gives the link for what the version asks of the copy, and nothing for a finding the version does not ask', async () => {
  finding = { ruleId: 'core-single-instance-service', targetId: 'api', packId: 'core', severity: 'warn', question: '', why: '' }
  await vi.waitFor(() => expect(panel.draw()).toContain('data-link='))
  expect(panel.draw()).toContain(`data-link="http://localhost:3000/#s=${LINK}&amp;v=1&amp;m=${encodeURIComponent(madeAt)}&amp;d=orders&amp;r=core-single-instance-service&amp;t=api"`)
  // A finding of the copy alone, which the version does not ask, is given no link.
  finding = { ...finding, ruleId: 'core-single-instance-service', targetId: 'reports' }
  expect(panel.draw()).toContain('nothing')
  // A connection the version asks about is linked by its id.
  finding = { ...finding, ruleId: 'core-no-timeout', targetId: 'call' }
  await vi.waitFor(() => expect(panel.draw()).toContain('t=call'))
})

it('reads the version once, and asks for nothing more when the person returns to the page or a message of theirs is answered', async () => {
  finding = { ruleId: 'core-single-instance-service', targetId: 'api', packId: 'core', severity: 'warn', question: '', why: '' }
  await vi.waitFor(() => expect(panel.draw()).toContain('data-link='))
  expect(versionReads()).toBe(1)
  // Coming back to the page asks again, as every follower does, and is answered from what was read: the links never leave.
  wake()
  expect(panel.draw()).toContain('data-link=')
  for (let turn = 0; turn < 5; turn++) { await Promise.resolve(); panel.draw() }
  expect(versionReads()).toBe(1)
  expect(panel.draw()).toContain('data-link=')
  // A message of theirs being answered asks for nothing at all: it changes no finding.
  tellSendSettled()
  for (let turn = 0; turn < 5; turn++) { await Promise.resolve(); panel.draw() }
  expect(versionReads()).toBe(1)
  expect(panel.draw()).toContain('data-link=')
  for (let turn = 0; turn < 5; turn++) { await Promise.resolve(); panel.draw() }
  expect(versionReads()).toBe(1)
  expect(panel.draw()).toContain('data-link=')
})

it('gives nothing, and asks for nothing, where the copy is not bound to the link instance it came from', async () => {
  finding = { ruleId: 'core-single-instance-service', targetId: 'api', packId: 'core', severity: 'warn', question: '', why: '' }
  // An origin kept before bindings were, or by a path that could not read the link's making: it says which link and version, not which link instance.
  localStorage.removeItem(ORIGIN_MADE_KEY)
  expect(panel.draw()).toContain('nothing')
  for (let turn = 0; turn < 10; turn++) { await Promise.resolve(); panel.draw() }
  expect(versionReads()).toBe(0)
  expect(panel.draw()).toContain('nothing')
  // Bound as the opening would have bound it, the links come, and the version is read once.
  bindOriginTo(openId, madeAt)
  await vi.waitFor(() => expect(panel.draw()).toContain('data-link='))
  expect(versionReads()).toBe(1)
})

it('binds a copy this page opened or published without being told its link instance by the first reading of that link', async () => {
  finding = { ruleId: 'core-single-instance-service', targetId: 'api', packId: 'core', severity: 'warn', question: '', why: '' }
  // The latest version is opened, or the diagram published, with no `linkMadeAt` to hand: the origin says which link, and this page wrote it.
  localStorage.removeItem(ORIGIN_MADE_KEY)
  setOrigin(openId, { share: LINK, version: 1 })
  expect(originMadeAtOf(openId)).toBeNull()
  await vi.waitFor(() => expect(panel.draw()).toContain('data-link='))
  // The reading bound the copy to the instance the service named, so it holds after a reload too, and cost one read.
  expect(originMadeAtOf(openId)).toBe(madeAt)
  expect(versionReads()).toBe(1)
})

it('gives nothing where the service says the link was made at another time than the copy is bound to', async () => {
  finding = { ruleId: 'core-single-instance-service', targetId: 'api', packId: 'core', severity: 'warn', question: '', why: '' }
  await vi.waitFor(() => expect(panel.draw()).toContain('data-link='))
  // The link was stopped and its name given to a new one, whose version asks the same things: none of them is this copy's.
  // The reading is kept, so this costs no read: the binding is what it is checked against.
  const reads = versionReads()
  bindOriginTo(openId, '2026-12-21T10:00:00.000Z')
  await vi.waitFor(() => {
    panel.draw()
    expect(panel.draw()).toContain('nothing')
  })
  for (let turn = 0; turn < 10; turn++) { await Promise.resolve(); panel.draw() }
  expect(panel.draw()).toContain('nothing')
  expect(versionReads()).toBe(reads)
  expect(useUi.getState().toasts.filter((one) => one.tone !== 'success')).toEqual([])
  bindOriginTo(openId, madeAt)
  await vi.waitFor(() => expect(panel.draw()).toContain('data-link='))
  expect(versionReads()).toBe(reads)
})

it('gives nothing where nobody is signed in, a version not yet read cannot be read, or the diagram came from no team link', async () => {
  finding = { ruleId: 'core-single-instance-service', targetId: 'api', packId: 'core', severity: 'warn', question: '', why: '' }
  await vi.waitFor(() => expect(panel.draw()).toContain('data-link='))
  const reads = versionReads()
  firebaseAuthIs(auth(null) as typeof ORIGINAL)
  await vi.waitFor(() => expect(panel.draw()).toContain('nothing'))
  // The same account back again is answered from what it read: nothing is asked of the service.
  firebaseAuthIs(auth('ana') as typeof ORIGINAL)
  await vi.waitFor(() => expect(panel.draw()).toContain('data-link='))
  expect(versionReads()).toBe(reads)
  // Another account is not handed the first one's reading: it reads for itself, and the service has nothing for it.
  firebaseAuthIs(auth('zed') as typeof ORIGINAL)
  await vi.waitFor(() => expect(panel.draw()).toContain('nothing'))
  expect(versionReads()).toBe(reads + 1)
  firebaseAuthIs(auth('ana') as typeof ORIGINAL)
  await vi.waitFor(() => expect(panel.draw()).toContain('data-link='))
  // A version that is not kept is read again each time it is asked for: what could not be read is not kept.
  setOrigin(openId, { share: LINK, version: 2 })
  const version2Reads = () => asked.filter((url) => url.endsWith(`/s/${LINK}/versions/2`)).length
  // The origin is read as the review draws, so each ask here draws first.
  await vi.waitFor(() => {
    panel.draw()
    expect(version2Reads()).toBe(1)
  })
  expect(panel.draw()).toContain('nothing')
  // Coming back to the page asks again, so a version that appeared since is found.
  wake()
  await vi.waitFor(() => {
    panel.draw()
    expect(version2Reads()).toBe(2)
  })
  // The link is stopped here: with the origin gone, the links go too, nothing listens for the page any more, and nothing is asked.
  const added = () => vi.mocked(document.addEventListener).mock.calls.filter(([name]) => name === 'visibilitychange').length
  const removed = () => vi.mocked(document.removeEventListener).mock.calls.filter(([name]) => name === 'visibilitychange').length
  expect(added()).toBeGreaterThan(removed())
  forgetOrigin(openId)
  await vi.waitFor(() => expect(panel.draw()).toContain('nothing'))
  // Every listener the review had on the page is taken off: nothing is left to ask with.
  expect(removed()).toBe(added())
  for (let turn = 0; turn < 5; turn++) { await Promise.resolve(); panel.draw() }
  expect(version2Reads()).toBe(2)
  expect(versionReads()).toBe(reads + 1)
  // Nothing was said to the person beyond the opening of the copy: a card that offers no link is not a problem to tell of.
  expect(useUi.getState().toasts.filter((one) => one.tone !== 'success')).toEqual([])
})
