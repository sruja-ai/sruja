import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { resumeIfLanded } from './smoke-landing.mjs'
import { fixture, LINK, SERVICE, startService } from './smoke-discussion.mjs'

const SWITCHES = ['VITE_TEAM_DISCUSSION', 'VITE_DISCUSSION_NOTICES']

/** Opens the app as this person, on an example that did not come from the link. */
async function join(browser, url, service, uid, phone) {
  const context = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true } : { viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  const person = { page, context, errors: [] }
  page.on('pageerror', (error) => person.errors.push(error.message))
  await page.route('**/test-share/**', async (route) => {
    const asked = route.request()
    const isWrite = asked.method() !== 'GET'
    const answer = await service.request(SERVICE + asked.url().split('/test-share')[1], {
      method: asked.method(), headers: { Authorization: asked.headers().authorization ?? '' }, ...(isWrite ? { body: asked.postData() } : {}),
    })
    return route.fulfill({ status: answer.status, contentType: 'application/json', body: await answer.text() })
  })
  person.act = (control) => phone ? control.tap() : control.press('Enter')
  person.home = (name) => page.locator(phone ? 'button.topbar__diagram' : '.topbar__home').and(page.getByRole('button', { name }))
  person.library = page.getByRole('dialog', { name: 'Library' })
  person.discussion = page.getByRole('dialog', { name: 'Team discussion' })
  /** Loads the page again and waits until the service has said what waits. */
  person.reload = async () => {
    const heard = page.waitForResponse((response) => response.url().endsWith('/me/notices'))
    await page.goto(`${url}?example=orders`)
    await resumeIfLanded(page)
    await heard
  }
  await page.goto(`${url}?example=orders`)
  await resumeIfLanded(page)
  await page.evaluate((who) => window.discussionSmoke.signIn(who), uid)
  return person
}

async function questionAndReply(browser, url, service) {
  const { fetchLinkFeedback, sendLinkFeedback } = await service.load('/src/io/teamFeedback.ts')
  const say = async (uid, change) => {
    const sent = await sendLinkFeedback(LINK, change, uid)
    assert.equal(sent.ok, true)
    return sent.value.id
  }
  const { value: { linkMadeAt } } = await fetchLinkFeedback(LINK, 'ben')
  const anchor = { kind: 'block', diagram: 'orders', id: 'ledger' }
  await say('ben', { action: 'start', linkMadeAt, version: 1, anchor: { kind: 'link' }, text: 'Who is on call?' })
  const id = await say('ben', { action: 'start', linkMadeAt, version: 1, anchor, text: 'Who owns the ledger?' })

  const ana = await join(browser, url, service, 'ana', false)
  const ben = await join(browser, url, service, 'ben', true)
  try {
    // The owner is told of the question while another diagram is open, and the bell's inbox opens it.
    await ana.reload()
    await ana.page.getByRole('button', { name: 'Inbox — 2 waiting' }).click()
    const inbox = ana.page.getByRole('dialog', { name: 'Inbox' })
    await inbox.waitFor()
    await inbox.getByRole('button', { name: /Ledger/ }).click()
    const thread = ana.discussion.locator('.discussion__thread').filter({ hasText: 'Who owns the ledger?' })
    await thread.waitFor()
    assert(await thread.evaluate((item) => item === document.activeElement), 'The thread asked for was not brought into view')
    assert.equal(await ana.discussion.getByRole('button', { name: 'Ask a question' }).count(), 0, 'A question could be asked about another diagram')

    // Reading it there takes that one off the list, also after a reload, and the inbox closed behind the thread.
    await inbox.waitFor({ state: 'detached' })
    await ana.page.keyboard.press('Escape')
    await ana.act(ana.home(/1 discussion waiting for you$/))
    await ana.library.getByRole('button', { name: /^ben@acme\.example asked a question: Who is on call\?/ }).waitFor()
    assert.equal(await ana.library.getByRole('button', { name: /Who owns the ledger\?/ }).count(), 0, 'A thread that was read still waited')
    await ana.page.keyboard.press('Escape')
    await ana.library.waitFor({ state: 'detached' })
    assert(await ana.home(/1 discussion waiting for you$/).evaluate((button) => button === document.activeElement), 'Closing the Library lost the focus')
    await ana.reload()
    await ana.act(ana.home(/1 discussion waiting for you$/))
    await ana.act(ana.library.getByRole('button', { name: /Who is on call\?/ }))
    await ana.discussion.locator('.discussion__thread').filter({ hasText: 'Who is on call?' }).waitFor()
    await ana.home(/Library$/).waitFor({ state: 'attached' })
    await ana.reload()
    await ana.home(/Library$/).waitFor()

    // What was read comes back under "Recently read", also after a reload, and opens the same thread again.
    await ana.page.getByRole('button', { name: 'Inbox' }).click()
    const anaInbox = ana.page.getByRole('dialog', { name: 'Inbox' })
    await anaInbox.getByText('Recently read').waitFor()
    await anaInbox.getByRole('button', { name: /Orders · Ledger/ }).click()
    await ana.discussion.locator('.discussion__thread').filter({ hasText: 'Who owns the ledger?' }).waitFor()
    await ana.page.keyboard.press('Escape')

    // Another account on the same device reads none of it. Signed in while the inbox is open, the sheet stays open and
    // empties out, with nothing of the first account's history, until they have read their own.
    await ana.page.getByRole('button', { name: 'Inbox' }).click()
    await anaInbox.getByText('Recently read').waitFor()
    await ana.page.evaluate((who) => window.discussionSmoke.signIn(who), 'ben')
    await anaInbox.getByText('Recently read').waitFor({ state: 'detached' })
    await anaInbox.getByText('Nothing waits for you.').waitFor()
    assert.equal(await anaInbox.getByText('Recently read').count(), 0, 'Ben was shown Ana\'s recently read discussions')
    assert.equal(await anaInbox.getByRole('button', { name: /Orders · Ledger/ }).count(), 0, 'Ben was shown one of Ana\'s rows')
    await ana.page.keyboard.press('Escape')
    await anaInbox.waitFor({ state: 'detached' })
    await ana.page.evaluate((who) => window.discussionSmoke.signIn(who), 'ana')
    await ana.page.getByRole('button', { name: 'Inbox' }).click()
    await ana.page.getByRole('dialog', { name: 'Inbox' }).getByText('Recently read').waitFor()
    await ana.page.keyboard.press('Escape')

    // The asker, on a phone, is told of the reply even though the thread was resolved, and can go to the block.
    await say('ana', { action: 'reply', id, text: 'The payments team.' })
    await say('ana', { action: 'resolve', id })
    await ben.reload()
    // The phone opens the same inbox from the bell, and Escape hands the focus back to the bell.
    await ben.page.getByRole('button', { name: 'Inbox — 1 waiting' }).click()
    const benInbox = ben.page.getByRole('dialog', { name: 'Inbox' })
    await benInbox.getByRole('button', { name: /Ledger/ }).waitFor()
    await ben.page.keyboard.press('Escape')
    await benInbox.waitFor({ state: 'detached' })
    assert(await ben.page.getByRole('button', { name: 'Inbox — 1 waiting' }).evaluate((button) => button === document.activeElement), 'Closing the inbox lost the focus')
    await ben.act(ben.home(/1 discussion waiting for you$/))
    const reply = ben.library.getByRole('button', { name: /^ana@acme\.example replied: The payments team\./ })
    const { height } = await reply.boundingBox()
    assert(height >= 44, `The row is ${height} high, too low to press`)
    await ben.act(reply)
    await ben.discussion.getByText('The payments team.').waitFor()
    await ben.act(ben.discussion.getByRole('button', { name: 'Show in version 1: Ledger' }))
    await ben.discussion.waitFor({ state: 'detached' })
    await ben.page.locator('.react-flow__node.selected').filter({ hasText: 'Ledger' }).waitFor()
    assert.equal(await ben.library.count(), 0, 'The Library covered the version that was opened')

    // A message written at length stays inside its row on a phone: clamped to a few lines, never overflowing.
    await say('ana', { action: 'reply', id, text: 'The retry timer fires twice within the same minute and the queue accepts both jobs, so the ledger books the payment twice for one order, which is exactly the doubling that the support ticket from last week described in detail and the reviewer asked us to check again before Friday with the numbers from the ledger.' })
    await ben.reload()
    await ben.act(ben.home(/1 discussion waiting for you$/))
    const longRow = ben.library.getByRole('button', { name: /^ana@acme\.example replied: The retry timer/ })
    await longRow.waitFor()
    const overflow = await longRow.evaluate((row) => row.scrollWidth - row.clientWidth)
    assert(overflow <= 0, `A long preview overflowed its row on a phone by ${overflow}px`)
    const rowHeight = (await longRow.boundingBox())?.height ?? 0
    assert(rowHeight <= 100, `A clamped preview still made the row ${rowHeight}px tall`)

    // Someone who lost access is shown nothing, not even a number.
    await say('ana', { action: 'reply', id, text: 'And the platform team.' })
    await service.access('remove-reader')
    await ben.reload()
    await ben.act(ben.home(/^Library — [^—]*$/))
    await ben.library.waitFor()
    assert.equal(await ben.library.getByText('Discussions waiting for you').count(), 0, 'A removed reader was still told of the discussion')
    await ben.page.keyboard.press('Escape')
    await ben.library.waitFor({ state: 'detached' })

    // What ben already read stays findable, and the thread itself, not the inbox, answers that access is gone.
    await ben.page.getByRole('button', { name: 'Inbox' }).click()
    const benRecent = ben.page.getByRole('dialog', { name: 'Inbox' })
    await benRecent.getByText('Recently read').waitFor()
    const ledgerRow = benRecent.getByRole('button', { name: /Orders · Ledger/ })
    await ledgerRow.waitFor()
    // From the keyboard, the way a person can always reach it.
    await ledgerRow.focus()
    await ledgerRow.press('Enter')
    await ben.discussion.waitFor()
    await ben.discussion.getByText(/Ask the owner to add you as a reader/i).waitFor({ timeout: 10_000 })
    await ben.page.keyboard.press('Escape')

    // With everything read, the inbox says so, and the bell goes quiet.
    await ana.reload()
    await ana.page.getByRole('button', { name: 'Inbox' }).click()
    await ana.page.getByRole('dialog', { name: 'Inbox' }).getByText('Nothing waits for you.').waitFor()
    for (const { errors } of [ana, ben]) assert.deepEqual(errors, [])
  } finally {
    await ana.context.close()
    await ben.context.close()
  }
}

/** The owner of a link and a reader on a phone are told of a question and a reply, against the real service code. */
export async function checkNotices(browser) {
  const before = SWITCHES.map((name) => process.env[name])
  for (const name of SWITCHES) process.env[name] = '1'
  const vite = await createServer({ plugins: [fixture], server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' })
  try {
    await vite.listen()
    await questionAndReply(browser, vite.resolvedUrls.local[0], await startService(vite))
  } finally {
    await vite.close()
    SWITCHES.forEach((name, at) => {
      if (before[at] === undefined) delete process.env[name]
      else process.env[name] = before[at]
    })
  }
}
