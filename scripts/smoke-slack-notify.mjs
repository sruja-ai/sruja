// Run with VITE_VERSION_REVIEW=1 VITE_SLACK_NOTIFY=1 bun scripts/smoke-slack-notify.mjs, or as part of smoke:chromium. The owner
// connects a link to a Slack workspace, tells one reviewer privately, and finds the copy fallback still there. Slack is stood in
// for: nothing leaves this machine, and the token never reaches the browser.
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { createServer } from 'vite'
import { resumeIfLanded } from './smoke-landing.mjs'
import { reviewBlocks } from '../server/src/slackCard.ts'
import { slackProvider } from '../server/src/slackProvider.ts'
import { block, bundle, DOMAIN, drawing, fixture, LINK, SERVICE, startService } from './smoke-discussion.mjs'

const FIRST = drawing([block('api', 'Orders API'), block('ledger', 'Ledger')], [{ id: 'call', from: 'api', to: 'ledger', props: {} }])
const BEN = `ben@${DOMAIN}`
const TOKEN = 'xoxb-smoke-token'
const APP = 'https://app.example'
const animated = process.env.SMOKE_ORBIT === '1'

/** Run the production provider against a local Slack API fixture. */
const fakeSlack = () => {
  const posts = []
  let length = 0
  const upload = 'https://files.slack.com/upload/v1/synthetic'
  const provider = slackProvider({ clientId: '123.456', clientSecret: 'fake-secret', appId: 'ASMOKE' }, async (url, init) => {
    const request = new Request(url, init)
    if (url === 'https://slack.com/api/oauth.v2.access') {
      const form = await request.formData()
      assert.equal(form.get('redirect_uri'), SERVICE + '/slack/callback')
      assert.equal(form.get('code'), '1.2.3')
      return Response.json({
        ok: true, app_id: 'ASMOKE', access_token: TOKEN, scope: 'chat:write,users:read,users:read.email,files:write',
        team: { id: 'T000SMOKE', name: 'Acme' }, authed_user: { id: 'UANA1' },
      })
    }
    if (url === upload) {
      assert.equal(request.headers.get('Authorization'), null)
      assert.equal(request.redirect, 'manual')
      const bytes = Buffer.from(await request.arrayBuffer())
      assert.equal(bytes.length, length)
      if (animated) assert.equal(bytes.subarray(0, 6).toString(), 'GIF89a')
      else assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
      return new Response('OK')
    }
    assert.equal(request.headers.get('Authorization'), 'Bearer ' + TOKEN)
    if (url.endsWith('/files.getUploadURLExternal')) {
      const form = await request.formData()
      assert.equal(form.get('filename'), animated ? 'architecture.gif' : 'architecture.png')
      length = Number(form.get('length'))
      return Response.json({ ok: true, upload_url: upload, file_id: 'FPRIVATE' })
    }
    if (url.endsWith('/files.completeUploadExternal')) {
      assert.deepEqual(await request.json(), { files: [{ id: 'FPRIVATE' }] })
      return Response.json({ ok: true, files: [{ id: 'FPRIVATE' }] })
    }
    if (url.startsWith('https://slack.com/api/users.lookupByEmail?')) {
      const email = new URL(url).searchParams.get('email')
      const id = email === BEN ? 'UBEN1' : email === `ana@${DOMAIN}` ? 'UANA1' : null
      if (!id) return Response.json({ ok: false, error: 'users_not_found' })
      return Response.json({ ok: true, user: { id, team_id: 'T000SMOKE', profile: { email } } })
    }
    assert.equal(url, 'https://slack.com/api/chat.postMessage')
    posts.push(await request.json())
    return Response.json({ ok: true, ts: '1' })
  })
  return { posts, provider }
}

/** Opens the app as this person, on a copy of version 1 of the link, with Slack's page and the service's callback answered in their own windows. */
async function join(browser, url, service, uid, phone, reviewHash) {
  const context = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true } : { viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  const person = { page, context, versionReads: 0, errors: [], writes: [], offline: false }
  page.on('pageerror', (error) => person.errors.push(error.message))
  await context.route('**/test-share/**', async (route) => {
    const asked = route.request()
    if (person.offline) return route.abort('failed')
    const path = asked.url().split('/test-share')[1]
    const isWrite = asked.method() !== 'GET'
    if (!isWrite && path === '/s/' + LINK + '/versions/1') person.versionReads++
    if (isWrite && asked.frame().page() === page) person.writes.push(path)
    const answer = await service.request(SERVICE + path, {
      method: asked.method(), headers: { Authorization: asked.headers().authorization ?? '' }, ...(isWrite ? { body: asked.postData() } : {}),
    })
    return route.fulfill({ status: answer.status, contentType: 'application/json', body: await answer.text() }).catch(() => undefined)
  })
  // Slack's own page answers a connect by sending the window back to the service's callback, as Slack does. The send-back is a page of
  // its own rather than a redirect, because a route answers only the first address of a redirect chain.
  await context.route('https://slack.com/**', async (route) => {
    const asked = new URL(route.request().url())
    assert.equal(asked.searchParams.get('team'), 'T000SMOKE')
    const back = `${asked.searchParams.get('redirect_uri')}?code=1.2.3&state=${encodeURIComponent(asked.searchParams.get('state') ?? '')}`
    return route.fulfill({ status: 200, contentType: 'text/html', body: `<!doctype html><meta http-equiv="refresh" content="0;url=${back.replaceAll('&', '&amp;')}"><title>Slack</title>` })
  })
  await context.route(`${SERVICE}/**`, async (route) => {
    const answer = await service.request(route.request().url())
    const location = answer.headers.get('location')
    if (answer.status === 302 && location) {
      // Follow the callback's app hand-off onto the local Vite server serving this smoke walk.
      const next = `${url}${new URL(location).hash}`
      return route.fulfill({ status: 200, contentType: 'text/html', body: `<!doctype html><meta http-equiv="refresh" content="0;url=${next.replaceAll('&', '&amp;')}"><title>Sruja</title>` })
    }
    return route.fulfill({ status: answer.status, contentType: answer.headers.get('content-type') ?? 'application/json', body: await answer.text() })
  })
  if (reviewHash) await page.addInitScript((who) => sessionStorage.setItem('smoke-user', who), uid)
  await page.goto(url + (reviewHash ?? '?example=orders'))
  if (!reviewHash?.includes('&review=chat') && !reviewHash?.includes('view=orbit')) await resumeIfLanded(page)
  if (!reviewHash) await page.evaluate((who) => { window.discussionSmoke.cameFromLink(); window.discussionSmoke.signIn(who) }, uid)
  person.dialog = page.getByRole('dialog', { name: 'Version review' })
  person.act = (control) => phone ? control.tap() : control.press('Enter')
  person.button = (name) => person.dialog.getByRole('button', { name })
  person.card = (version) => person.dialog.locator('.discussion__thread').filter({ has: page.getByRole('heading', { name: new RegExp(`^Version ${version}\\b`) }) })
  person.says = (words) => person.dialog.getByText(words).first().waitFor()
  person.ready = () => person.dialog.locator('button[aria-disabled="false"]').filter({ hasText: 'Check again' }).waitFor()
  person.open = async () => {
    await person.act(page.getByRole('button', { name: /^More/ }).first())
    await person.act(page.getByRole('button', { name: /^Version review/ }))
    await person.ready()
  }
  person.again = async () => {
    await person.act(person.button('Check again'))
    await person.ready()
  }
  person.fits = async (where) => {
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    assert(wide <= 0, `${where}: the page is ${wide} pixels wider than the window`)
    const small = await person.dialog.locator('button:visible').evaluateAll((all) => all.map((one) => ({ text: one.textContent, box: one.getBoundingClientRect() })).filter(({ box }) => box.width < 24 || box.height < 24).map(({ text }) => text))
    assert.deepEqual(small, [], `${where}: a control is too small to press`)
  }
  return person
}

/** What the browser of a page keeps, as one text, to look for a secret in. */
const storageOf = (page) => page.evaluate(() => JSON.stringify([{ ...sessionStorage }, { ...localStorage }]))

async function captureReview(person, button, path) {
  await person.page.setViewportSize({ width: 1280, height: 800 })
  await button.scrollIntoViewIfNeeded()
  await person.page.evaluate(() => document.fonts.ready)
  await person.page.screenshot({ path, animations: 'disabled', caret: 'hide' })
}

async function connectAndNotify(browser, url, service, slack) {
  const ana = await join(browser, url, service, 'ana', false)
  try {
    await ana.open()
    await ana.act(ana.button('Ask for a review of version 1'))
    const people = ana.dialog.getByLabel('Who should review version 1?')
    await people.fill('eve@other.example')
    const grant = ana.dialog.getByRole('checkbox', { name: /Grant access outside/ })
    await grant.check()
    await people.fill('another@other.example')
    assert.equal(await grant.isChecked(), false)
    await ana.button('Connect Slack').waitFor()
    await people.fill(BEN)
    await ana.act(ana.button('Ask for the review'))
    const card = ana.card(1)
    await card.getByText('Waiting for 1 of 1 person').waitFor()
    const slackBlock = card.getByLabel('Slack notification for version 1')
    await slackBlock.getByText('Connect this link to your Slack workspace').waitFor()
    assert.equal(slack.posts.length, 0, 'Something was told before the sender asked')
    assert.equal(await slackBlock.getByRole('button', { name: /Notify .* in Slack/ }).count(), 0, 'A reviewer could be told with no workspace')

    // The owner connects in a popup, then returns to the original review.
    // Real Firebase Auth persists across same-origin popups; mirror that in the test-only sessionStorage stub for the callback window.
    await ana.context.addInitScript(() => {
      if (!sessionStorage.getItem('smoke-user') && location.hash.includes('slack-finish=1')) sessionStorage.setItem('smoke-user', 'ana')
    })
    const opened = ana.context.waitForEvent('page')
    await ana.act(slackBlock.getByRole('button', { name: 'Connect Slack' }))
    const popup = await opened
    await popup.getByText('Slack is connected to this link through the workspace Acme').waitFor()
    assert(!/xoxb|1\.2\.3/.test(await popup.content()), 'The token or the code reached the finished page')
    assert(!/1\.2\.3|slack-finish/.test(popup.url()), 'The code or hand-off remained in the popup URL')
    await popup.close()
    await ana.page.bringToFront()
    await slackBlock.getByText('Connected to the Slack workspace Acme').waitFor()
    assert.equal(await slackBlock.getByText('Finish in the Slack window').count(), 0)
    assert.equal(slack.posts.length, 0)

    // One private message with the pinned link and an explicitly requested preview; a second ask is not offered.
    const made = (await (await service.request(`${SERVICE}/s/${LINK}/review`, { headers: { Authorization: 'Bearer ana' } })).json()).linkMadeAt
    const delivery = card.getByRole('combobox', { name: /Send private review cards/ })
    await card.getByRole('button', { name: `Notify ${BEN} in Google Chat` }).waitFor()
    await delivery.selectOption('slack')
    await card.getByRole('button', { name: `Notify ${BEN} in Slack`, exact: true }).waitFor()
    const preview = card.getByRole('checkbox', { name: /Include a diagram preview/ })
    assert.equal(await preview.isChecked(), false)
    await preview.check()
    const motion = card.getByRole('checkbox', { name: /Send an animated/ })
    await motion.check()
    await delivery.selectOption('both')
    assert.equal(await preview.isChecked(), false)
    await preview.check()
    assert.equal(await motion.isChecked(), false)
    if (animated) await motion.check()
    assert.equal(slack.chat.length, 0)
    const notify = card.getByRole('button', { name: `Notify ${BEN} in Slack and Google Chat` })
    await ana.act(notify)
    await card.getByText('Google Chat: sent', { exact: true }).waitFor()
    assert.equal(slack.chat.length, 1)
    assert.ok(!JSON.stringify(slack.chat[0]).includes('FPRIVATE'))
    assert.ok(JSON.stringify(slack.chat[0]).includes(`${APP}/#s=${LINK}&v=1&m=${encodeURIComponent(made)}`))
    const actions = slack.posts[0].blocks.find(block => block.type === 'actions')
    const target = actions.elements[0].value
    assert.ok(target.startsWith(LINK + '.1.'))
    assert.deepEqual(actions.elements.map(button => button.text.text), ['Approve', 'Request changes', 'Comment'])
    assert.deepEqual(slack.posts, [{
      channel: 'UBEN1', text: `Please review version 1 in Sruja: ${APP}/#s=${LINK}&v=1&m=${encodeURIComponent(made)}`,
      blocks: reviewBlocks(1, `${APP}/#s=${LINK}&v=1&m=${encodeURIComponent(made)}`, target, 'FPRIVATE', animated),
      unfurl_links: false, unfurl_media: false,
    }])
    await card.getByText('Slack: sent', { exact: true }).waitFor()
    assert.equal(await notify.count(), 0, 'A reviewer already told was offered again')
    assert(!/xoxb/.test(await storageOf(ana.page)), 'The token reached the browser’s storage')

    // The copy fallback stands, and the review itself is untouched.
    await ana.act(ana.button('Copy review message'))
    await ana.dialog.getByText('Review message copied. Nothing was sent').waitFor()
    await card.getByText('Waiting for 1 of 1 person').waitFor()
    await ana.fits('desktop with Slack connected')

    for (const phone of [false, true]) {
      const ben = await join(browser, url, service, 'ben', phone, new URL(slack.chat[0].cardsV2[0].card.sections[0].widgets[1].buttonList.buttons[0].onClick.openLink.url).hash + (animated ? '&view=orbit' : ''))
      try {
        if (animated) {
          const viewer = ben.page.getByRole('dialog', { name: '3D overview' })
          await viewer.getByText('Version 1 · 3D overview').waitFor()
          await viewer.getByRole('button', { name: 'Pause' }).click()
          // Canvas shortcuts must leave the underlying diagram and sidebar alone.
          const intercepted = await viewer.getByRole('button', { name: 'Play' }).evaluate(button =>
            ['a', 'd', 'k', 'z'].filter(key => !button.dispatchEvent(new KeyboardEvent('keydown', {
              key, ctrlKey: true, bubbles: true, cancelable: true,
            }))))
          assert.deepEqual(intercepted, [])
          await viewer.getByLabel('Rotate').fill('45')
          await viewer.getByLabel('Zoom').fill('2')
          await viewer.getByLabel('Inspect block').selectOption('0')
          await viewer.getByText(/Orders API → Ledger/).waitFor()
          await viewer.getByRole('button', { name: 'Fit' }).click()
          await viewer.locator('img').evaluate(img => img.decode())
          if (process.env.SMOKE_SHOTS) await viewer.screenshot({ path: process.env.SMOKE_SHOTS + '/orbit-' + phone + '.png' })
          if (phone) await viewer.getByRole('button', { name: 'Close' }).click()
          else await ben.page.keyboard.press('Escape')
          await viewer.waitFor({ state: 'hidden', timeout: 3000 })
        }
        await ben.card(1).getByRole('button', { name: 'Enable Google Chat actions' }).waitFor({ timeout: 8000 })
        await ben.act(ben.button('Enable Google Chat actions'))
        await ben.button('Disable Google Chat actions').waitFor()
        await ben.fits('Google Chat permission')
        if (!phone) {
          await service.access('add-reader', 'cat')
          await ben.again()
          await ben.act(ben.button('Enable Google Chat actions'))
          await ben.button('Disable Google Chat actions').waitFor()
          assert.equal(slack.chat.length, 1, 'Reauthorizing must reuse the original DM')
        }
        await ben.act(ben.button('Disable Google Chat actions'))
        await ben.button('Enable Google Chat actions').waitFor()
        await ben.act(ben.button('Enable Slack actions'))
        await ben.button('Disable Slack actions').waitFor()
        await ben.fits('Slack permission')
        await ben.act(ben.button('Disable Slack actions'))
        await ben.button('Enable Slack actions').waitFor()
        await ben.act(ben.button('Open version 1'))
        await ben.dialog.waitFor({ state: 'hidden' })
        assert.equal(await ben.page.getByText(/The drawing changed/).count(), 0)
        await ben.page.locator('.react-flow__node').filter({ hasText: 'Ledger' }).waitFor()
        assert.equal(ben.versionReads, 1, 'Inspect the drawing already imported from the card')
        await ben.open()
        await ben.button('Enable Google Chat actions').waitFor()
        assert.deepEqual(ben.errors, [])
      } finally {
        await ben.context.close()
      }
    }

    // A reviewer taken off the link keeps their place on the review but is not told where it is.
    await service.access('remove-reader')
    await ana.again()
    await slackBlock.getByText('Can no longer open this link').waitFor()
    assert.equal(await slackBlock.getByRole('button', { name: /Notify .* in Slack/ }).count(), 0, 'A reviewer who cannot open the link could be told')
    assert.equal(slack.posts.length, 1)
    assert.deepEqual(ana.errors, [])
    assert.deepEqual(ana.writes.filter((path) => path !== `/s/${LINK}/review`), ['/s/' + LINK + '/slack', '/s/' + LINK + '/slack'], 'The Slack block wrote somewhere else')
  } catch (error) {
    if (process.env.SMOKE_SHOTS) await ana.page.screenshot({ path: `${process.env.SMOKE_SHOTS}/failed-slack-ana.png` })
    throw error
  } finally {
    await ana.context.close()
  }
}

/** The original message still opens the requested drawing after a republish. */
async function followNotice(browser, url, service, slack) {
  await service.access('add-reader')
  await service.publish(bundle(drawing([block('api', 'Replacement API')])), 1)
  const link = new URL(slack.posts[0].text.split(' ').at(-1))
  const ben = await join(browser, url, service, 'ben', true, link.hash)
  try {
    await ben.page.locator('.react-flow__node').filter({ hasText: 'Ledger' }).waitFor()
    await ben.open()
    await ben.card(1).getByText('Waiting for you').waitFor()
    assert.equal(await ben.button('Enable Slack actions').count(), 0, 'Disconnected cards cannot be enabled')
    await ben.act(ben.button('Decide on version 1'))
    await ben.dialog.getByRole('radio', { name: 'Approve this version' }).check()
    await ben.act(ben.button('Send decision'))
    await ben.says(`Version 1 was approved by ${BEN}`)
    await ben.says('The latest is version 2. It is newer and has not been approved.')
    assert.equal(slack.posts.length, 1)
    assert.deepEqual(ben.errors, [])
  } finally {
    await ben.context.close()
  }
}

async function phoneWalk(browser, url, service, slack) {
  const ana = await join(browser, url, service, 'ana', true)
  try {
    await ana.open()
    const slackBlock = ana.card(1).getByLabel('Slack notification for version 1')
    await slackBlock.getByText('Connected to the Slack workspace Acme').waitFor()
    await ana.fits('phone with Slack connected')
    // The owner can disconnect; what was sent stands, and nothing more can be.
    await ana.act(slackBlock.getByRole('button', { name: 'Disconnect Slack' }))
    await slackBlock.getByText('Slack is disconnected from this link. Messages already sent, or already handed to Slack, stand; no new notices will be sent.').waitFor()
    const reuse = slackBlock.getByRole('button', { name: 'Use workspace' })
    await reuse.waitFor()
    assert.equal(await slackBlock.getByRole('button', { name: /Notify .* in Slack/ }).count(), 0)
    await ana.act(reuse)
    await slackBlock.getByText('Connected to the Slack workspace Acme').waitFor()
    assert.equal(ana.page.context().pages().length, 1)
    assert.equal(slack.posts.length, 1)
    assert.deepEqual(ana.errors, [])
  } catch (error) {
    if (process.env.SMOKE_SHOTS) await ana.page.screenshot({ path: `${process.env.SMOKE_SHOTS}/failed-slack-phone.png` })
    throw error
  } finally {
    await ana.context.close()
  }
}

async function revokedDisconnectWalk(browser, url, service) {
  const ana = await join(browser, url, service, 'ana', false)
  try {
    let showRevoked = true
    await ana.page.route(`**/test-share/s/${LINK}/slack`, async (route) => {
      if (route.request().method() === 'GET' && showRevoked) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ connected: false, revoked: true, workspace: { id: 'T000SMOKE', name: 'Acme', at: '2026-12-24T00:00:00.000Z' } }),
        })
      }
      if (route.request().method() === 'DELETE') showRevoked = false
      return route.fallback()
    })
    await ana.open()
    const slackBlock = ana.card(1).getByLabel('Slack notification for version 1')
    await slackBlock.getByText('This Slack connection is no longer active').waitFor()
    await slackBlock.getByRole('button', { name: 'Connect Slack', exact: true }).waitFor()
    assert.equal(await slackBlock.getByRole('button', { name: /Notify .* in Slack/ }).count(), 0, 'A reviewer could be told while revoked')
    await ana.act(slackBlock.getByRole('button', { name: 'Disconnect Slack' }))
    await slackBlock.getByText('Slack is disconnected from this link. Messages already sent, or already handed to Slack, stand; no new notices will be sent.').waitFor()
    await slackBlock.getByRole('button', { name: 'Use workspace' }).waitFor()
    assert.equal(await slackBlock.getByRole('button', { name: 'Disconnect Slack' }).count(), 0, 'Disconnect stayed visible after clearing revoked link')
    assert.deepEqual(ana.errors, [])
  } finally {
    await ana.context.close()
  }
}

/** The owner connects a Slack workspace to a team link and tells one reviewer privately, against the real service code with Slack stood in for. The build has it switched on. */
export async function checkSlackNotify(browser) {
  return runReviewWalk(browser)
}

export async function runReviewWalk(browser, shots) {
  const before = { review: process.env.VITE_VERSION_REVIEW, slack: process.env.VITE_SLACK_NOTIFY }
  process.env.VITE_VERSION_REVIEW = '1'
  process.env.VITE_SLACK_NOTIFY = shots ? '0' : '1'
  const vite = await createServer({ plugins: [fixture], server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' })
  try {
    await vite.listen()
    const warm = await browser.newPage()
    await warm.goto(vite.resolvedUrls.local[0], { waitUntil: 'load' })
    await warm.close()
    const slack = fakeSlack()
    const { chatReviews } = await vite.ssrLoadModule('/server/src/chatReviews.ts')
    slack.chat = []
    const { aFakeDb } = await vite.ssrLoadModule('/server/test/shareDb.ts')
    const { shareRecords } = await vite.ssrLoadModule('/server/src/shareRecords.ts')
    const { slackWorkspaces } = await vite.ssrLoadModule('/server/src/slackWorkspaces.ts')
    const { slackInteractions } = await vite.ssrLoadModule('/server/src/slackInteractions.ts')
    const { cardDrawer } = await vite.ssrLoadModule('/server/src/card/drawer.ts')
    const createPilot = () => {
      const db = aFakeDb()
      const workspaces = slackWorkspaces(db, { previews: true, appId: 'ASMOKE', pairs: DOMAIN + '=T000SMOKE', key: btoa('x'.repeat(32)) })
      return startService(vite, FIRST, { RECORDS: shareRecords(db, undefined, workspaces), SLACK_NOTIFY: true,
        CHAT_REVIEWS: chatReviews(db, {
          authenticate: async () => false,
          account: async email => email === BEN ? { uid: 'ben', user: 'users/123' } : undefined,
          direct: async () => 'spaces/DM',
          post: async (_, claim, card) => { slack.chat.push(card); return 'spaces/DM/messages/' + claim },
        }, DOMAIN, APP),
        SLACK_INTERACTIONS: slackInteractions(db, workspaces, slack.provider, 'fake-signing-secret', async () => true),
        SLACK: slack.provider, SLACK_CALLBACK_ORIGIN: SERVICE, APP_ORIGIN: APP, CARD: cardDrawer() })
    }
    const service = await createPilot()
    if (shots) {
      const url = vite.resolvedUrls.local[0]
      const ana = await join(browser, url, service, 'ana', false)
      try {
        await ana.open()
        await ana.act(ana.button('Ask for a review of version 1'))
        await ana.dialog.getByLabel('Who should review version 1?').fill(BEN)
        await ana.act(ana.button('Ask for the review'))
        const notify = ana.button(`Notify ${BEN} in Google Chat`)
        await captureReview(ana, notify, shots + '/01-send.png')
        await ana.act(notify)
        await ana.card(1).getByText('Google Chat: sent', { exact: true }).waitFor()
      } finally {
        await ana.context.close()
      }
      assert.equal(slack.chat.length, 1)
      const link = slack.chat[0].cardsV2[0].card.sections[0].widgets[1].buttonList.buttons[0].onClick.openLink.url
      const ben = await join(browser, url, service, 'ben', false, new URL(link).hash)
      try {
        await ben.ready()
        await ben.page.getByText(/Opened .* from a shared link/).waitFor({ state: 'hidden' })
        await captureReview(ben, ben.button('Enable Google Chat actions'), shots + '/02-review.png')
      } finally {
        await ben.context.close()
      }
      return
    }
    const mobile = await join(browser, vite.resolvedUrls.local[0], service, 'ana', true)
    try {
      await mobile.open()
      await mobile.act(mobile.button('Ask for a review of version 1'))
      await mobile.dialog.getByLabel('Who should review version 1?').fill('eve@other.example')
      const button = mobile.button('Grant access and request review')
      await button.waitFor()
      assert.ok(await button.isDisabled())
      await mobile.dialog.getByRole('checkbox', { name: /Grant access outside/ }).check()
      await mobile.fits('external reviewer consent')
      await mobile.act(button)
      await mobile.card(1).getByText('Waiting for 1 of 1 person').waitFor()
      assert.equal(slack.posts.length, 0)
    } finally {
      await mobile.context.close()
    }
    const pilot = await createPilot()
    await connectAndNotify(browser, vite.resolvedUrls.local[0], pilot, slack)
    await phoneWalk(browser, vite.resolvedUrls.local[0], pilot, slack)
    await revokedDisconnectWalk(browser, vite.resolvedUrls.local[0], pilot)
    await followNotice(browser, vite.resolvedUrls.local[0], pilot, slack)
  } finally {
    await vite.close()
    if (before.review === undefined) delete process.env.VITE_VERSION_REVIEW
    else process.env.VITE_VERSION_REVIEW = before.review
    if (before.slack === undefined) delete process.env.VITE_SLACK_NOTIFY
    else process.env.VITE_SLACK_NOTIFY = before.slack
  }
}

// Run on its own: bun scripts/smoke-slack-notify.mjs
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { chromium } = await import('playwright')
  const browser = await chromium.launch()
  try {
    await checkSlackNotify(browser)
    process.stdout.write('Slack notify · connect, private notice, copy, access removal, disconnect and phone review after republish passed\n')
  } finally {
    await browser.close()
  }
}
