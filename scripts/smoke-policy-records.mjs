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
      await page.goto(url)
      await page.locator('.canvas-empty, .react-flow__node').first().waitFor()
      await act(page.locator('.topbar__home, .topbar__diagram[aria-haspopup="dialog"]').first())
      await page.locator('#diagram-file').setInputFiles({ name: 'ledger.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(diagram)) })
      await page.locator('.react-flow__node').filter({ hasText: 'Orders ledger' }).waitFor()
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
      const backups = page.locator('#inspector-panel').getByRole('switch', { name: /backup/i }).first()
      if (phone) await backups.tap()
      else await backups.press('Space')
      await openReview()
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
