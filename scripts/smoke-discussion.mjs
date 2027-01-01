import assert from 'node:assert/strict'
import { resumeIfLanded } from './smoke-landing.mjs'
import { createServer } from 'vite'

export const LINK = 'abcdefghijklmnop'
export const DOMAIN = 'acme.example'
const FIXTURE_PATH = '/smoke-discussion-fixture.js'
export const SERVICE = 'https://share.example'

// The app with a test-only sign-in, and the open diagram marked as a copy of version 1 of the link.
export const fixture = {
  name: 'smoke-discussion-fixture',
  transformIndexHtml: {
    order: 'pre',
    handler: () => [{ tag: 'script', attrs: { type: 'module', src: FIXTURE_PATH }, injectTo: 'head-prepend' }],
  },
  resolveId: (id) => id === FIXTURE_PATH ? '\0' + FIXTURE_PATH : null,
  load(id) {
    if (id !== '\0' + FIXTURE_PATH) return null
    return `
      import { firebaseAuthIs } from '/src/io/firebaseAuth.ts'
      import { shareServiceIs } from '/src/io/share.ts'
      import { useDiagrams } from '/src/state/diagrams.ts'
      import { setOrigin } from '/src/state/teamLinks.ts'

      let user = null
      const listeners = new Set()
      const signIn = (uid, personal = false) => {
        user = uid === null ? null : personal ? { uid, hd: null, personalGoogle: true, email: uid + '@mail.example' } : { uid, hd: '${DOMAIN}', email: uid + '@${DOMAIN}' }
        sessionStorage.setItem('smoke-user', uid ?? '')
        for (const heard of [...listeners]) heard(user)
        // Also tells the parts that wait for a sign-in without loading Firebase.
        firebaseAuthIs(auth)
      }
      const auth = {
        available: true, current: () => user, idToken: async () => user?.uid ?? null,
        whenChanged: (heard) => { listeners.add(heard); heard(user); return () => listeners.delete(heard) },
        signOut: async () => {
          if (window.discussionSmoke.refuseSignOut) throw new Error('offline')
          signIn(null)
        },
      }
      signIn(sessionStorage.getItem('smoke-user') || null)
      shareServiceIs(location.origin + '/test-share')
      window.discussionSmoke = {
        signIn,
        cameFromLink: () => setOrigin(useDiagrams.getState().id, { share: '${LINK}', version: 1 }),
        countCopies: () => useDiagrams.getState().listing.length,
        sharedText: () => useDiagrams.getState().toTeamJson(true),
      }
    `
  },
}

export const block = (id, name) => ({ id, type: 'service', name, props: {} })
export const drawing = (nodes, edges = []) => ({
  version: 1, nodes, edges, dismissed: [], packs: [],
  layout: Object.fromEntries(nodes.map(({ id }, at) => [id, { x: at * 400, y: 0, w: 200, h: 64 }])),
})
export const FIRST = drawing([block('api', 'Orders API'), block('ledger', 'Ledger')], [{ id: 'call', from: 'api', to: 'ledger', props: {} }])
// The next version gives the id of the API to another block, and no longer has the connection.
const SECOND = drawing([block('api', 'Reports')])
export const bundle = (model) => ({ version: 2, diagrams: [{ id: 'orders', name: 'Orders', model }] })

/** The share service over a database in memory, with a link of one version for ana, who owns it, and ben, its reader. `over` adds what a walk needs, such as a Slack provider standing in for Slack. */
export async function startService(vite, initial = FIRST, over = {}) {
  const load = (path) => vite.ssrLoadModule(path)
  const { fakeTeamService } = await load('/src/testing/teamService.ts')
  const { sendTeamShare } = await load('/src/io/teamPublish.ts')
  const { shareFetchIs, shareServiceIs } = await load('/src/io/share.ts')
  const { changeLinkAccess } = await load('/src/io/teamAccess.ts')
  const service = fakeTeamService(Date.now, false, over)
  for (const uid of ['ana', 'ben', 'cat']) service.signUp(uid, DOMAIN)
  service.signUp('eve', 'other.example')
  shareServiceIs(SERVICE)
  shareFetchIs(service.request)
  const publish = async (diagram, lastSeen) =>
    assert.equal((await sendTeamShare(LINK, { title: 'Orders', days: 30, note: '', summary: '', lastSeen, diagram, audience: 'named' }, 'ana')).ok, true)
  const access = async (action, uid = 'ben') => assert.equal((await changeLinkAccess(LINK, { action, email: `${uid}@${DOMAIN}` }, 'ana')).ok, true)
  await publish(bundle(initial), null)
  await access('add-reader')
  return { request: service.request, publish, access, load }
}

/** Opens the copy of version 1 as this person, in a window of their own. */
async function join(browser, url, service, uid, phone) {
  const context = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true } : { viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  // The walk runs inside the full suite, where the service's own rounds share the machine with the other checks.
  page.setDefaultTimeout(20_000)
  const person = { page, context, errors: [], writes: [], offline: false }
  page.on('console', message => {
    if (message.text().includes('Encountered two children with the same key')) person.errors.push(message.text())
  })
  page.on('pageerror', (error) => person.errors.push(error.message))
  await page.route('**/test-share/**', async (route) => {
    const asked = route.request()
    if (person.offline) return route.abort('failed')
    const path = asked.url().split('/test-share')[1]
    const isWrite = asked.method() !== 'GET'
    if (isWrite) person.writes.push(path)
    // Slow enough that a block could be clicked before the version is on show.
    if (path.includes('/versions/')) await new Promise((done) => setTimeout(done, 300))
    const answer = await service.request(SERVICE + path, {
      method: asked.method(), headers: { Authorization: asked.headers().authorization ?? '' }, ...(isWrite ? { body: asked.postData() } : {}),
    })
    return route.fulfill({ status: answer.status, contentType: 'application/json', body: await answer.text() })
  })
  await page.goto(`${url}?example=orders`)
  await resumeIfLanded(page)
  await page.evaluate((who) => { window.discussionSmoke.cameFromLink(); window.discussionSmoke.signIn(who) }, uid)
  person.dialog = page.getByRole('dialog', { name: 'Team discussion' })
  person.opener = page.getByRole('button', { name: /^More/ }).first()
  person.act = (control) => phone ? control.tap() : control.press('Enter')
  person.open = async () => {
    await person.act(person.opener)
    // The sheet's rows re-render while the page behind them moves; the ask goes to the row itself, wherever it now stands.
    const row = page.getByRole('button', { name: /^Team discussion/ })
    await row.dispatchEvent('click')
    await person.dialog.getByRole('button', { name: 'Check again' }).waitFor()
  }
  person.button = (name) => person.dialog.getByRole('button', { name })
  person.thread = (text) => person.dialog.locator('.discussion__thread').filter({ hasText: text })
  await person.open()
  return person
}

async function ask(person, about, text) {
  await person.act(person.button('Ask a question'))
  if (about) await person.dialog.getByRole('radio', { name: about }).check()
  await person.dialog.getByLabel('Your question').fill(text)
  await person.act(person.button('Send question'))
  await person.thread(text).waitFor()
}

async function twoPeople(browser, url, service) {
  const ana = await join(browser, url, service, 'ana', false)
  const ben = await join(browser, url, service, 'ben', true)
  try {
    await ask(ben, 'The whole link', 'Who is on call?')
    await ana.act(ana.button('Check again'))

    // Both answer at the same moment, without publishing. Neither answer is lost.
    for (const person of [ana, ben]) {
      await person.act(person.button('Reply: Whole link'))
      await person.dialog.getByLabel('Your reply').fill(person === ana ? 'The platform team.' : 'Also at night?')
    }
    await Promise.all([ana, ben].map((person) => person.act(person.button('Send reply'))))
    for (const person of [ana, ben]) {
      await person.button('Reply: Whole link').waitFor()
      await person.act(person.button('Check again'))
      for (const text of ['The platform team.', 'Also at night?']) await person.thread('Who is on call?').getByText(text).waitFor()
    }

    // A version that gives the id to another block does not move the thread.
    await ana.act(ana.button('Open version 1: Whole link'))
    await ana.dialog.waitFor({ state: 'detached' })
    await ana.page.locator('.react-flow__node').filter({ hasText: 'Orders API' }).click()
    await ana.open()
    await ask(ana, 'Orders API', 'Does this keep names?')
    await ana.act(ana.button('Ask a question'))
    await ana.dialog.getByRole('radio', { name: 'A scenario or step' }).check()
    assert(await ana.button('Send question').isDisabled())
    await ana.dialog.getByLabel('Scenario in version 1').selectOption('checkout')
    await ana.dialog.getByRole('combobox', { name: 'Step', exact: true }).selectOption('paid')
    await ana.dialog.getByLabel('Your question').fill('Can the buyer retry?')
    await ana.act(ana.button('Send question'))
    await ana.thread('Can the buyer retry?').waitFor()
    const shared = await ana.page.evaluate(() => window.discussionSmoke.sharedText())
    assert(!/Who is on call|Does this keep names/.test(shared), 'The discussion got into the shared file')
    await service.publish(bundle(SECOND), 1)
    await ben.act(ben.button('Check again'))
    await ben.act(ben.button('Show in version 1: Step 2 · Checkout'))
    await ben.dialog.waitFor({ state: 'detached' })
    const number = ben.page.locator('.flows__step.is-chosen .flows__number').filter({ hasText: /^2$/ })
    await number.waitFor()
    assert.equal(await ben.page.getByLabel('Caption of step 2').inputValue(), 'Record payment')
    assert(await number.evaluate((element) => {
      const rect = element.getBoundingClientRect()
      return element.contains(document.elementFromPoint(rect.left + 4, rect.top + 4))
    }), 'The phone hid the step behind another panel')
    await ben.open()
    const about = ben.thread('Does this keep names?')
    await about.getByText('Version 1, an earlier one').waitFor()
    await ben.act(about.getByRole('button', { name: 'Show in version 1: Orders API' }))
    await ben.dialog.waitFor({ state: 'detached' })
    await ben.page.locator('.react-flow__node.selected').filter({ hasText: 'Orders API' }).waitFor()

    // The starter settles it; the owner opens it again.
    await ben.open()
    assert.equal(await ben.thread('Does this keep names?').getByRole('button', { name: /^Resolve/ }).count(), 0, 'A reader could resolve the thread of someone else')
    await ben.act(ben.button('Resolve: Whole link'))
    await ben.thread('Who is on call?').waitFor({ state: 'detached' })
    assert(await ben.dialog.getByRole('radio', { name: /^Open/ }).evaluate((radio) => radio === document.activeElement), 'Resolving lost the focus')
    await ana.act(ana.button('Check again'))
    await ana.dialog.getByRole('radio', { name: /^Resolved/ }).click()
    await ana.thread('Who is on call?').getByText(`Resolved by ben@${DOMAIN}`).waitFor()
    await ana.act(ana.button('Reopen: Whole link'))
    await ana.thread('Who is on call?').waitFor({ state: 'detached' })

    // A reply being written stays in view when someone else resolves its thread, and can still be sent.
    await ana.act(ana.button('Check again'))
    await ana.dialog.getByRole('radio', { name: /^Open/ }).click()
    await ben.act(ben.button('Check again'))
    await ben.act(ben.button('Reply: Orders API'))
    await ben.dialog.getByLabel('Your reply').fill('Half a thought')
    await ana.act(ana.button('Resolve: Orders API'))
    await ana.thread('Does this keep names?').waitFor({ state: 'detached' })
    await ben.act(ben.button('Check again'))
    await ben.dialog.getByText('This thread has been resolved.').waitFor()
    assert.equal(await ben.dialog.getByLabel('Your reply').inputValue(), 'Half a thought')
    await ben.act(ben.button('Send reply'))
    await ben.thread('Does this keep names?').waitFor({ state: 'detached' })
    assert(await ben.dialog.getByRole('radio', { name: /^Open/ }).evaluate((radio) => radio === document.activeElement), 'Sending a late reply lost the focus')
    await ben.dialog.getByRole('radio', { name: /^Resolved/ }).click()
    await ben.thread('Does this keep names?').getByText('Half a thought').waitFor()
    await ben.dialog.getByRole('radio', { name: /^Open/ }).click()

    // A reply that finds no service is kept through a reload, and is not said to be sent.
    await ben.act(ben.button('Check again'))
    await ben.act(ben.button('Reply: Whole link'))
    await ben.dialog.getByLabel('Your reply').fill('From the tunnel')
    ben.offline = true
    await ben.act(ben.button('Send reply'))
    await ben.dialog.getByText('may not have been sent').waitFor()
    ben.offline = false
    await ben.page.reload()
    await ben.page.locator('.react-flow__node').first().waitFor()
    await ben.open()
    assert.equal(await ben.dialog.getByLabel('Your reply').inputValue(), 'From the tunnel')

    // Losing the right to read takes the threads off the screen, whatever the person does next.
    await service.access('remove-reader')
    await ben.act(ben.button('Send reply'))
    await ben.dialog.getByText('Ask the owner to add you as a reader').waitFor()
    assert.equal(await ben.dialog.getByText('Who is on call?').count(), 0, 'A removed reader still saw the discussion')
    // Someone from another Workspace, on the same browser, is not even told that there is a link.
    const refused = ben.page.waitForResponse((response) => response.url().endsWith('/feedback'))
    await ben.page.evaluate(() => window.discussionSmoke.signIn('eve'))
    assert.equal((await refused).status(), 404)
    await ben.dialog.getByText('This link opens nothing.').waitFor()
    assert.equal(await ben.dialog.locator('.discussion__thread').count(), 0)
    await ben.page.evaluate(() => window.discussionSmoke.signIn(null))
    await ben.dialog.getByText('Sign in to read').waitFor()
    await ben.page.keyboard.press('Escape')
    await ben.dialog.waitFor({ state: 'detached' })
    assert(await ben.opener.evaluate((button) => button === document.activeElement), 'Closing the discussion lost the focus')

    for (const { errors, writes } of [ana, ben]) {
      assert.deepEqual(errors, [])
      assert.deepEqual(writes.filter((path) => path !== `/s/${LINK}/feedback`), [], 'The discussion wrote something else')
    }
  } finally {
    await ana.context.close()
    await ben.context.close()
  }
}

/** Two people, one on a phone, discuss a version of a team link against the real service code. The build has it switched on. */
export async function checkDiscussion(browser) {
  const before = process.env.VITE_TEAM_DISCUSSION
  process.env.VITE_TEAM_DISCUSSION = '1'
  const vite = await createServer({ plugins: [fixture], server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' })
  try {
    await vite.listen()
    // The first page load compiles the whole app on demand; that is nobody's wait to sit in.
    const warm = await browser.newPage()
    await warm.goto(vite.resolvedUrls.local[0], { waitUntil: 'load' })
    await warm.close()
    const initial = { ...FIRST, flows: [{ id: 'checkout', name: 'Checkout', steps: [
      { id: 'start', type: 'intro', caption: 'Begin' },
      { id: 'paid', type: 'message', edge: 'call', caption: 'Record payment' },
    ] }] }
    await twoPeople(browser, vite.resolvedUrls.local[0], await startService(vite, initial))
  } finally {
    await vite.close()
    if (before === undefined) delete process.env.VITE_TEAM_DISCUSSION
    else process.env.VITE_TEAM_DISCUSSION = before
  }
}
