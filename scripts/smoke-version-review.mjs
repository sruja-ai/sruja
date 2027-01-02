import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { resumeIfLanded } from './smoke-landing.mjs'
import { block, bundle, DOMAIN, drawing, fixture, LINK, SERVICE, startService } from './smoke-discussion.mjs'

/** How long each answer about a review takes, so that what is said meanwhile is on show and can be pressed again. */
const SLOW = 400
const BEN = `ben@${DOMAIN}`
const SECOND = drawing([block('api', 'Orders API'), block('ledger', 'Ledger'), block('queue', 'Order queue')], [{ id: 'call', from: 'api', to: 'queue', props: {} }])

/** Opens the app as this person, on a copy of version 1 of the link, in a window of their own. */
async function join(browser, url, service, uid, phone) {
  const context = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true } : { viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  // The walk runs inside the full suite, where the page's own rounds share the machine with the other checks.
  page.setDefaultTimeout(20_000)
  const person = { page, context, errors: [], writes: [], offline: false }
  page.on('pageerror', (error) => person.errors.push(error.message))
  await page.route('**/test-share/**', async (route) => {
    const asked = route.request()
    if (person.offline) return route.abort('failed')
    const path = asked.url().split('/test-share')[1]
    const isWrite = asked.method() !== 'GET'
    if (isWrite) person.writes.push(path)
    if (/\/reviews?$|\/versions\//.test(path)) await new Promise((done) => setTimeout(done, SLOW))
    const answer = await service.request(SERVICE + path, {
      method: asked.method(), headers: { Authorization: asked.headers().authorization ?? '' }, ...(isWrite ? { body: asked.postData() } : {}),
    })
    return route.fulfill({ status: answer.status, contentType: 'application/json', body: await answer.text() }).catch(() => undefined)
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
    const small = await person.dialog.locator('button:visible, summary:visible').evaluateAll((all) => all.map((one) => ({ text: one.textContent, box: one.getBoundingClientRect() })).filter(({ box }) => box.width < 24 || box.height < 24).map(({ text }) => text))
    assert.deepEqual(small, [], `${where}: a control is too small to press`)
  }
  return person
}

async function ask(ana, version, people) {
  await ana.act(ana.button(`Ask for a review of version ${version}`))
  await ana.dialog.getByLabel(`Who should review version ${version}?`).fill(people)
  await ana.act(ana.button('Ask for the review'))
}

async function decide(person, opener, choice, reason) {
  await person.act(person.button(opener))
  await person.dialog.getByRole('radio', { name: choice }).check()
  if (reason) await person.dialog.getByRole('textbox').fill(reason)
  await person.act(person.button('Send decision'))
}

async function twoPeople(browser, url, service) {
  const ana = await join(browser, url, service, 'ana', false)
  const ben = await join(browser, url, service, 'ben', true)
  try {
    // An owner cannot review their own version or accidentally grant access.
    await service.access('add-reader', 'cy')
    await ana.open()
    await ana.says('No version has been approved yet. The latest is version 1.')
    await ask(ana, 1, `ana@${DOMAIN}`)
    await ana.says('you cannot also be a reviewer')
    await ana.dialog.getByLabel('Who should review version 1?').fill(`${BEN}, zed@${DOMAIN}`)
    const grant = ana.button('Grant access and request review')
    await grant.waitFor()
    assert.ok(await grant.isDisabled())
    await ana.dialog.getByLabel('Who should review version 1?').fill(`cy@${DOMAIN}`)
    await ana.dialog.getByLabel('Note for the reviewers').fill('Is the ledger right?')
    await ana.act(ana.button('Ask for the review'))
    await ana.button('Sending…').waitFor()
    await ana.card(1).getByText('Waiting for 1 of 1 person').waitFor()

    // She named the wrong person, and puts Ben in their place. The focus stays on that row.
    await ana.act(ana.button(`Ask someone else instead of cy@${DOMAIN}`))
    await ana.dialog.getByLabel(`Who should review instead of cy@${DOMAIN}?`).fill(BEN)
    await ana.act(ana.button('Change reviewer'))
    const replaceBen = ana.button(`Ask someone else instead of ${BEN}`)
    await replaceBen.waitFor()
    assert(await replaceBen.evaluate((one) => one === document.activeElement), 'The focus was lost when the reviewer was changed')
    await ana.fits('desktop with a reviewer to change')

    // Ben is told by the dot, finds it in the Library, and opens that version with its review in front.
    await ben.page.reload()
    await resumeIfLanded(ben.page)
    const library = ben.page.getByRole('button', { name: /1 version waits for your review/ })
    await library.tap()
    // Under a full suite the page can still be settling from the reload; the row's way in is given the time it needs.
    await ben.page.getByRole('button', { name: 'Review version 1 of Orders' }).tap({ timeout: 15_000 })
    await ben.page.getByRole('button', { name: 'Opening version 1…' }).waitFor()
    await ben.ready()
    await ben.card(1).getByText('Waiting for you').waitFor()
    await ben.says('Is the ledger right?')
    await ben.says(`ana@${DOMAIN} asked ${BEN} instead of cy@${DOMAIN}`)
    await ben.says('there is nothing to compare it with')
    await ben.fits('phone')
    // The version is already behind the sheet, so looking at it makes no second copy.
    const copies = () => ben.page.evaluate(() => window.discussionSmoke.countCopies())
    const copiesBefore = await copies()
    await ben.act(ben.button('Open version 1'))
    await ben.page.getByText('This is version 1. When you are ready').waitFor()
    await ben.dialog.waitFor({ state: 'detached' })
    assert.equal(await copies(), copiesBefore, 'Looking at the version made a second copy of it')
    await ben.open()

    // Changes need a reason, and a second press while the answer is on its way sends nothing more.
    await decide(ben, 'Decide on version 1', 'Ask for changes')
    await ben.says('Say what needs to change.')
    await ben.dialog.getByRole('textbox').fill('Put a queue before the ledger')
    const sentBefore = ben.writes.length
    await ben.act(ben.button('Send decision'))
    // Playwright itself will not press a button that says it is busy. A finger will.
    await ben.button('Sending…').tap({ force: true })
    await ben.button('Change your decision on version 1').waitFor()
    assert.equal(ben.writes.length, sentBefore + 1, 'A decision was sent twice')
    await ana.again()
    await ana.card(1).getByText('Changes asked for').first().waitFor()
    await ana.says('Put a queue before the ledger')

    // Ana publishes version 2 while Ben still sees version 1. His approval stays on version 1.
    await ben.ready()
    await service.publish(bundle(SECOND), 1)
    await decide(ben, 'Change your decision on version 1', 'Approve this version')
    await ben.says(`Version 1 was approved by ${BEN}`)
    await ben.says('The latest is version 2. It is newer and has not been approved.')
    assert.equal(await ben.card(2).count(), 0, 'Version 2 was given a review nobody asked for')
    await ben.dialog.getByText('Review audit trail · Version 1').tap()
    await ben.dialog.getByText(/All 2 decisions, oldest first/).waitFor()
    ana.offline = true
    const staleDownloads = []
    ana.page.on('download', file => staleDownloads.push(file))
    await ana.button('Download review history').click()
    await ana.says('Couldn’t verify current decisions')
    assert.equal(staleDownloads.length, 0)
    ana.offline = false
    const [download] = await Promise.all([
      // Ana's open sheet still shows changes requested on version 1.
      ana.page.waitForEvent('download'),
      ana.button('Download review history').click(),
    ])
    const report = JSON.parse(await readFile(await download.path(), 'utf8'))
    assert.equal(report.latestVersion, 2)
    assert.equal(report.reviews[0].version, 1)
    assert.equal(report.reviews[0].outcome, 'approved')
    assert.deepEqual(report.reviews[0].events.map(event => event.action), ['Requested review', 'Replaced reviewer', 'Requested changes', 'Approved'])
    assert.equal(report.reviews[0].events.at(-1).by, BEN)
    assert.equal(report.reviews[0].events.at(-2).note, 'Put a queue before the ledger')

    // The new version needs its own request. Ben sees what changed since the approved one. His answer is lost on the way.
    await ana.again()
    await ask(ana, 2, BEN)
    await ana.card(2).getByText('Waiting for 1 of 1 person').waitFor()
    await ben.again()
    await ben.act(ben.button('What changed since version 1'))
    await ben.says('Comparing version 2 with version 1…')
    await ben.says('Order queue added')
    await ben.says('Orders API → Order queue changed, it was Orders API → Ledger')
    // Ben still has version 1 open. A question from the latest review must target version 2.
    await ben.act(ben.button('Discuss version 2'))
    const discussion = ben.page.getByRole('dialog', { name: 'Team discussion' })
    await ben.act(discussion.getByRole('button', { name: 'Ask a question' }))
    await discussion.getByText('What is it about, in version 2?').waitFor()
    await discussion.getByLabel('Your question').fill('Who monitors the queue?')
    await ben.act(discussion.getByRole('button', { name: 'Send question' }))
    await discussion.getByText('Who monitors the queue?').waitFor()
    await ben.page.keyboard.press('Escape')
    await discussion.waitFor({ state: 'detached' })
    await ben.open()

    await ben.act(ben.button('Decide on version 2'))
    await ben.dialog.getByRole('radio', { name: 'Approve this version' }).check()
    await ben.dialog.getByRole('textbox').fill('The queue is right')
    await ben.fits('phone with the form')
    ben.offline = true
    await ben.act(ben.button('Send decision'))
    await ben.says('this may not have been sent')
    ben.offline = false
    await ben.page.reload()
    await resumeIfLanded(ben.page)
    await ben.page.locator('.react-flow__node').first().waitFor()
    await ben.open()
    assert.equal(await ben.dialog.getByRole('textbox').inputValue(), 'The queue is right', 'The reason was lost in a reload')
    await ben.dialog.getByRole('radio', { name: 'Approve this version' }).check()
    await ben.act(ben.button('Send decision'))
    await ben.says(`Version 2, the latest, was approved by ${BEN}`)
    await ana.again()
    await ana.says(`Version 2, the latest, was approved by ${BEN}`)
    await ana.fits('desktop')

    // The history of the link says it too. Ana's copy is of version 1, so the bar offers the history when she comes back.
    await ana.page.keyboard.press('Escape')
    await ana.dialog.waitFor({ state: 'detached' })
    await ana.page.reload()
    await resumeIfLanded(ana.page)
    await ana.act(ana.page.getByRole('region', { name: 'Newer version' }).getByRole('button', { name: 'History' }))
    await ana.page.getByRole('dialog', { name: 'Version history' }).getByText(`Version 2, the latest, was approved by ${BEN}`).waitFor()

    const shared = await ana.page.evaluate(() => window.discussionSmoke.sharedText())
    assert(!/Put a queue before|The queue is right|Who monitors the queue/.test(shared), 'A decision got into the shared file')

    // A reviewer who is taken off the link neither reads nor decides, and another Workspace is told nothing.
    await service.access('remove-reader')
    await decide(ben, 'Change your decision on version 2', 'Ask for changes', 'Too late')
    await ben.says('Ask the owner to add you as a reader')
    // The reviews go as soon as the next read is refused, which the refusal itself asks for.
    await ben.page.waitForFunction(() => !document.body.textContent.includes('Is the ledger right?'))
    assert.equal(await ben.dialog.locator('.discussion__thread').count(), 0, 'A removed reader still saw the reviews')
    await ben.page.evaluate(() => window.discussionSmoke.signIn('eve'))
    await ben.says('This link opens nothing.')
    await ben.page.evaluate(() => window.discussionSmoke.signIn(null))
    await ben.says('Sign in to see which version')

    for (const { errors, writes } of [ana, ben]) {
      const questions = writes === ben.writes ? [`/s/${LINK}/feedback`] : []
      assert.deepEqual(errors, [])
      assert.deepEqual(writes.filter((path) => path !== `/s/${LINK}/review`), questions, 'Only the reviewer should have sent one question')
    }
  } catch (error) {
    if (process.env.SMOKE_SHOTS) for (const [name, { page }] of Object.entries({ ana, ben })) await page.screenshot({ path: `${process.env.SMOKE_SHOTS}/failed-${name}.png` })
    throw error
  } finally {
    await ana.context.close()
    await ben.context.close()
  }
}

/** Two people, one on a phone, review two versions of a team link against the real service code, with slow answers. The build has it switched on. */
export async function checkVersionReview(browser) {
  const discussion = process.env.VITE_TEAM_DISCUSSION
  process.env.VITE_TEAM_DISCUSSION = '1'
  const before = process.env.VITE_VERSION_REVIEW
  process.env.VITE_VERSION_REVIEW = '1'
  const vite = await createServer({ plugins: [fixture], server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' })
  try {
    await vite.listen()
    // The first page load compiles the whole app on demand; that is nobody's wait to sit in.
    const warm = await browser.newPage()
    await warm.goto(vite.resolvedUrls.local[0], { waitUntil: 'load' })
    await warm.close()
    await twoPeople(browser, vite.resolvedUrls.local[0], await startService(vite))
  } finally {
    await vite.close()
    if (discussion === undefined) delete process.env.VITE_TEAM_DISCUSSION
    else process.env.VITE_TEAM_DISCUSSION = discussion
    if (before === undefined) delete process.env.VITE_VERSION_REVIEW
    else process.env.VITE_VERSION_REVIEW = before
  }
}
