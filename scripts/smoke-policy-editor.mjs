import assert from 'node:assert/strict'
import { resumeIfLanded } from './smoke-landing.mjs'
import { readFile } from 'node:fs/promises'

export async function checkPolicyEditor(browser, url) {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const phone = width === 390
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: phone, reducedMotion: 'reduce' })
    page.setDefaultTimeout(5000)
    const dialog = page.getByRole('dialog', { name: 'Check against a policy' })
    const button = name => dialog.getByRole('button', { name, exact: true })
    const field = name => dialog.getByLabel(name, { exact: true })
    const focused = async control => {
      await control.waitFor()
      assert(await control.evaluate(element => element === document.activeElement), `${width}px lost focus on ${control}`)
    }
    const fit = async () => {
      const spill = await dialog.evaluate(card => [card, card.querySelector('.policy')].some(el => el && el.scrollWidth > el.clientWidth))
      assert(!spill, `Policy sheet scrolls sideways at ${width}px`)
    }
    const reach = async control => {
      await control.waitFor()
      for (let i = 0; i < 50; i++) {
        if (await control.evaluate(element => element === document.activeElement)) return
        await page.keyboard.press('Tab')
      }
      assert.fail(`Tab could not reach ${control}`)
    }
    const act = async control => {
      if (phone) return control.tap()
      await reach(control)
      await page.keyboard.press('Enter')
    }
    const write = async (name, value) => {
      const input = field(name)
      if (phone) {
        await input.tap()
        await input.fill(value)
      } else {
        await reach(input)
        await page.keyboard.press('ControlOrMeta+a')
        await page.keyboard.type(value)
      }
      await focused(input)
    }
    const choose = async (name, value, keys) => {
      const select = field(name)
      if (phone) {
        await select.tap()
        await select.selectOption(value)
      } else {
        await reach(select)
        await page.keyboard.type(keys)
      }
      assert.equal(await select.inputValue(), value)
      await focused(select)
    }
    try {
      await page.goto(`${url}?example=orders`)
      await resumeIfLanded(page)
      const open = async control => phone ? control.tap() : control.press('Enter')
      await open(page.getByRole('button', { name: /^More/ }).first())
      const row = page.getByRole('button', { name: 'Check against a policy' })
      if (!(await row.isVisible())) await open(page.getByRole('button', { name: /^Advanced/ }))
      await open(row)
      // A fetch still running when the editor opens is stopped, and the list says so.
      const address = new URL('slow-policy.json', url).href
      await page.route(address, () => {})
      await dialog.locator('#policy-url').fill(address)
      await dialog.getByRole('button', { name: 'Fetch', exact: true }).click()
      await act(button('New policy'))
      await focused(field('Policy name'))
      await act(button('Back to policies'))
      await dialog.getByText('was not imported, because the policy editor was opened').waitFor()
      await dialog.getByRole('button', { name: 'Fetch', exact: true }).waitFor()
      await act(button('New policy'))
      await focused(field('Policy name'))
      await act(button('Preview'))
      await focused(field('Policy name'))
      await dialog.getByText('Write a question.').waitFor()
      await write('Policy name', 'Store ownership')
      await write('Maintainer', 'Data team')
      await write('Description', 'Review the database contact.')
      await write('Question', 'Who owns this database?')
      await write('Why ask this?', 'We need a contact.')
      await choose('Applies to', 'database', 'Database')
      await act(dialog.locator('summary').filter({ hasText: 'Conditions' }))
      await choose('Ask this question', 'all', 'When all')
      await choose('Property', 'owner', 'Owner')
      const advisory = dialog.locator('summary').filter({ hasText: 'Turn off advisory' })
      await act(advisory)
      const firstQuestion = dialog.getByRole('checkbox').first()
      if (phone) await firstQuestion.tap()
      else {
        await reach(firstQuestion)
        await page.keyboard.press('Space')
      }
      await focused(firstQuestion)
      assert(await firstQuestion.isChecked())
      await fit()
      if (!phone) await page.keyboard.press('Shift+Tab')
      await act(advisory)
      await act(button('Preview'))
      await focused(dialog.locator('#policy-preview'))
      await dialog.getByText(/^Questions raised · .+/).waitFor()
      await fit()
      if (phone) await act(button('Close'))
      else await page.keyboard.press('Escape')
      await focused(button('Keep editing'))
      await act(button('Keep editing'))
      await focused(field('Policy name'))
      const downloading = page.waitForEvent('download')
      await act(button('Download'))
      const download = await downloading
      await focused(button('Download'))
      const buffer = await readFile(await download.path())
      const policy = JSON.parse(buffer)
      assert.equal(policy.turnsOff.length, 1)
      assert.deepEqual(policy.rules[0].when, { all: [{ prop: 'owner', isEmpty: true }] })
      await act(button('Use in this session'))
      const heading = dialog.getByRole('heading', { name: 'Store ownership' })
      await focused(heading)
      await dialog.getByText(/^No policy yet/).waitFor()
      await page.locator('#policy-file').setInputFiles({ name: 'team.json', mimeType: 'application/json', buffer })
      await dialog.getByText(/already imported/).waitFor()
      await act(button('Add to this diagram’s review'))
      const remove = button('Remove from this diagram’s review')
      await focused(remove)
      await fit()
      await choose('Policy to copy', JSON.stringify(['Diagram', policy.id]), 'Diagram')
      await act(button('Change a copy'))
      await focused(field('Policy name'))
      await write('Version', '2.0.0')
      await act(button('Use in this session'))
      await focused(heading)
      await act(button('Update this diagram to v2.0.0'))
      await focused(remove)
      await dialog.getByRole('region', { name: 'In this diagram’s review' }).getByText(/v2.0.0/).waitFor()
      await fit()
      await act(button('New policy'))
      await focused(field('Policy name'))
      await write('Policy name', 'Discard this')
      await act(button('Back to policies'))
      await focused(button('Keep editing'))
      await act(button('Discard changes'))
      await focused(button('New policy'))
    } finally {
      await page.close()
    }
  }
  await checkPolicyDiscoveryFromPacks(browser, url)
}

/** Verifies reaching the policy editor from Review → Choose checks by keyboard and touch, focus return, and session vs saved persistence (#864). */
async function checkPolicyDiscoveryFromPacks(browser, url) {
  for (const [width, height] of [[1366, 768], [390, 844]]) {
    const phone = width === 390
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: phone, ...(phone ? { isMobile: true } : {}), reducedMotion: 'reduce' })
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    const dialog = page.getByRole('dialog', { name: 'Check against a policy' })
    const openPacks = async () => {
      const act = (control) => (phone ? control.tap() : control.click())
      const tab = page.getByRole('tab', { name: /^Review/ })
      if (!(await tab.isVisible())) await act(page.getByRole('button', { name: /review panel/i }).first())
      await tab.waitFor()
      if ((await tab.getAttribute('aria-selected')) !== 'true') await act(tab)
      await act(page.getByRole('button', { name: 'Choose checks', exact: true }))
      const trigger = page.getByRole('button', { name: 'Create or import a policy', exact: true })
      await trigger.waitFor()
      await trigger.scrollIntoViewIfNeeded()
      return trigger
    }
    try {
      await page.goto(`${url}?example=orders`)
      await resumeIfLanded(page)
      const trigger = await openPacks()
      if (phone) {
        const box = await trigger.boundingBox()
        assert(box && box.width >= 44 && box.height >= 44, `phone Create or import a policy target too small: ${JSON.stringify(box)}`)
      }
      assert(!(await page.locator('.inspector').evaluate((el) => el.scrollWidth > el.clientWidth)), `packs panel overflows at ${width}px`)
      if (phone) await trigger.tap()
      else {
        await trigger.focus()
        await page.keyboard.press('Enter')
      }
      await dialog.waitFor()
      const explanation = dialog.getByText('How policy checks work', { exact: true })
      if (phone) await explanation.tap()
      else await explanation.press('Enter')
      await dialog.getByText(/do not block CI/i).waitFor()
      await dialog.getByText(/Owner in About/i).waitFor()
      const newPolicy = dialog.getByRole('button', { name: 'New policy', exact: true })
      if (phone) await newPolicy.tap()
      else await newPolicy.press('Enter')
      await dialog.getByLabel('Policy name', { exact: true }).waitFor()
      if (phone) await dialog.getByRole('button', { name: 'Close', exact: true }).tap()
      else await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
      assert(await trigger.evaluate((el) => el === document.activeElement), `${width}px closing policy editor did not return focus to Create or import a policy`)

      // Session-only policy stays on sheet reopen, clears on reload, and persists once added to the diagram's review.
      await (phone ? trigger.tap() : trigger.press('Enter'))
      await dialog.waitFor()
      await (phone ? newPolicy.tap() : newPolicy.press('Enter'))
      await dialog.getByLabel('Policy name', { exact: true }).fill('DB ownership')
      await dialog.getByLabel('Maintainer', { exact: true }).fill('Platform')
      await dialog.getByLabel('Description', { exact: true }).fill('Check database owner.')
      await dialog.getByLabel('Question', { exact: true }).fill('Who owns this database?')
      await dialog.getByLabel('Why ask this?', { exact: true }).fill('Ownership is required.')
      await dialog.getByRole('button', { name: 'Use in this session', exact: true }).click()
      const applied = dialog.getByRole('region', { name: 'In this diagram’s review' })
      await applied.getByText(/No policy yet/).waitFor()
      await dialog.getByRole('button', { name: 'Close', exact: true }).click()
      await dialog.waitFor({ state: 'hidden' })
      await (phone ? trigger.tap() : trigger.press('Enter'))
      await dialog.getByRole('heading', { name: 'DB ownership' }).waitFor()

      await page.reload()
      await page.locator('.react-flow__node').first().waitFor()
      const afterReload = await openPacks()
      await (phone ? afterReload.tap() : afterReload.press('Enter'))
      await dialog.waitFor()
      assert.equal(await dialog.getByRole('heading', { name: 'DB ownership' }).count(), 0, `${width}px session-only policy persisted after reload`)

      await page.locator('#policy-file').setInputFiles({
        name: 'db-owner.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify({
          schemaVersion: 1,
          id: 'db-owner-check',
          name: 'DB ownership',
          version: '1.0.0',
          maintainer: 'Platform',
          description: 'Check database owner property.',
          rules: [{ id: 'owner-prop', severity: 'warn', appliesTo: ['database'], question: 'Who owns this database?', why: 'Ownership is required.' }],
        })),
      })
      await dialog.getByRole('button', { name: 'Add to this diagram’s review', exact: true }).click()
      await applied.getByText('DB ownership').waitFor()
      await page.waitForFunction(() => localStorage.getItem('sruja')?.includes('db-owner-check'))
      await page.reload()
      await page.locator('.react-flow__node').first().waitFor()
      const savedTrigger = await openPacks()
      await (phone ? savedTrigger.tap() : savedTrigger.press('Enter'))
      await dialog.getByRole('region', { name: 'In this diagram’s review' }).getByText('DB ownership').waitFor()
    } finally {
      await context.close()
    }
  }
}
