import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { resumeIfLanded } from './smoke-landing.mjs'
import { fixture, SERVICE, startService } from './smoke-discussion.mjs'

const SYSTEM = 'checkoutsystem01'

/** Publishes Checkout, a system of the Payments team, and lists it in the directory. Returns a function that publishes its next version, and one that stops its link. */
export async function listCheckout(vite, service) {
  const { sendTeamShare } = await vite.ssrLoadModule('/src/io/teamPublish.ts')
  const { setDirectoryListed } = await vite.ssrLoadModule('/src/io/workspaceDirectory.ts')
  const model = {
    version: 1, nodes: [{ id: 'cart', type: 'service', name: 'Cart API', props: {} }], edges: [], dismissed: [], packs: [],
    layout: { cart: { x: 0, y: 0, w: 200, h: 64 } }, about: { owner: 'Payments' }, overview: { purpose: 'Takes the order and the payment.' },
  }
  const diagram = { version: 2, systems: [{ id: 's', name: 'Checkout', rootDiagramId: 'main' }], diagrams: [{ id: 'main', name: 'Checkout', systemId: 's', parent: null, model }] }
  let version = null
  const publish = async () => {
    const sent = await sendTeamShare(SYSTEM, { title: 'Checkout', days: 30, note: '', summary: '', lastSeen: version, diagram }, 'ana')
    assert.equal(sent.ok, true)
    return version = (version ?? 0) + 1
  }
  await publish()
  assert.equal((await setDirectoryListed(SYSTEM, true, 'ana')).ok, true)
  return { publish, stop: () => service.request(`${SERVICE}/s/${SYSTEM}`, { method: 'DELETE', headers: { Authorization: 'Bearer ana' } }) }
}

/** Links a block to Checkout, opens it from the block, and loses the network, the sign-in and the link itself. */
export async function linkedSystemWalk(browser, url, service, checkout, stopsLink, phone, shot = async () => undefined) {
  const context = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : { viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  const errors = []
  const net = { offline: false, delay: 0, headAsks: 0 }
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/test-share/**', async (route) => {
    const asked = route.request()
    if (net.offline) return route.abort('failed')
    if (asked.url().endsWith('/head')) net.headAsks++
    if (net.delay) await new Promise((done) => setTimeout(done, net.delay))
    const isWrite = asked.method() !== 'GET'
    const answer = await service.request(SERVICE + asked.url().split('/test-share')[1], {
      method: asked.method(), headers: { Authorization: asked.headers().authorization ?? '' }, ...(isWrite ? { body: asked.postData() } : {}),
    })
    return route.fulfill({ status: answer.status, contentType: 'application/json', body: await answer.text() })
  })
  const press = (control) => (phone ? control.tap() : control.press('Enter'))
  const signIn = (uid) => page.evaluate((who) => window.discussionSmoke.signIn(who), uid)
  const block = page.locator('.react-flow__node').filter({ hasText: 'Orders API' })
  const mark = block.locator('.block__system')
  const section = page.locator('.form-section').filter({ hasText: 'Another team’s system' })
  const sheet = page.getByRole('dialog', { name: 'Link to a published system' })
  const showBlock = async () => {
    const properties = page.getByRole('tab', { name: 'Properties' })
    const panelButton = page.getByRole('button', { name: /review panel/i }).first()
    // On a phone the panel covers the block.
    if (phone && await properties.isVisible()) await press(panelButton)
    if (!phone) await block.focus()
    await press(block)
    await properties.waitFor()
    await press(properties)
    await section.scrollIntoViewIfNeeded()
  }
  try {
    await page.goto(`${url}?example=orders`)
    await resumeIfLanded(page)
    await block.first().waitFor()
    await signIn('ben')
    await showBlock()
    await shot('1-unlinked')
    await press(section.getByRole('button', { name: 'Link to a published system' }))
    await sheet.getByText('Checkout', { exact: true }).waitFor()
    await shot('2-sheet')
    await press(sheet.getByRole('button', { name: 'Link to Checkout, Payments' }))
    await sheet.waitFor({ state: 'detached' })
    await section.getByText('Payments').waitFor()
    await mark.getByText('Payments').waitFor()
    assert.equal(await page.evaluate(() => document.activeElement === document.body), false, 'Choosing a system lost the focus')
    await shot('3-linked')

    // A reload keeps the link, and the name is looked up again.
    await page.reload()
    await mark.getByText('Payments').waitFor()

    // From the block, with a slow answer, there and back.
    net.delay = 600
    if (phone) {
      // A tap on the block selects it, even where the mark is close by.
      await showBlock()
      await press(section.getByRole('button', { name: 'Open system' }))
    } else await press(mark)
    await mark.getByText('Opening…').waitFor()
    await page.getByText(/This is a copy of the published (system|“Checkout”)/).waitFor()
    net.delay = 0
    await shot('4-opened')
    await press(page.getByRole('button', { name: /^Back to “/ }))
    await mark.getByText('Payments').waitFor()
    await shot('5-back')

    // Without the network the diagram opens and works, no name is shown, and another try finds it.
    net.offline = true
    await page.reload()
    await mark.getByText('Another team').waitFor()
    await showBlock()
    await section.getByText('the share service did not answer').waitFor()
    assert.equal(await section.getByRole('button', { name: /Open system/ }).count(), 0)
    await shot('6-offline')
    net.offline = false
    await press(section.getByRole('button', { name: 'Try again' }))
    await section.getByText('Payments').waitFor()

    // Someone of another Workspace on the same browser sees no name.
    await signIn('eve')
    await section.getByText('This system cannot be opened').waitFor()
    assert(!/Checkout|Payments/.test(await page.locator('body').innerText()), 'A person without access saw the name')
    await shot('7-no-access')
    await signIn(null)
    await section.getByText('Sign in to see which system this is.').waitFor()
    await signIn('ben')
    await section.getByText('Payments').waitFor()

    // The copy opened before is still here, and no other is made. Its Overview says that a newer version was published.
    const newest = await checkout.publish()
    const copies = await page.evaluate(() => window.discussionSmoke.countCopies())
    const notice = page.getByRole('region', { name: 'Newer version' })
    const openCopy = async () => {
      await press(section.getByRole('button', { name: 'Open system' }))
      await page.getByText(/This is the copy of (that system|“Checkout”) you already have/).waitFor()
      assert.equal(await page.evaluate(() => window.discussionSmoke.countCopies()), copies)
    }
    const goBack = async (stopped = false) => {
      await press(page.getByRole('button', { name: /^Back to “/ }))
      // The way back picks the block again, so its properties are one tab away.
      await mark.getByText(stopped ? 'Another team' : 'Payments').waitFor()
      const properties = page.getByRole('tab', { name: 'Properties' })
      if (!(await properties.isVisible())) await press(page.getByRole('button', { name: /review panel/i }).first())
      await press(properties)
    }
    await openCopy()
    await page.locator('.ovpage').waitFor()
    await notice.getByText(`A newer version, ${newest}, was published`).waitFor()
    await shot('9-newer-version')
    // Going to the diagram and back draws the same notice, once, and asks the service nothing.
    const asks = net.headAsks
    await press(page.getByRole('button', { name: /^Resume diagram/ }))
    await page.locator('.ovpage').waitFor({ state: 'detached' })
    assert.equal(await notice.count(), 1)
    await page.goBack()
    await page.locator('.ovpage').waitFor()
    assert.equal(await notice.count(), 1)
    assert.equal(net.headAsks, asks)
    await goBack()

    // Narrow the same link to a service in the saved copy.
    await press(section.getByRole('button', { name: 'Change', exact: true }))
    await sheet.getByRole('searchbox').fill('Cart API')
    await press(sheet.getByRole('button', { name: 'Search', exact: true }))
    await press(sheet.getByRole('button', { name: /Link to Cart API/ }))
    await sheet.waitFor({ state: 'detached' })
    await openCopy()
    await page.locator('.react-flow__node.selected').filter({ hasText: 'Cart API' }).waitFor()
    await goBack()

    // Once the owner has stopped the link, the copy still opens and no version is named.
    if (stopsLink) {
      await checkout.stop()
      const refused = page.waitForResponse((response) => response.url().endsWith('/head'))
      await openCopy()
      assert.equal((await refused).status(), 404)
      assert.equal(await notice.count(), 0)
      await goBack(true)
    }
    await press(section.getByRole('button', { name: 'Remove link' }))
    await section.getByRole('button', { name: 'Link to a published system' }).waitFor()
    assert.equal(await mark.count(), 0)
    await shot('8-removed')
    assert.deepEqual(errors, [])
  } catch (error) {
    await shot('failed')
    throw error
  } finally {
    await context.close()
  }
}

/** The walk with the keys and with touch, against the real service code. */
export async function checkLinkedSystem(browser) {
  const vite = await createServer({ plugins: [fixture], server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' })
  try {
    await vite.listen()
    const service = await startService(vite)
    const checkout = await listCheckout(vite, service)
    const [url] = vite.resolvedUrls.local
    await linkedSystemWalk(browser, url, service, checkout, false, true)
    await linkedSystemWalk(browser, url, service, checkout, true, false)
  } finally {
    await vite.close()
  }
}
