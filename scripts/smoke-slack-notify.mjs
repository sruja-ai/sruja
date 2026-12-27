// Run with VITE_VERSION_REVIEW=1 VITE_SLACK_NOTIFY=1 node scripts/smoke-slack-notify.mjs, or as part of smoke:chromium. The owner
// connects a link to a Slack workspace, tells one reviewer privately, and finds the copy fallback still there. Slack is stood in
// for: nothing leaves this machine, and the token never reaches the browser.
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { createServer } from 'vite'
import { resumeIfLanded } from './smoke-landing.mjs'
import { block, DOMAIN, drawing, fixture, LINK, SERVICE, startService } from './smoke-discussion.mjs'

const FIRST = drawing([block('api', 'Orders API'), block('ledger', 'Ledger')], [{ id: 'call', from: 'api', to: 'ledger', props: {} }])
const BEN = `ben@${DOMAIN}`
const TOKEN = 'xoxb-smoke-token'
const APP = 'https://app.example'

/** Slack as the walk needs it: one workspace with Ana and Ben in it, and every message that was asked for. */
const fakeSlack = () => {
  const posts = []
  return {
    posts,
    provider: {
      authorizeUrl: (redirect, state) => `https://slack.com/oauth/v2/authorize?redirect_uri=${encodeURIComponent(redirect)}&state=${state}`,
      install: async () => ({ teamId: 'T-SMOKE', teamName: 'Acme', token: TOKEN, scopes: ['chat:write', 'users:read', 'users:read.email'], authedUserId: 'UANA1' }),
      lookupByEmail: async (_token, email) => ({ ok: true, user: { id: email.startsWith('ana') ? 'UANA1' : 'UBEN1', team_id: 'T-SMOKE', profile: { email } } }),
      postDirect: async (_token, userId, text) => {
        posts.push(`${userId}:${text}`)
        return { ok: true, ts: '1' }
      },
    },
  }
}

/** Opens the app as this person, on a copy of version 1 of the link, with Slack's page and the service's callback answered in their own windows. */
async function join(browser, url, service, uid, phone) {
  const context = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true } : { viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  const person = { page, context, errors: [], writes: [], offline: false }
  page.on('pageerror', (error) => person.errors.push(error.message))
  await context.route('**/test-share/**', async (route) => {
    const asked = route.request()
    if (person.offline) return route.abort('failed')
    const path = asked.url().split('/test-share')[1]
    const isWrite = asked.method() !== 'GET'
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
  await page.goto(`${url}?example=orders`)
  await resumeIfLanded(page)
  await page.evaluate((who) => { window.discussionSmoke.cameFromLink(); window.discussionSmoke.signIn(who) }, uid)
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

async function ask(ana, version, people) {
  await ana.act(ana.button(`Ask for a review of version ${version}`))
  await ana.dialog.getByLabel(`Who should review version ${version}?`).fill(people)
  await ana.act(ana.button('Ask for the review'))
}

/** What the browser of a page keeps, as one text, to look for a secret in. */
const storageOf = (page) => page.evaluate(() => JSON.stringify([{ ...sessionStorage }, { ...localStorage }]))

async function connectAndNotify(browser, url, service, slack) {
  const ana = await join(browser, url, service, 'ana', false)
  try {
    await ana.open()
    await ask(ana, 1, BEN)
    const card = ana.card(1)
    await card.getByText('Waiting for 1 of 1 person').waitFor()
    const slackBlock = card.getByLabel('Slack notification for version 1')
    await slackBlock.getByText('Connect this link to your Slack workspace').waitFor()
    assert.equal(slack.posts.length, 0, 'Something was told before the sender asked')
    assert.equal(await slackBlock.getByRole('button', { name: /Notify .* in Slack/ }).count(), 0, 'A reviewer could be told with no workspace')

    // The owner connects: the window opens inside the press, Slack answers through the fixed callback into the app, and Check again brings the workspace in.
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
    await slackBlock.getByText('Finish in the Slack window').waitFor()
    await ana.act(slackBlock.getByRole('button', { name: 'Check again' }))
    await slackBlock.getByText('Connected to the Slack workspace Acme').waitFor()
    await popup.close()
    assert.equal(slack.posts.length, 0)

    // One private message, with the exact version link and nothing else; a second ask is not offered.
    const made = (await (await service.request(`${SERVICE}/s/${LINK}/review`, { headers: { Authorization: 'Bearer ana' } })).json()).linkMadeAt
    const notify = slackBlock.getByRole('button', { name: `Notify ${BEN} in Slack` })
    await ana.act(notify)
    await slackBlock.getByText(`Told ${BEN} in Slack. They decide in Sruja; nothing else was sent.`).waitFor()
    assert.deepEqual(slack.posts, [`UBEN1:Please review version 1 in Sruja: ${APP}/#s=${LINK}&v=1&m=${encodeURIComponent(made)}`])
    await slackBlock.getByText('Told in Slack').waitFor()
    assert.equal(await notify.count(), 0, 'A reviewer already told was offered again')
    assert(!/xoxb/.test(await storageOf(ana.page)), 'The token reached the browser’s storage')

    // The copy fallback stands, and the review itself is untouched.
    await ana.act(ana.button('Copy review message'))
    await ana.dialog.getByText('Review message copied. Nothing was sent').waitFor()
    await card.getByText('Waiting for 1 of 1 person').waitFor()
    await ana.fits('desktop with Slack connected')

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
    await slackBlock.getByRole('button', { name: 'Connect Slack', exact: true }).waitFor()
    assert.equal(await slackBlock.getByRole('button', { name: /Notify .* in Slack/ }).count(), 0, 'A reviewer could be told with no workspace')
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
          body: JSON.stringify({ connected: false, revoked: true, workspace: { id: 'T-SMOKE', name: 'Acme', at: '2026-12-24T00:00:00.000Z' } }),
        })
      }
      if (route.request().method() === 'DELETE') showRevoked = false
      return route.fallback()
    })
    await ana.open()
    const slackBlock = ana.card(1).getByLabel('Slack notification for version 1')
    await slackBlock.getByText('disconnect it to choose another workspace').waitFor()
    await slackBlock.getByRole('button', { name: 'Connect Slack', exact: true }).waitFor()
    assert.equal(await slackBlock.getByRole('button', { name: /Notify .* in Slack/ }).count(), 0, 'A reviewer could be told while revoked')
    await ana.act(slackBlock.getByRole('button', { name: 'Disconnect Slack' }))
    await slackBlock.getByText('Slack is disconnected from this link. Messages already sent, or already handed to Slack, stand; no new notices will be sent.').waitFor()
    await slackBlock.getByText('Connect this link to your Slack workspace').waitFor()
    assert.equal(await slackBlock.getByRole('button', { name: 'Disconnect Slack' }).count(), 0, 'Disconnect stayed visible after clearing revoked link')
    assert.deepEqual(ana.errors, [])
  } finally {
    await ana.context.close()
  }
}

/** The owner connects a Slack workspace to a team link and tells one reviewer privately, against the real service code with Slack stood in for. The build has it switched on. */
export async function checkSlackNotify(browser) {
  const before = { review: process.env.VITE_VERSION_REVIEW, slack: process.env.VITE_SLACK_NOTIFY }
  process.env.VITE_VERSION_REVIEW = '1'
  process.env.VITE_SLACK_NOTIFY = '1'
  const vite = await createServer({ plugins: [fixture], server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' })
  try {
    await vite.listen()
    const warm = await browser.newPage()
    await warm.goto(vite.resolvedUrls.local[0], { waitUntil: 'load' })
    await warm.close()
    const slack = fakeSlack()
    const service = await startService(vite, FIRST, { SLACK_NOTIFY: true, SLACK: slack.provider, SLACK_CALLBACK_ORIGIN: SERVICE, APP_ORIGIN: APP })
    await connectAndNotify(browser, vite.resolvedUrls.local[0], service, slack)
    await phoneWalk(browser, vite.resolvedUrls.local[0], service, slack)
    await revokedDisconnectWalk(browser, vite.resolvedUrls.local[0], service)
  } finally {
    await vite.close()
    if (before.review === undefined) delete process.env.VITE_VERSION_REVIEW
    else process.env.VITE_VERSION_REVIEW = before.review
    if (before.slack === undefined) delete process.env.VITE_SLACK_NOTIFY
    else process.env.VITE_SLACK_NOTIFY = before.slack
  }
}

// Run on its own: node scripts/smoke-slack-notify.mjs
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { chromium } = await import('playwright')
  const browser = await chromium.launch()
  try {
    await checkSlackNotify(browser)
    console.log('Slack notify · connect, one private notice, copy fallback, removed reader and phone passed')
  } finally {
    await browser.close()
  }
}
