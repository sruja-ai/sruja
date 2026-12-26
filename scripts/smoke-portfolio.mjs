// Run with VITE_TEAM_DISCUSSION=1 VITE_VERSION_REVIEW=1 node scripts/smoke-portfolio.mjs. The browser uses the share routes
// with synthetic identities and an in-memory store. No Firebase project is needed.
import { checkAccessReview, routeMyLinks } from './smoke-access-review.mjs'
import { checkAgendaReset, checkTaskAgenda } from './smoke-task-agenda.mjs'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { answer } from '../server/src/service.ts'
import { shareRecords } from '../server/src/shareRecords.ts'
import { checkPortfolioHistory } from './smoke-portfolio-history.mjs'
import { aFakeDb } from '../server/test/shareDb.ts'
import { checkReserve } from './smoke-capacity-reserve.mjs'

import { checkControls, controlFixture } from './smoke-control-worklist.mjs'

const id = 'abcdefghijklmnop'
const emulator = process.env.FIRESTORE_EMULATOR_HOST
let db
let store = aFakeDb()
if (emulator) {
  assert.match(emulator, /^127[.]0[.]0[.]1:[0-9]+$/)
  const { Firestore } = createRequire(new URL('../server/package.json', import.meta.url))('@google-cloud/firestore')
  const { firestoreShareDb } = await import('../server/src/firestoreShareDb.ts')
  db = new Firestore({ projectId: 'demo-talk-' + Date.now() })
  store = firestoreShareDb(db)
}
const service = {
  RECORDS: shareRecords(store), FEEDBACK_WRITES: true, REVIEW_WRITES: true,
  clientAddress: () => '192.0.2.1',
  SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} },
  verifyFirebase: async uid => ({ uid, email: uid + '@example.org', emailVerified: true, hd: 'example.org', authTime: Date.now() / 1000, signInProvider: 'google.com' }),
}
async function publish(version, team = 'Commerce') {
  const diagram = {
    policies: [controlFixture],
    version: 1, layout: {}, packs: [], dismissed: [], about: { owner: team },
    nodes: [{ id: 'tiny', name: 'Batch', type: 'service', props: { instances: 3, requestsPerSecond: 0.1 } },
      { id: 'a', name: 'Store', type: 'service', props: { instances: 2, requestsPerSecond: 160 } },
      { id: 'b', name: version ? 'Ledger' : 'Payments', type: 'service', props: {} }],
    edges: [{ id: 'pay', from: 'a', to: 'b', props: {} }],
  }
  const result = await answer(new Request('https://share.example/s/' + id, {
    method: 'PUT', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json', ...(version && { 'If-Match': String(version) }) },
    body: JSON.stringify({ diagram, days: 30, title: 'Checkout', audience: 'workspace' }),
  }), service)
  assert.ok(result.ok, String(result.status))
}
const vite = await createServer({ plugins: [{
  name: 'portfolio-harness',
  resolveId(id) { if (id === '/portfolio-react.js') return id },
  load(id) { if (id === '/portfolio-react.js') return "import { createElement } from 'react'; import { createRoot } from 'react-dom/client'; export { createElement, createRoot }" },
}], server: { host: '127.0.0.1', port: 0, hmr: false }, optimizeDeps: { include: ['react', 'react-dom/client'] } })
let browser
try {
  await publish()
  await vite.listen()
  browser = await chromium.launch()
  const errors = []
  async function open(uid) {
    const page = await browser.newPage({ hasTouch: true, viewport: { width: 390, height: 844 } })
    page.setDefaultTimeout(6000)
    await routeMyLinks(page, service)
    page.on('pageerror', error => errors.push(error))
    await page.route(/\/(s\/|directory\?)/, async route => {
      const req = route.request()
      const response = await answer(new Request('https://share.example' + new URL(req.url()).pathname + new URL(req.url()).search, {
        headers: { Authorization: req.headers().authorization, 'Content-Type': 'application/json' },
        method: req.method(), body: req.postData(),
      }), service)
      await route.fulfill({ status: response.status, body: await response.text(), contentType: 'application/json' })
    })
    await page.route('**/portfolio-test', route => route.fulfill({ contentType: 'text/html', body: '<meta name="viewport" content="width=device-width"><div id="root"></div>' }))
    await page.goto(vite.resolvedUrls.local[0] + 'portfolio-test')
    await page.evaluate(async ({ uid, id }) => {
      const { createElement, createRoot } = await import('/portfolio-react.js')
      const { firebaseAuthIs } = await import('/src/io/firebaseAuth.ts')
      const { shareServiceIs } = await import('/src/io/shareRequest.ts')
      const { LinkAccess } = await import('/src/panels/LinkAccessControl.tsx')
      let user = { uid, hd: 'example.org', email: uid + '@example.org' }
      const listeners = new Set()
      firebaseAuthIs({ available: true, current: () => user, idToken: async () => user.uid, whenChanged: fn => {
        listeners.add(fn)
        fn(user)
        return () => listeners.delete(fn)
      } })
      window.switchUser = () => {
        user = { uid: 'other', email: 'other@example.org', hd: 'example.org' }
        for (const notify of [...listeners]) notify(user)
      }
      shareServiceIs(location.origin)
      const root = createRoot(document.querySelector('#root'))
      root.render(createElement(LinkAccess, { id }, (_, controls) => controls))
      window.startDiscussion = async () => {
        const { DiscussionSheet } = await import('/src/panels/DiscussionSheet.tsx')
        const { useUi } = await import('/src/state/ui.ts')
        const { fetchLinkFeedback, sendLinkFeedback } = await import('/src/io/teamFeedback.ts')
        const info = await fetchLinkFeedback(id, uid)
        const created = await sendLinkFeedback(id, { action: 'start', version: 1, linkMadeAt: info.value.linkMadeAt, anchor: { kind: 'link' }, text: 'Test the recovery path?' }, uid)
        useUi.setState({ discussionThread: { share: id, title: 'Checkout', thread: created.value.id } })
        root.render(createElement(DiscussionSheet))
      }
      window.openLibrary = async () => {
        await import('/src/styles/tokens.css')
        await import('/src/styles/base.css')
        await import('/src/styles/app-bar.css')
        await import('/src/styles/app-panels.css')
        await import('/src/panels/inspector.css')
        await import('/src/styles/app-overlays.css')
        await import('/src/panels/sheets.css')
        const { Library } = await import('/src/panels/Library.tsx')
        const { useUi } = await import('/src/state/ui.ts')
        const { useDiagram } = await import('/src/state/store.ts')
        const { useDiagrams } = await import('/src/state/diagrams.ts')
        useDiagrams.setState({ id: 'device', name: 'Local design' })
        const { ACCESS } = await import('/src/testing/policyRecords.ts')
        const policies = [{ ...ACCESS, rules: [{ ...ACCESS.rules[0], control: { owner: 'Risk', reviewBy: '2020-02-29' } }] }]
        useDiagram.setState({ model: { version: 1, policies, nodes: [{ id: 'svc', name: 'Internal', type: 'service', props: {} }],
          edges: [], layout: {}, packs: [], dismissed: [], about: { owner: 'Platform' } } })
        useUi.getState().setLibrary(true)
        const { DiscussionSheet } = await import('/src/panels/DiscussionSheet.tsx')
        const Discussion = () => useUi(state => state.discussion) ? createElement(DiscussionSheet) : null
        root.render(createElement('div', null, createElement(Library), createElement(Discussion)))
      }
    }, { uid, id })

    return page
  }

  const reviewer = await open('qa')
  const owner = await open('owner')
  await owner.getByText('Add multiple readers').click()
  const emails = Array.from({ length: 100 }, (_, i) => 'user' + i + '@example.org')
  const input = owner.getByLabel('Workspace emails')
  await input.fill('OWNER@example.org outsider@elsewhere.example user0@example.org')
  await owner.getByText('Check these addresses · owner@example.org, outsider@elsewhere.example').waitFor()
  assert.ok(await owner.getByText('Add 3 readers').isDisabled())
  await input.fill(emails.join('\n'))
  await owner.getByText('Add 100 readers').click()
  await owner.getByText(/100 of 100 readers/).waitFor()
  assert.equal(await input.inputValue(), '')
  await owner.getByLabel('Find a reader').fill('user99')
  await owner.getByRole('button', { name: 'Remove reader user99@example.org' }).waitFor()
  assert.equal(await owner.getByRole('button', { name: /^Remove reader / }).count(), 1)
  await checkAccessReview(owner, id)
  const listed = await answer(new Request('https://share.example/s/' + id + '/listing', {
    method: 'PUT', headers: { Authorization: 'Bearer owner' },
  }), service)
  assert.equal(listed.status, 200)
  const author = await open('engineer')
  await author.evaluate(() => window.startDiscussion())
  await author.getByText('Add follow-up').click()
  await author.getByLabel('Owner', { exact: true }).fill('Recovery team')
  await author.getByLabel('Due date', { exact: true }).fill('2020-03-01')
  await author.getByLabel('Task', { exact: true }).fill('Confirm deduplication')
  await author.getByText('Save follow-up').click()
  await author.getByText('Edit follow-up').waitFor()
  await author.getByLabel('Search threads').fill('Recovery team')
  await author.getByText('Confirm deduplication', { exact: true }).waitFor()
  await author.getByText('Verify follow-up').click()
  await author.getByLabel('What did you verify on v1?').fill('Outdated result')
  const review = async (uid, change) => {
    const response = await answer(new Request('https://share.example/s/' + id + '/review', {
      method: change ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + uid, 'Content-Type': 'application/json' },
      body: JSON.stringify(change),
    }), service)
    assert.ok(response.ok, await response.clone().text())
    return response.json()
  }
  const { linkMadeAt } = await review('owner')
  await review('owner', { action: 'request', version: 1, linkMadeAt, reviewers: ['qa@example.org', 'security@example.org'], note: 'Private review note' })
  const viewer = await review('user99')
  assert.equal(viewer.reviews[0].canDecide, false)
  assert.equal(viewer.reviews[0].mine, null)
  assert.deepEqual(viewer.reviews[0].reviewers.map(person => person.by).sort(), ['qa@example.org', 'security@example.org'])
  // A restriction can leave the assigned reviewers outside a full reader list.
  async function setAudience(audience) {
    const response = await answer(new Request('https://share.example/s/' + id + '/access', {
      method: 'POST', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'set-audience', audience }),
    }), service)
    assert.equal(response.status, 200)
  }
  await setAudience('named')
  const handover = await open('owner')
  await handover.evaluate(() => window.openLibrary())
  await handover.getByRole('button', { name: 'Review teammate access' }).click()
  const search = handover.getByRole('region', { name: 'Teammate access' })
  await search.getByLabel('Teammate email').fill('QA@example.org')
  await search.getByLabel(/Include pending version reviews/).check()
  await search.getByText('Check access').click()
  await search.getByText('Decision pending on v1').waitFor()
  await search.getByText(/1 with this address/).waitFor()
  assert.doesNotMatch(await search.innerText(), /security@example.org|Private review note/)
  await search.getByLabel(/Include pending version reviews/).uncheck()
  assert.equal(await search.getByText('Decision pending on v1').count(), 0)
  await handover.close()
  const manager = await open('owner')
  await manager.evaluate(() => window.openLibrary())
  await manager.getByRole('button', { name: 'System portfolio' }).click()
  await manager.getByRole('button', { name: 'Workspace directory' }).click()
  await manager.getByLabel(/Include version approvals/).check()
  await manager.getByText('Scan listed systems').click()
  await manager.getByText(/Reviewer access missing on 1 link/).waitFor()
  await manager.getByLabel('Follow-up').selectOption({ label: 'Reviewer access missing' })
  await manager.locator('summary').filter({ hasText: 'Checkout' }).click()
  await manager.getByText(/2 awaiting access/).waitFor()
  await manager.close()
  await setAudience('workspace')
  await checkControls(open)
  await review('qa', { action: 'approve', version: 1, linkMadeAt, reason: 'Private signoff' })
  await review('security', { action: 'approve', version: 1, linkMadeAt, reason: 'Private signoff' })
  await reviewer.evaluate(() => window.openLibrary())
  await reviewer.getByRole('button', { name: 'System portfolio' }).click()
  await reviewer.getByText(/Policy deadlines · 1 past due/).click()
  await reviewer.getByLabel('Show past deadlines and').selectOption('7')
  await reviewer.getByText(/2020-02-29 · Control review/).waitFor()
  await reviewer.locator('.portfolio__workload').getByText(/access\/readers · Risk/).waitFor()
  for (const width of [1280, 390]) {
    await reviewer.setViewportSize({ width, height: 844 })
    assert.ok(await reviewer.locator('.portfolio').evaluate(el => el.scrollWidth <= el.clientWidth + 1))
  }
  await reviewer.locator('summary').filter({ hasText: 'Local design' }).click()
  await reviewer.getByRole('button', { name: 'Review Local design' }).waitFor()
  await reviewer.getByRole('button', { name: 'Workspace directory' }).click()
  assert.equal(await reviewer.getByText('Local design', { exact: true }).count(), 0)
  await reviewer.getByLabel(/Include open tasks/).check()
  await reviewer.getByLabel(/Include version approvals/).check()
  await reviewer.getByText('Scan listed systems').click()
  await reviewer.locator('summary').filter({ hasText: 'Checkout' }).click()
  await reviewer.getByText(/v1 · Approved · 2\/2 approved/).waitFor()
  await reviewer.getByText('Recovery team · due 2020-03-01 · v1').waitFor()
  await reviewer.getByText(/Workload by owner/).click()
  await reviewer.getByRole('button', { name: 'Filter tasks for Recovery team', exact: true }).click()
  await reviewer.getByText('Matching tasks (1)').waitFor()
  await checkTaskAgenda(reviewer)
  assert.equal(await reviewer.getByText(/Recovery team QA · due/).count(), 0)
  await reviewer.getByText('Clear task owner').click()
  await reviewer.locator('select[name=portfolio-issue]').selectOption({ label: 'Overdue follow-ups' })
  await reviewer.getByText('Workload by owner · 1 open · 1 overdue').waitFor()
  assert.equal(await reviewer.getByText(/Store · 160 req/).count(), 0)
  await reviewer.getByText(/Plan peak traffic/).click()
  await reviewer.getByText(/Store · 160 req/).waitFor()
  assert.equal(await reviewer.locator('.portfolio__row').count(), 0)
  const scenarios = reviewer.getByRole('table', { name: 'Traffic scenarios for the shown systems' })
  const peak = scenarios.getByRole('button', { name: 'Use 3× peak' })
  const box = await peak.boundingBox()
  assert.ok(box && box.height >= 44 && box.width >= 44, 'Peak control is too small to tap')
  await peak.tap()
  assert.equal(await reviewer.getByLabel('Peak multiplier').inputValue(), '3')
  const triple = scenarios.locator('tbody tr').filter({ has: reviewer.getByText('3×', { exact: true }) })
  assert.deepEqual(await triple.locator('td').allTextContents(), ['1 of 2', '1', '3'])
  await reviewer.getByText('Individual service targets (0)').click()
  await reviewer.getByLabel('Scanned service').selectOption('1')
  await reviewer.getByLabel('Measured req/s per instance').fill('0')
  assert.equal(await reviewer.getByRole('button', { name: 'Apply target' }).isDisabled(), true)
  await reviewer.getByLabel('Measured req/s per instance').fill('240')
  await reviewer.getByRole('button', { name: 'Apply target' }).click()
  await reviewer.getByText(/Store · 480 req.*0 more at target · Target 240/).waitFor()
  assert.deepEqual(await triple.locator('td').allTextContents(), ['0 of 2', '1', '0'])
  await checkReserve(reviewer, triple)
  await reviewer.getByText('Individual service targets (1)').click()
  await reviewer.getByRole('button', { name: /Remove target for .*Store/ }).click()
  await reviewer.getByText('Individual service targets (0)').click()
  await reviewer.getByLabel('Peak multiplier').selectOption('3')
  await reviewer.getByText(/Store · 480 req.*3 more/).waitFor()
  await reviewer.getByLabel('Target req/s per instance').fill('0.1')
  await reviewer.getByText('Batch · 0.3 req/s · 3 instances · 0 more at target').waitFor()
  await reviewer.getByLabel('Target req/s per instance').fill('100')
  await reviewer.getByText(/Store · 480 req.*3 more/).waitFor()
  assert.equal(await reviewer.locator('select[name=portfolio-issue] option').filter({ hasText: 'No recorded services' }).count(), 1)
  for (const [width, height] of [[1440, 900], [320, 568], [390, 844]]) {
    await reviewer.setViewportSize({ width, height })
    await scenarios.scrollIntoViewIfNeeded()
    assert.equal(await reviewer.locator('.portfolio').evaluate(el => el.scrollWidth <= el.clientWidth + 1), true)
    assert.equal(await scenarios.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true)
  }
  if (process.env.PORTFOLIO_SCREENSHOT) await reviewer.screenshot({ path: process.env.PORTFOLIO_SCREENSHOT })
  assert.equal(await reviewer.locator('.portfolio').evaluate(el => el.scrollWidth <= el.clientWidth + 1), true)
  await reviewer.getByLabel('Follow-up').selectOption({ label: 'No owner' })
  await reviewer.getByText('No matching systems.').waitFor()
  assert.equal(await scenarios.count(), 0)
  await reviewer.getByLabel('Follow-up').selectOption({ label: 'Unknown service load' })
  const waiting = reviewer.waitForEvent('download')
  await reviewer.getByText('Download shown rows').click()
  const file = await waiting
  const { readFile } = await import('node:fs/promises')
  const report = JSON.parse(await readFile(await file.path(), 'utf8'))
  assert.deepEqual(report.trafficScenarios.map(item => item.extra), [0, 2, 3, 6, 14])
  assert.ok(report.trafficScenarios.every(item => item.unknown === 1))
  assert.equal(report.systems[0].overdueFollowUps, 1)
  assert.deepEqual(report.systems[0].standing, { outcome: 'approved', total: 2, approved: 2, changes: 0, lastApproved: 1 })
  assert.doesNotMatch(JSON.stringify(report), /@example.org|Private signoff|Private review note|linkMadeAt/)
  assert.equal(JSON.stringify(report).includes('Recovery team'), false)
  assert.equal(JSON.stringify(report).includes('Confirm deduplication'), false)
  assert.equal(report.systems[0].owner, 'Commerce')
  assert.equal(report.systems[0].diagrams[0].plan.find(service => service.name === 'Store').extra, 3)
  assert.equal(JSON.stringify(report).includes(id), false)
  assert.equal(JSON.stringify(report).includes('Local design'), false)
  await reviewer.getByRole('button', { name: 'Maintenance', exact: true }).click()
  assert.equal(await reviewer.getByLabel('Follow-up').inputValue(), '')
  await reviewer.getByText('Plan peak traffic').click()
  assert.equal(await reviewer.getByLabel('Peak multiplier').inputValue(), '3')
  await publish(report.systems[0].version, 'Platform')
  await reviewer.getByText('Scan listed systems').click()
  await reviewer.getByText(/0 approved · 0 pending · 0 with changes requested · 1 not requested/).waitFor()
  await reviewer.getByLabel('Follow-up').selectOption({ label: 'Version newer than approval' })
  await reviewer.getByText('Compare earlier report').click()
  const baseline = reviewer.locator('input[name=portfolio-baseline]')
  await baseline.setInputFiles({ name: 'report.json', mimeType: 'application/json', buffer: Buffer.from('{') })
  await reviewer.getByText(/Could not read this file/).waitFor()
  await baseline.setInputFiles({ name: 'report.json', mimeType: 'application/json', buffer: await readFile(await file.path()) })
  await reviewer.getByText('Owner · Commerce → Platform').waitFor()
  await reviewer.getByText(/→ v2 · No review requested · Last approved v1/).waitFor()
  await reviewer.getByText(/1 changed · 1 matched/).waitFor()
  assert.equal(await reviewer.locator('.portfolio').evaluate(el => el.scrollWidth <= el.clientWidth + 1), true)
  await reviewer.getByText('Leadership brief', { exact: true }).click()
  const preview = reviewer.locator('.portfolio__brief')
  await preview.waitFor()
  const summary = await preview.textContent()
  assert.match(summary, /1 unique name match · 1 with recorded changes/)
  assert.match(summary, /With overdue tasks · 1 → 1 of 1 compared/)
  assert.match(summary, /1 open task · 1 overdue/)
  assert.doesNotMatch(summary, /Checkout|Commerce|Store|Batch|Recovery team|Platform|@example.org|Private|Confirm deduplication/)
  assert.ok(!summary.includes(id))
  const downloading = reviewer.waitForEvent('download')
  await reviewer.getByText('Download brief').click()
  const brief = await downloading
  assert.equal(brief.suggestedFilename(), 'portfolio-brief.txt')
  assert.equal(await readFile(await brief.path(), 'utf8'), summary)
  await checkPortfolioHistory(reviewer, report)
  for (const width of [1440, 320, 390]) {
    await reviewer.setViewportSize({ width, height: 844 })
    assert.ok(await preview.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
    assert.ok(await reviewer.locator('.portfolio').evaluate(el => el.scrollWidth <= el.clientWidth + 1))
  }
  await reviewer.getByText('Clear comparison').click()
  await reviewer.waitForFunction(() => !document.querySelector('.portfolio__brief').textContent.includes('CHANGE SINCE'))
  assert.equal(await reviewer.getByText('Owner · Commerce → Platform').count(), 0)
  await checkAgendaReset(reviewer)
  await reviewer.locator('summary').filter({ hasText: 'Local design' }).click()
  await reviewer.getByRole('button', { name: 'Review Local design' }).click()
  await reviewer.getByRole('dialog').waitFor({ state: 'hidden' })
  if (process.env.VITE_VERSION_REVIEW === '1') {
    const lead = await open('lead')
    await lead.evaluate(() => window.openLibrary())
    await lead.getByRole('button', { name: 'System portfolio' }).click()
    await lead.getByRole('button', { name: 'Workspace directory' }).click()
    await lead.getByLabel(/Include version approvals/).check()
    await lead.getByText('Scan listed systems').click()
    await lead.locator('summary').filter({ hasText: 'Checkout' }).click()
    const reader = await open('reader')
    await reader.evaluate(() => window.openLibrary())
    await reader.getByRole('button', { name: 'System portfolio' }).click()
    await reader.getByRole('button', { name: 'Workspace directory' }).click()
    await reader.getByText('Scan listed systems').click()
    await reader.locator('summary').filter({ hasText: 'Checkout' }).click()
    const maintainer = await open('qa')
    await maintainer.evaluate(() => window.openLibrary())
    await maintainer.getByRole('button', { name: 'System portfolio' }).click()
    await maintainer.getByRole('button', { name: 'Workspace directory' }).click()
    await maintainer.getByText('Scan listed systems').click()
    const reason = maintainer.locator('.queue__reason').filter({ hasText: 'Never reviewed' }).first()
    await reason.waitFor()
    // Another publish must not redirect the reviewer away from the scanned version.
    await publish(2, 'Platform')
    await reason.tap()
    await maintainer.getByRole('dialog').waitFor({ state: 'hidden' })
    assert.deepEqual(await maintainer.evaluate(async () => {
      const { teamOriginOf } = await import('/src/state/teamOrigin.ts')
      const { useDiagrams } = await import('/src/state/diagrams.ts')
      const { useUi } = await import('/src/state/ui.ts')
      return [teamOriginOf(useDiagrams.getState().id), useUi.getState().tab]
    }), [{ share: id, version: 2 }, 'properties'])
    await reader.getByRole('button', { name: 'Open copy of v2' }).click()
    await reader.getByRole('dialog').waitFor({ state: 'hidden' })
    assert.deepEqual(await reader.evaluate(async () => {
      const { teamOriginOf } = await import('/src/state/teamOrigin.ts')
      const { useDiagrams } = await import('/src/state/diagrams.ts')
      const { useUi } = await import('/src/state/ui.ts')
      return [teamOriginOf(useDiagrams.getState().id), useUi.getState().versionReview]
    }), [{ share: id, version: 2 }, false])
    await lead.getByRole('button', { name: 'Review published v2' }).click()
    await lead.waitForFunction(async () => (await import('/src/state/ui.ts')).useUi.getState().versionReview)
    assert.deepEqual(await lead.evaluate(async () => {
      const { teamOriginOf } = await import('/src/state/teamOrigin.ts')
      const { useDiagrams } = await import('/src/state/diagrams.ts')
      return teamOriginOf(useDiagrams.getState().id)
    }), { share: id, version: 2 })
  }
  await author.getByText('Verify v1 and resolve').click()
  await author.getByText(/The version or task changed/).waitFor()
  await author.getByText('Cancel verification').click()
  await author.getByText('Verify follow-up').click()
  const latest = process.env.VITE_VERSION_REVIEW === '1' ? 3 : 2
  await author.getByLabel('What did you verify on v' + latest + '?').fill('One receipt after retry')
  await author.getByText('Verify v' + latest + ' and resolve').click()
  await author.getByText('Resolved (1)', { exact: true }).click()
  await author.getByText('Task history').click()
  await author.getByText('Verified on v' + latest + ' · One receipt after retry').waitFor()
  assert.equal(await author.getByText('Outdated result').count(), 0)
  await author.close()
  assert.deepEqual(errors, [])
  console.log('Portfolio · local and Workspace, 100 readers, scaling and export passed')
} finally {
  await browser?.close()
  await vite.close()
  await db?.terminate()
}
