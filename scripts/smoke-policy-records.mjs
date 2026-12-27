import assert from 'node:assert/strict'

const policy = (id, name, question) => ({
  schemaVersion: 1, id, name, version: '1.0.0', maintainer: 'Platform', description: 'What our team asks.',
  rules: [{ id: 'readers', severity: 'high', appliesTo: ['ledger'], question, why: 'Someone has to know.' }],
})
const diagram = {
  version: 1,
  blocks: [{ type: 'ledger', label: 'Ledger', colour: '#123456', category: 'Data', extends: 'database' }],
  nodes: [{ id: 'ledger', type: 'ledger', name: 'Orders ledger', props: { replicas: 2, backups: true } }],
  edges: [],
  policies: [policy('access', 'Access review', 'Who can read this ledger?'), policy('recovery', 'Recovery readiness', 'When was a restore last tried?')],
}

/** Opens a diagram with the ledger from a file. */
async function openLedger(page, url, content, act = (control) => control.press('Enter')) {
  await page.goto(url)
  await page.locator('.canvas-empty, .react-flow__node').first().waitFor()
  await act(page.locator('.topbar__home, .topbar__diagram[aria-haspopup="dialog"]').first())
  await page.locator('#diagram-file').setInputFiles({ name: 'ledger.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(content)) })
  await page.locator('.react-flow__node').filter({ hasText: 'Orders ledger' }).waitFor()
}

/** Adds evidence and a decision for one of two policies on a block, reopens it by a change and takes each step back: by keyboard at desktop width and by touch on a phone. */
export async function checkPolicyRecords(browser, url, { looks = [[1440, 'light'], [390, 'dark']], shot = async () => {} } = {}) {
  for (const [width, colorScheme] of looks) {
    const phone = width === 390
    const at = `policy records at ${width}px in ${colorScheme}`
    const context = await browser.newContext({ viewport: { width, height: phone ? 844 : 900 }, hasTouch: phone, isMobile: phone, colorScheme, reducedMotion: 'reduce' })
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    const act = (control) => (phone ? control.tap() : control.press('Enter'))
    const shown = (name) => shot(page, `${width}-${colorScheme}-${name}`)
    const focused = async (control, why) => {
      await control.waitFor()
      assert(await control.evaluate((element) => element === document.activeElement), `${at}: ${why}`)
    }
    /** Waits until the app has moved the focus to a control, as it does a frame or two after it opens the properties or goes back to a question. A key pressed before that goes to the wrong control. */
    const focusMovesTo = (control) => control.and(page.locator(':focus')).waitFor()
    const cardOf = (question) => page.locator('.finding').filter({ hasText: question })
    const card = cardOf('Who can read this ledger?')
    const top = (of) => of.getByRole('button', { name: /^Evidence and decisions: / })
    const stands = (standing, of = card) => of.getByRole('button', { name: `Evidence and decisions: ${standing}`, exact: true }).waitFor()
    const button = (name) => card.getByRole('button', { name })
    const openReview = async () => {
      if (!(await page.locator('#inspector-panel').isVisible())) await act(page.getByRole('button', { name: 'Review panel', exact: true }))
      await act(page.getByRole('tab', { name: /^Review/ }))
    }
    /** Fills in the open form in the order of its fields. The keyboard goes from one to the next with Tab. */
    const fill = async (form, values) => {
      for (const [index, [label, value]] of values.entries()) {
        const field = form.getByLabel(label, { exact: true })
        const isChoice = await field.evaluate((element) => element.tagName === 'SELECT')
        if (phone) {
          if (isChoice) await field.selectOption(value)
          else {
            await field.tap()
            await field.fill(value)
          }
          continue
        }
        for (let tabs = 0; index > 0 && tabs < 6 && !(await field.evaluate((element) => element === document.activeElement)); tabs++) await page.keyboard.press('Tab')
        await focused(field, `Tab does not reach "${label}"`)
        await page.keyboard.type(value)
      }
    }
    const undo = async () => {
      if (phone) return act(page.getByRole('button', { name: /^Undo/ }).first())
      await page.getByRole('tab', { name: /^Review/ }).focus()
      await page.keyboard.press('ControlOrMeta+z')
    }
    try {
      await openLedger(page, url, diagram, act)
      await openReview()

      if (phone) {
        // A phone starts by only looking: the records are there and no action is.
        await act(top(card))
        await card.getByText('This diagram is view-only.', { exact: false }).waitFor()
        assert.equal(await button(/^Add evidence/).count(), 0, `${at}: a view-only diagram offers to add evidence`)
        await shown('0-view-only')
        await page.getByRole('button', { name: 'More', exact: true }).tap()
        await page.getByRole('button', { name: 'Edit diagram', exact: true }).tap()
        await openReview()
      }
      if (await top(card).getAttribute('aria-expanded') !== 'true') await act(top(card))

      const add = button(/^Add evidence/)
      await act(add)
      const evidence = card.getByRole('form', { name: 'Evidence about Orders ledger' })
      await focused(evidence.getByLabel('What the evidence says'), 'opening the form does not focus its first field')
      await page.keyboard.press('Escape')
      await evidence.waitFor({ state: 'detached' })
      await focused(add, 'Escape does not give the focus back')
      await act(add)
      await fill(evidence, [['What the evidence says', 'supports'], ['Evidence', 'The access list of November.'], ['Your name', 'Asha']])
      const spill = await page.locator('#inspector-panel').evaluate((element) => element.scrollWidth - element.clientWidth)
      assert(spill <= 0, `${at}: the form is ${spill}px too wide`)
      await shown('1-evidence-form')
      await act(evidence.getByRole('button', { name: 'Save evidence' }))
      await stands('evidence given')
      await focused(add, 'saving evidence does not give the focus back')
      await shown('2-evidence-given')

      const record = button(/^Record a decision/)
      await act(record)
      const decision = card.getByRole('form', { name: 'Decision about Orders ledger' })
      await fill(decision, [['Decision', 'accepted'], ['Reason', 'Two people can read it.']])
      assert.equal(await decision.getByLabel('Your name').inputValue(), 'Asha', `${at}: the name is not remembered`)
      await shown('3-decision-form')
      await act(decision.getByRole('button', { name: 'Save decision' }))
      await stands('decided')
      await focused(record, 'saving a decision does not give the focus back')
      await stands('no evidence', cardOf('When was a restore last tried?'))
      if (phone) {
        const small = await card.locator('.policy-records :is(button, summary, a)').evaluateAll((all) => all.filter((one) => one.getBoundingClientRect().height < 44).map((one) => one.textContent))
        assert.deepEqual(small, [], `${at}: too small for a finger`)
      }
      await shown('4-decided')

      await act(card.locator('.finding__why-toggle'))
      await act(card.getByRole('button', { name: 'Open the properties of Orders ledger' }))
      await focusMovesTo(page.getByRole('tab', { name: 'Properties' }))
      const backups = page.locator('#inspector-panel').getByRole('switch', { name: /backup/i }).first()
      if (phone) await backups.tap()
      else await backups.press('Space')
      await openReview()
      await focusMovesTo(card.locator('.finding__main'))
      await stands('reopened')
      if (await top(card).getAttribute('aria-expanded') !== 'true') await act(top(card))
      await card.getByText('Changed since: properties.').first().waitFor()
      await top(card).evaluate((element) => element.scrollIntoView({ block: 'start' }))
      await shown('5-reopened')

      for (const standing of ['decided', 'evidence given', 'no evidence']) {
        await undo()
        await stands(standing)
      }
      await shown('6-undone')
    } finally {
      await context.close()
    }
  }
}

/** Holds that the part with the records is no loss to the rest when it cannot be fetched, as offline or after a new version is published. */
export async function checkPolicyRecordsUnavailable(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(10000)
  const said = 'Evidence and decisions could not be loaded. Reload the page to see them.'
  try {
    await page.route('**/PolicyRecords-*.js', (route) => route.abort())
    // One copy of a service is what the policy below asks about.
    const service = { id: 'orders', type: 'service', name: 'Orders API', props: { instances: 1 } }
    await openLedger(page, url, { ...diagram, nodes: [...diagram.nodes, service] })
    await page.locator('#review-trigger').click()
    await page.locator('.finding').getByText(said).first().waitFor()
    await page.getByRole('button', { name: 'More', exact: true }).press('Enter')
    await page.getByRole('button', { name: 'Advanced tools' }).press('Enter')
    await page.getByText('Check against a policy', { exact: true }).first().click()
    const sheet = page.getByRole('dialog', { name: 'Check against a policy' })
    await sheet.getByText('Reliability basics', { exact: true }).first().click()
    await sheet.getByText(said).first().waitFor()
  } finally {
    await page.close()
  }
}

/** Holds that a saved diagram opens at startup, records and all, when the file that reads the records cannot be fetched, and that a slow part says it is loading. */
export async function checkPolicyRecordsStartup(browser, url) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const kept = { kind: 'a kind from a later version', policy: 'access', check: 'readers', target: 'ledger' }
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  try {
    await openLedger(page, url, { ...diagram, policyRecords: [kept] })
    const isKept = () => page.waitForFunction((kind) => (localStorage.getItem('sruja') ?? '').includes(kind), kept.kind)
    await isKept()

    await page.route('**/policyRecords-*.js', (route) => route.abort())
    await page.reload()
    await page.locator('.react-flow__node').filter({ hasText: 'Orders ledger' }).waitFor()
    await page.getByText('The evidence and decisions about policy checks could not be checked', { exact: false }).waitFor()
    await isKept()
    await page.unroute('**/policyRecords-*.js')

    let release
    const held = new Promise((done) => { release = done })
    await page.route('**/PolicyRecords-*.js', async (route) => {
      await held
      await route.continue()
    })
    await page.reload()
    await page.locator('#review-trigger').press('Enter')
    const card = page.locator('.finding').filter({ hasText: 'Who can read this ledger?' })
    await card.getByText('Loading evidence and decisions…').waitFor()
    release()
    await card.getByRole('button', { name: 'Evidence and decisions: decision unclear' }).waitFor()
  } finally {
    await context.close()
  }
}

/** Holds that a decision which was replaced can be removed and brought back by keyboard, though its section closes in between. */
export async function checkReplacedDecision(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(10000)
  const about = { check: '00000000-1', type: '00000000-1', properties: '00000000-1', connections: '00000000-1' }
  const decided = (id, by, at) => ({ id, kind: 'decision', policy: 'access', check: 'readers', target: 'ledger', decision: 'accepted', reason: 'Two people can read it.', by, at, about })
  try {
    await openLedger(page, url, { ...diagram, policyRecords: [decided('d1', 'Ravi', '2026-12-01T09:00:00Z'), decided('d2', 'Asha', '2026-12-02T09:00:00Z')] })
    const card = page.locator('.finding').filter({ hasText: 'Who can read this ledger?' })
    await page.locator('#review-trigger').click()
    const top = card.getByRole('button', { name: /^Evidence and decisions: / })
    await top.press('Enter')
    await card.getByText('Decisions not in force: 1').press('Enter')
    await card.getByRole('button', { name: 'Remove the decision by Ravi' }).press('Enter')
    await card.getByText('Decision removed.').waitFor()
    await page.keyboard.press('Enter')
    await card.getByText('Removal undone.').waitFor()
    assert(await card.evaluate((element) => element.contains(document.activeElement)), 'policy records: undoing a removal in a closed section loses the focus')
  } finally {
    await page.close()
  }
}
