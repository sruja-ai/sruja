// Run with VITE_VERSION_REVIEW=1 VITE_TEAMS_NOTIFY=1 node scripts/smoke-teams-notify.mjs.
// Mocks Entra OAuth and Bot Connector REST delivery locally on desktop (1440x900) and phone (390x844).
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { createServer } from 'vite'
import { resumeIfLanded } from './smoke-landing.mjs'
import { block, DOMAIN, drawing, fixture, LINK, SERVICE, startService } from './smoke-discussion.mjs'

const FIRST = drawing([block('api', 'Orders API'), block('ledger', 'Ledger')], [{ id: 'call', from: 'api', to: 'ledger', props: {} }])
const BEN = `ben@${DOMAIN}`
const APP = 'https://app.example'
const TENANT_ID = '11111111-1111-4111-8111-111111111111'
const BOT_APP_ID = '33333333-3333-4333-8333-333333333333'
const ANA_OID = '44444444-4444-4444-8444-444444444444'
const BEN_OID = '55555555-5555-4555-8555-555555555555'

const fakeTeams = () => {
  const posts = []
  return {
    posts,
    provider: {
      transport: {
        acquireBotToken: async () => ({ ok: true, accessToken: 'bot-smoke-secret-token' }),
        lookupUser: async (tenantId, entraObjectId) => ({
          ok: true,
          user: {
            id: entraObjectId,
            tenantId,
            userType: 'Member',
            userPrincipalName: entraObjectId === ANA_OID ? `ana@${DOMAIN}` : BEN,
            mail: entraObjectId === ANA_OID ? `ana@${DOMAIN}` : BEN,
            accountEnabled: true,
            isBot: false,
          },
        }),
        createPersonalConversation: async () => ({ ok: true, conversationId: 'a:smoke-personal' }),
        sendPersonalCard: async (params) => {
          posts.push({ to: params.recipientId, summary: params.summary, url: params.cardAttachment.content.actions[0]?.url })
          return { ok: true, activityId: `act-${posts.length}` }
        },
      },
      auth: {
        botAppId: BOT_APP_ID,
        botId: `28:${BOT_APP_ID}`,
        serviceUrl: 'https://smba.trafficmanager.net/amer/',
        authorizeUrl: ({ tenantId, redirectUri, state }) =>
          `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/authorize?redirect_uri=${encodeURIComponent(redirectUri)}&state=${encodeURIComponent(state)}`,
        exchangeCode: async ({ tenantId, code, expectedNonce }) => ({
          ok: true,
          identity: {
            tenantId,
            entraObjectId: code === 'ana-code' ? ANA_OID : BEN_OID,
            nonce: expectedNonce,
            teamsUserId: code === 'ana-code' ? '29:anaSmokeUser1234' : '29:benSmokeUser1234',
          },
        }),
      },
    },
  }
}

async function join(browser, url, service, uid, phone) {
  const context = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true } : { viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  const person = { page, context, errors: [] }
  page.on('pageerror', (error) => person.errors.push(error.message))
  await context.route('**/test-share/**', async (route) => {
    const asked = route.request()
    const path = asked.url().split('/test-share')[1]
    const isWrite = asked.method() !== 'GET'
    const answer = await service.request(SERVICE + path, {
      method: asked.method(),
      headers: { Authorization: asked.headers().authorization ?? '' },
      ...(isWrite ? { body: asked.postData() } : {}),
    })
    return route.fulfill({ status: answer.status, contentType: 'application/json', body: await answer.text() }).catch(() => undefined)
  })
  await context.route('https://login.microsoftonline.com/**', async (route) => {
    const asked = new URL(route.request().url())
    const code = uid === 'ana' ? 'ana-code' : 'ben-code'
    const back = `${asked.searchParams.get('redirect_uri')}?code=${code}&state=${encodeURIComponent(asked.searchParams.get('state') ?? '')}`
    return route.fulfill({ status: 200, contentType: 'text/html', body: `<!doctype html><meta http-equiv="refresh" content="0;url=${back.replaceAll('&', '&amp;')}"><title>Microsoft</title>` })
  })
  await context.route(`${SERVICE}/**`, async (route) => {
    const answer = await service.request(route.request().url())
    const location = answer.headers.get('location')
    if (answer.status === 302 && location) {
      const next = `${url}${new URL(location).hash}`
      return route.fulfill({ status: 200, contentType: 'text/html', body: `<!doctype html><meta http-equiv="refresh" content="0;url=${next.replaceAll('&', '&amp;')}"><title>Sruja</title>` })
    }
    return route.fulfill({ status: answer.status, contentType: answer.headers.get('content-type') ?? 'application/json', body: await answer.text() })
  })
  await page.goto(`${url}?example=orders`)
  await resumeIfLanded(page)
  await page.evaluate((who) => { window.discussionSmoke.cameFromLink(); window.discussionSmoke.signIn(who) }, uid)
  person.dialog = page.getByRole('dialog', { name: 'Version review' })
  person.act = (control) => (phone ? control.tap() : control.press('Enter'))
  person.button = (name) => person.dialog.getByRole('button', { name })
  person.card = (version) => person.dialog.locator('.discussion__thread').filter({ has: page.getByRole('heading', { name: new RegExp(`^Version ${version}\\b`) }) })
  person.ready = () => person.dialog.locator('button[aria-disabled="false"]').filter({ hasText: 'Check again' }).waitFor()
  person.open = async () => {
    await person.act(page.getByRole('button', { name: /^More/ }).first())
    await person.act(page.getByRole('button', { name: /^Version review/ }))
    await person.ready()
  }
  person.fits = async (where) => {
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    assert(wide <= 0, `${where}: page is ${wide}px wider than viewport`)
    const small = await person.dialog.locator('button:visible').evaluateAll((all) =>
      all.map((one) => ({ text: one.textContent, box: one.getBoundingClientRect() }))
        .filter(({ box }) => box.width < 24 || box.height < 24)
        .map(({ text }) => text),
    )
    assert.deepEqual(small, [], `${where}: control smaller than 24x24`)
  }
  return person
}

const storageOf = (page) => page.evaluate(() => JSON.stringify([{ ...sessionStorage }, { ...localStorage }]))

async function runWalk(browser, url, service, teams, phone) {
  const ana = await join(browser, url, service, 'ana', phone)
  const ben = await join(browser, url, service, 'ben', phone)
  try {
    await ana.open()
    if (!phone) {
      await ana.act(ana.button('Ask for a review of version 1'))
      await ana.dialog.getByLabel('Who should review version 1?').fill(BEN)
      await ana.act(ana.button('Ask for the review'))
    }
    const card = ana.card(1)
    await card.getByText('Waiting for 1 of 1 person').waitFor()
    const teamsBlock = card.getByLabel('Microsoft Teams notification for version 1')

    if (!phone) {
      await teamsBlock.getByLabel('Microsoft Entra tenant ID').fill(TENANT_ID)
      await ana.context.addInitScript(() => {
        if (!sessionStorage.getItem('smoke-user') && location.hash.includes('teams-finish=1')) sessionStorage.setItem('smoke-user', 'ana')
      })
      const popupWait = ana.context.waitForEvent('page')
      await ana.act(teamsBlock.getByRole('button', { name: 'Connect Teams' }))
      const popup = await popupWait
      await popup.getByText('Microsoft Teams is connected to this link').waitFor()
      await popup.close()
      await ana.act(teamsBlock.getByRole('button', { name: 'Check again' }))
      await teamsBlock.getByText(`Connected to Microsoft Teams tenant ${TENANT_ID}`).waitFor()

      await ben.open()
      const benBlock = ben.card(1).getByLabel('Microsoft Teams notification for version 1')
      await benBlock.waitFor()
      await benBlock.getByRole('button', { name: 'Link my Teams account' }).waitFor()
      await ben.context.addInitScript(() => {
        if (!sessionStorage.getItem('smoke-user') && location.hash.includes('teams-bind-finish=1')) sessionStorage.setItem('smoke-user', 'ben')
      })
      const bindPopupWait = ben.context.waitForEvent('page')
      await ben.act(benBlock.getByRole('button', { name: 'Link my Teams account' }))
      const bindPopup = await bindPopupWait
      await bindPopup.getByText('Your Microsoft Teams account is verified and linked').waitFor()
      await bindPopup.close()
      await ben.act(benBlock.getByRole('button', { name: 'Check again' }))
      await benBlock.getByRole('button', { name: 'Unlink my Teams account' }).waitFor()

      assert.equal(teams.posts.length, 0, 'Nothing sent before explicit notify press')
      await ana.act(teamsBlock.getByRole('button', { name: `Notify ${BEN} in Teams` }))
      await teamsBlock.getByText(`Told ${BEN} in Teams`).waitFor()
      assert.equal(teams.posts.length, 1)
      assert(teams.posts[0].url.includes(`#s=${LINK}&v=1&m=`))
      assert(!(await storageOf(ana.page)).includes('bot-smoke-secret-token'))
      assert(!(await storageOf(ana.page)).includes(ANA_OID))
      assert(!(await storageOf(ben.page)).includes(BEN_OID))
    } else {
      await teamsBlock.getByText(`Connected to Microsoft Teams tenant ${TENANT_ID}`).waitFor()
      await teamsBlock.getByText('Told in Teams').waitFor()
    }
    await ana.card(1).getByRole('button', { name: 'Copy review message' }).waitFor()
    await ana.fits(phone ? 'phone-390x844' : 'desktop-1440x900')
    assert.deepEqual(ana.errors, [])
    assert.deepEqual(ben.errors, [])
  } finally {
    await ana.context.close()
    await ben.context.close()
  }
}

export async function walkTeamsNotify(browser) {
  const before = { review: process.env.VITE_VERSION_REVIEW, teams: process.env.VITE_TEAMS_NOTIFY }
  process.env.VITE_VERSION_REVIEW = '1'
  process.env.VITE_TEAMS_NOTIFY = '1'
  const teams = fakeTeams()
  const vite = await createServer({ logLevel: 'silent', server: { port: 0, host: '127.0.0.1' }, plugins: [fixture] })
  try {
    await vite.listen()
    const { port } = vite.httpServer.address()
    const url = `http://127.0.0.1:${port}/`
    const service = await startService(vite, FIRST, {
      TEAMS_NOTIFY: true,
      TEAMS: teams.provider,
      verifyTeamsRecipientAddress: async (uid, email) => email === `${uid}@${DOMAIN}`,
      TEAMS_CALLBACK_ORIGIN: SERVICE,
      APP_ORIGIN: APP,
    })
    await runWalk(browser, url, service, teams, false)
    await runWalk(browser, url, service, teams, true)
    console.log('smoke-teams-notify: desktop and phone walks passed')
  } finally {
    if (before.review === undefined) delete process.env.VITE_VERSION_REVIEW
    else process.env.VITE_VERSION_REVIEW = before.review
    if (before.teams === undefined) delete process.env.VITE_TEAMS_NOTIFY
    else process.env.VITE_TEAMS_NOTIFY = before.teams
    await vite.close()
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { chromium } = await import('playwright')
  const browser = await chromium.launch()
  try {
    await walkTeamsNotify(browser)
  } finally {
    await browser.close()
  }
}
