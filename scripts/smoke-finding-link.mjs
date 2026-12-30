import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { addCanvasBlock, resumeIfLanded } from './smoke-landing.mjs'
import { block, drawing, fixture, LINK, SERVICE, startService } from './smoke-discussion.mjs'

/** Waits until `condition` holds, as the person would sit until the page has answered. */
const waitForHeld = async (condition) => {
  for (let turn = 0; turn < 100 && !condition(); turn++) await new Promise((done) => setTimeout(done, 100))
  assert(condition(), 'the page never asked the service for the version')
}

/*
 * A link to one finding of an exact team version (#1103), against the real service code over a database in memory. The
 * publisher's review offers the link only for what the version asks, on the card or on the row, and never for a change
 * made to the copy since; one press puts it on the clipboard and sends nothing. A reader's opening of it lands on that one
 * card, or that one row, with what it is about selected, at a desktop and a phone width; a question the version does not
 * ask, a link that cannot be read, a diagram the version lacks and an old link each open what they should and say what came
 * of it; another Workspace and nobody signed in are refused as any team link is. A link stopped and made again under the
 * same name is another link: the publisher's copy of the old one, after a reload, is told so and offers nothing.
 */

const API = 'Orders API'
const LEDGER = 'Ledger'
const CALL = `${API} → ${LEDGER}`
/** The version: an API nothing calls, which calls two databases the same rules ask about, so the review has cards about one thing and cards about several. */
const FIRST = drawing(
  [block('api', API), { ...block('ledger', LEDGER), type: 'database' }, { ...block('archive', 'Archive'), type: 'database' }],
  [{ id: 'call', from: 'api', to: 'ledger', props: {} }, { id: 'call2', from: 'api', to: 'archive', props: {} }],
)
const DIES = 'What happens when this instance dies?'
const ROW_LINK = '[aria-label^="Copy link to the question about"]'

/**
 * The page's clipboard as the walk sees it: what each write carried, and whether the browser is to refuse it. The browser's
 * own clipboard is not written to: a headless window refuses it, which is the fallback's path and not the one being watched.
 */
function watchClipboard() {
  window.copied = []
  window.refuseCopy = false
  if (navigator.clipboard) {
    navigator.clipboard.writeText = async (text) => {
      if (window.refuseCopy) throw new DOMException('refused', 'NotAllowedError')
      window.copied.push(text)
    }
  }
  document.execCommand = (command) => {
    if (command !== 'copy' || window.refuseCopy) return false
    window.copied.push(document.activeElement?.value ?? '')
    return true
  }
}

/** Opens the app as this person, at the address `at`, in a window of their own. With no `at` the window is made and nothing is opened yet. */
async function join(browser, url, service, who, phone, at = null) {
  const context = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true } : { viewport: { width: 1440, height: 900 } })
  await context.addInitScript(watchClipboard)
  // Says of each document that it is new, so that a navigation that kept the document is told apart from one that made one.
  await context.addInitScript(() => { window.fresh = true })
  if (who !== null) await context.addInitScript((uid) => sessionStorage.setItem('smoke-user', uid), who)
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  const person = { page, context, errors: [], writes: [], reads: [] }
  page.on('console', (message) => {
    if (message.text().includes('Encountered two children with the same key')) person.errors.push(message.text())
  })
  page.on('pageerror', (error) => person.errors.push(error.message))
  // A page that says it could not start is a fault, wherever the walk's own waits were met. The browser's own word of a
  // refused request is not: the refusals below are what the walk asks for.
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) person.errors.push(message.text())
  })
  await page.route('**/test-share/**', async (route) => {
    const asked = route.request()
    const path = asked.url().split('/test-share')[1]
    const isWrite = asked.method() !== 'GET'
    if (isWrite) person.writes.push(path)
    else person.reads.push(path)
    const answer = await service.request(SERVICE + path, {
      method: asked.method(), headers: { Authorization: asked.headers().authorization ?? '' }, ...(isWrite ? { body: asked.postData() } : {}),
    })
    return route.fulfill({ status: answer.status, contentType: 'application/json', body: await answer.text() })
  })
  /** Opens the app at `hash`, as the person would reach it by a link in a page of its own, and waits for the drawing, where `opens` says one is to come. */
  person.go = async (hash, opens = true) => {
    await page.evaluate(() => { window.fresh = false })
    await page.goto(`${url}${hash}`)
    // Two addresses that differ only in their # are one document to the browser: the page is started again over the new one.
    if (!(await page.evaluate(() => window.fresh))) await page.reload()
    if (opens) await resumeIfLanded(page)
  }
  person.toast = (words) => page.getByText(words).first()
  /** How many times the page has read the version, by the walk's own count of what it asked. */
  person.versionReads = () => person.reads.filter((path) => path.endsWith(`/s/${LINK}/versions/1`)).length
  person.copyLinks = () => page.getByRole('button', { name: 'Copy link to this finding', exact: true })
  person.rowLinks = () => page.locator(ROW_LINK)
  /** The control can be pressed: drawn at least 24 by 24, and nothing covers it. */
  person.pressable = async (control, where) => {
    const box = await control.boundingBox()
    assert(box && box.width >= 24 && box.height >= 24, `${where}: a control is too small to press (${box ? `${box.width} by ${box.height}` : 'not drawn'})`)
    assert(await control.evaluate((element) => {
      const rect = element.getBoundingClientRect()
      return element.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2))
    }), `${where}: something covers the control`)
    assert(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth <= 0), `${where}: the page is wider than the window`)
  }
  if (at !== null) await person.go(at, who === 'ana' || who === 'ben')
  return person
}

/** What the page has on show where a link landed: the card the focus is in, the cards and the row marked, and the panel. */
const landedIn = (page) => page.evaluate(() => {
  const card = document.activeElement?.closest('.finding')
  return {
    about: card?.querySelector('.finding__target')?.textContent ?? null,
    question: card?.querySelector('.finding__question')?.textContent ?? null,
    onMain: card?.querySelector('.finding__main') === document.activeElement,
    marked: [...document.querySelectorAll('.finding.is-marked')].map((one) => one.querySelector('.finding__target')?.textContent),
    rows: [...document.querySelectorAll('.finding__target-row.is-marked .finding__target-name')].map((one) => one.textContent),
    panel: document.getElementById('inspector-panel') !== null,
  }
})

const version = (made, finding = '') => `#s=${LINK}&v=1&m=${encodeURIComponent(made)}${finding}`

async function publisherAndReader(browser, url, service, made) {
  const pin = version(made)
  const ana = await join(browser, url, service, 'ana', false, pin)
  const ben = await join(browser, url, service, 'ben', true)
  try {
    // The copy of version 1 is open, and its review offers a link for each finding the version asks: on the card about one
    // thing, and on each row of the cards about two.
    await ana.page.locator('#review-trigger').click()
    await ana.copyLinks().first().waitFor()
    assert.equal(await ana.copyLinks().count(), 1, 'the card about one thing is not offered one link')
    // The cards about two list their rows only once opened, and offer the link on each row then.
    assert.equal(await ana.rowLinks().count(), 0, 'a card about several things offers a link before it is opened')
    for (let shut = await ana.page.locator('.finding__main[aria-expanded="false"]').count(); shut > 0; shut--) await ana.page.locator('.finding__main[aria-expanded="false"]').first().click()
    await ana.rowLinks().first().waitFor()
    assert.deepEqual(await ana.rowLinks().evaluateAll((all) => all.map((one) => one.getAttribute('aria-label'))), [
      'Copy link to the question about Ledger', 'Copy link to the question about Archive',
      'Copy link to the question about Orders API → Ledger', 'Copy link to the question about Orders API → Archive',
      'Copy link to the question about Ledger', 'Copy link to the question about Archive',
      'Copy link to the question about Ledger', 'Copy link to the question about Archive',
    ], 'the rows of the cards about two are not offered a link each')
    await ana.page.locator('.react-flow__node').first().waitFor()

    // A database added to the copy since is asked about by the same rules, in the same words: it joins their cards as a
    // third row, and its rows offer no link, for the version does not ask it. The rows of the version still do.
    await addCanvasBlock(ana.page, 'Database')
    await ana.page.locator('#tab-review').click()
    const joined = ana.page.locator('.finding').filter({ hasText: 'How is this database brought back after a mistake?' })
    const rows = joined.locator('.finding__target-row')
    await rows.filter({ hasText: 'Orders Database' }).waitFor()
    assert.deepEqual(await rows.locator('.finding__target-name').evaluateAll((all) => all.map((one) => one.textContent)), [LEDGER, 'Archive', 'Orders Database'], 'the new block is not listed beside the two the version asks about')
    // The links can appear a moment after the rows, so wait for both before reading them.
    await rows.locator(ROW_LINK).nth(1).waitFor()
    assert.deepEqual(await rows.locator(ROW_LINK).evaluateAll((all) => all.map((one) => one.getAttribute('aria-label'))), ['Copy link to the question about Ledger', 'Copy link to the question about Archive'], 'a block the version does not ask about is offered a link')
    assert.equal(await ana.copyLinks().count(), 1, 'a card about several things offers a link to no one of them, and a finding of the copy alone is offered none')

    // The keyboard reaches the link from the card's own button, and one press copies it: nothing is sent.
    const card = ana.page.locator('.finding').filter({ has: ana.page.locator('.finding__target', { hasText: new RegExp(`^${API}$`) }) })
    // The first of the row's icon buttons, which it stays whatever the press makes it say.
    const link = card.locator('.finding__actions .icon-button').first()
    assert.equal(await link.getAttribute('aria-label'), 'Copy link to this finding')
    const tab = browser.browserType().name() === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab'
    await card.locator('.finding__main').focus()
    await ana.page.keyboard.press(tab)
    assert.equal(await card.locator('.finding__why-toggle').evaluate((one) => one === document.activeElement), true, 'Tab from the card did not reach its why')
    await ana.page.keyboard.press(tab)
    assert.equal(await link.evaluate((one) => one === document.activeElement), true, 'Tab did not reach the link')
    await ana.pressable(link, 'desktop')
    const readsBefore = ana.reads.length
    await ana.page.keyboard.press('Enter')
    await ana.toast('Link copied. Nothing was sent.').waitFor()
    assert.deepEqual(await ana.page.evaluate(() => window.copied), [`${url}${version(made, '&d=orders&r=core-single-instance-service&t=api')}`], 'another link, or more than one, was copied')
    assert.equal(await link.getAttribute('aria-label'), 'Link copied', 'the button does not say what came of the press')
    assert.equal(await link.evaluate((one) => one === document.activeElement), true, 'the copy took the focus off the button')
    assert.equal(ana.reads.length - readsBefore, 0, 'copying a link asked the service for something')

    // Where the browser refuses the clipboard, that is said, the button keeps the focus, and nothing is thrown.
    await ana.page.evaluate(() => { window.refuseCopy = true })
    await ana.page.keyboard.press('Enter')
    await ana.toast('Could not copy the link. Your browser did not allow the copy.').waitFor()
    assert.equal(await link.getAttribute('aria-label'), 'The browser would not allow the copy of the link')
    assert.equal(await link.evaluate((one) => one === document.activeElement), true, 'a refused copy took the focus off the button')
    assert.equal(await ana.page.evaluate(() => window.copied.length), 1, 'a refused copy copied something')

    // The reader, on a phone: the link opens the version once, at that one card, with its block selected and the review on show.
    await ben.go(version(made, '&d=orders&r=core-single-instance-service&t=api'))
    await ben.page.locator('.finding.is-marked').first().waitFor()
    const landed = await landedIn(ben.page)
    assert.equal(landed.about, API, `the focus is not in the card about the API: ${JSON.stringify(landed)}`)
    assert.equal(landed.question, DIES)
    assert(landed.onMain, 'the focus is not on the card itself')
    assert.deepEqual(landed.marked, [API], 'another card is marked, or none is')
    assert.equal(await ben.page.locator('.lens-switch').getByRole('button', { name: 'Questions' }).getAttribute('aria-pressed'), 'true')
    assert(landed.panel, 'the review is not on show')
    await ben.page.locator('.react-flow__node.selected').filter({ hasText: API }).waitFor()
    assert.equal(await ben.page.evaluate(() => window.copied.length), 0, 'the reader copied something')

    // A finding of a card about several things lands on that card with its list open, and marks the one row.
    await ben.go(version(made, '&d=orders&r=core-no-timeout&t=call'))
    await ben.page.locator('.finding__target-row.is-marked').first().waitFor()
    const inRow = await landedIn(ben.page)
    assert.equal(inRow.question, 'What happens when the downstream hangs?', `the focus is not in the card about the calls: ${JSON.stringify(inRow)}`)
    assert.deepEqual(inRow.rows, [CALL], 'the row of the connection is not the one marked')
    await ben.page.locator('.react-flow__edge.selected').first().waitFor()

    // A link naming a diagram by an id this browser gave one of its own copies, which the version never had, reaches
    // nothing of that copy: the version opens once more, and that is said.
    const openId = () => ben.page.evaluate(async () => (await import('/src/state/diagrams.ts')).useDiagrams.getState().id)
    const own = await openId()
    assert(own, 'the open copy has no id of its own')
    const kept = await ben.page.evaluate(() => window.discussionSmoke.countCopies())
    await ben.go(version(made, `&d=${own}&r=core-single-instance-service&t=api`))
    await ben.toast('That diagram is not in the version the link opened, so its question cannot be shown.').waitFor()
    assert.equal(await ben.page.locator('.finding.is-marked').count(), 0, 'a diagram the version does not have was landed on')
    assert.equal(await ben.page.evaluate(() => window.discussionSmoke.countCopies()), kept + 1, 'the version did not open once more')
    assert.notEqual(await openId(), own, 'the link left the earlier copy open, or went back to it')

    // A link whose question the version does not ask: that is said, and its block is selected.
    await ben.go(version(made, '&d=orders&r=core-db-no-backup&t=api'))
    await ben.toast('Version 1 does not ask that question. The block it was about is selected.').waitFor()
    await ben.page.locator('.react-flow__node.selected').filter({ hasText: API }).waitFor()
    assert.equal(await ben.page.locator('.finding.is-marked').count(), 0, 'a question the version does not ask landed on a card')

    // One whose finding cannot be read, and one whose diagram is not in the version: the version opens, and that is said.
    await ben.go(version(made, '&r=core-single-instance-service'))
    await ben.toast('The link names a question that could not be read, so the version is shown without it.').waitFor()
    assert.equal(await ben.page.locator('.finding.is-marked').count(), 0, 'a finding that could not be read landed on a card')
    await ben.go(version(made, '&d=nope&r=core-single-instance-service&t=api'))
    await ben.toast('That diagram is not in the version the link opened, so its question cannot be shown.').waitFor()

    // An old link, to the version alone, opens the version as it did, and a reader's own review offers the links too.
    const copies = await ben.page.evaluate(() => window.discussionSmoke.countCopies())
    await ben.go(pin)
    await ben.toast('Orders (version 1)').first().waitFor()
    assert.equal(await ben.page.getByText('could not be read').count(), 0, 'an old link is told of a finding')
    assert.equal(await ben.page.evaluate(() => window.discussionSmoke.countCopies()), copies + 1, 'the old link did not open the version once')
    await ben.copyLinks().first().waitFor()
    assert.equal(await ben.copyLinks().count(), 1, "the reader's review does not offer the card's link")
    for (let shut = await ben.page.locator('.finding__main[aria-expanded="false"]').count(); shut > 0; shut--) await ben.page.locator('.finding__main[aria-expanded="false"]').first().click()
    assert.equal(await ben.rowLinks().count(), 8, "the reader's review does not offer each row's link")

    // The link is stopped and made again under the same name, with the same drawing, so its version 1 asks the same things.
    // After a reload the publisher's copy is of the old link: the service says so, and no link is offered from it.
    const { endTeamShare } = await service.load('/src/io/ownedShares.ts')
    assert.equal((await endTeamShare(LINK, 'ana')).ok, true)
    await service.publish(FIRST, null)
    const before = ana.versionReads()
    await ana.page.reload()
    await resumeIfLanded(ana.page)
    await ana.page.locator('.finding').first().waitFor()
    await waitForHeld(() => ana.versionReads() > before)
    await ana.page.waitForTimeout(600)
    assert.equal(await ana.copyLinks().count(), 0, 'a copy of the old link offers a link to the new one')
    assert.equal(await ana.rowLinks().count(), 0, 'a copy of the old link offers a link on a row to the new one')
    assert(await ana.page.locator('.finding').filter({ hasText: DIES }).count() > 0, 'the copy itself did not come back')

    for (const { errors, writes } of [ana, ben]) {
      assert.deepEqual(errors, [])
      assert.deepEqual(writes, [], 'copying or opening a link wrote something to the service')
    }
    return pin
  } catch (error) {
    if (process.env.SMOKE_SHOTS) for (const [name, { page }] of Object.entries({ ana, ben })) await page.screenshot({ path: `${process.env.SMOKE_SHOTS}/failed-${name}.png` })
    throw error
  } finally {
    await ana.context.close()
    await ben.context.close()
  }
}

async function refused(browser, url, service, pin) {
  // Another Workspace is told the link is not theirs, and nobody signed in is asked to sign in: neither lands anywhere.
  const link = `${pin}&d=orders&r=core-single-instance-service&t=api`
  const eve = await join(browser, url, service, 'eve', false, link)
  try {
    await eve.toast('This team link is for one Workspace.').waitFor()
    assert.equal(await eve.page.locator('.finding').filter({ hasText: DIES }).count(), 0, 'a refused link opened the version')
    assert.equal(await eve.page.locator('.finding.is-marked').count(), 0, 'a refused link landed on a card')
  } finally {
    await eve.context.close()
  }
  const nobody = await join(browser, url, service, null, false, link)
  try {
    await nobody.toast('Sign in to open this team link.').waitFor()
    assert.equal(await nobody.page.locator('.finding').filter({ hasText: DIES }).count(), 0, 'a link nobody is signed in for opened the version')
    assert(nobody.page.url().includes(`#s=${LINK}`), 'the link was taken out of the address before it could open')
  } finally {
    await nobody.context.close()
  }
}

/** The publisher copies a link to one finding and a reader lands on it, against the real service code, with a denied account and nobody signed in refused. */
export async function checkFindingLink(browser) {
  const vite = await createServer({ plugins: [fixture], server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' })
  try {
    await vite.listen()
    // The first page load compiles the whole app on demand; that is nobody's wait to sit in.
    const warm = await browser.newPage()
    await warm.goto(vite.resolvedUrls.local[0], { waitUntil: 'load' })
    await warm.close()
    const service = await startService(vite, FIRST)
    const made = (await (await service.request(SERVICE + `/s/${LINK}/versions/1`, { headers: { Authorization: 'Bearer ana' } })).json()).linkMadeAt
    const pin = await publisherAndReader(browser, vite.resolvedUrls.local[0], service, made)
    await refused(browser, vite.resolvedUrls.local[0], service, pin)
  } finally {
    await vite.close()
  }
}
