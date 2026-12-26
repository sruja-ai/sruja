import assert from 'node:assert/strict'
import { resumeIfLanded } from './smoke-landing.mjs'

const rule = { id: 'owner', severity: 'high', appliesTo: ['database'], question: 'Who runs this store at night?', why: 'Someone has to be called.' }
const policy = (version, question) => ({
  schemaVersion: 1, id: 'acme-team', name: 'Acme team rules', version, maintainer: 'Platform', description: 'What our team asks.',
  rules: [{ ...rule, question }], turnsOff: ['core-db-no-backup'],
})

/** Adds a team's policy to the review of a diagram, updates it and removes it, by keyboard at desktop width and by touch on a phone. */
export async function checkTeamPolicy(browser, url) {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const phone = width === 390
    const at = `team policy at ${width}px`
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: phone })
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    const act = (control) => (phone ? control.tap() : control.press('Enter'))
    const dialog = page.getByRole('dialog', { name: 'Check against a policy' })
    const button = (name) => dialog.getByRole('button', { name })
    const applied = dialog.getByRole('region', { name: 'In this diagram’s review' })
    const openSheet = async () => {
      await act(page.getByRole('button', { name: /^More/ }).first())
      const row = page.getByRole('button', { name: 'Check against a policy' })
      if (!(await row.isVisible())) await act(page.getByRole('button', { name: /^Advanced/ }))
      await act(row)
      await dialog.waitFor()
    }
    const openReview = async () => {
      await dialog.getByRole('button', { name: 'Close' }).click()
      await dialog.waitFor({ state: 'hidden' })
      const tab = page.getByRole('tab', { name: /^Review/ })
      if (!(await tab.isVisible())) await act(page.getByRole('button', { name: /review panel/i }).first())
      await act(tab)
    }
    const load = (value) => page.locator('#policy-file').setInputFiles({ name: 'acme.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(value)) })

    try {
      await page.goto(`${url}?example=orders`)
      await resumeIfLanded(page)
      await openSheet()
      await applied.getByText('No policy yet.', { exact: false }).waitFor()
      await load(policy('1.0.0', rule.question))
      await dialog.getByText(/^No longer asked: /).waitFor()
      await act(button('Add to this diagram’s review'))
      const remove = button('Remove from this diagram’s review')
      await remove.waitFor()
      if (!phone) assert(await remove.evaluate((element) => element === document.activeElement), `${at}: adding the policy lost the focus`)
      await applied.getByText('Acme team rules').waitFor()
      const spill = await dialog.evaluate((element) => element.scrollWidth - element.clientWidth)
      assert(spill <= 0, `${at}: the sheet is ${spill}px too wide`)

      await openReview()
      const group = page.getByRole('region', { name: 'Acme team rules 1.0.0' })
      await group.getByText(rule.question).first().waitFor()
      await page.getByText('1 question turned off by a policy').waitFor()

      await page.waitForFunction(() => localStorage.getItem('sruja')?.includes('acme-team'))
      await page.reload()
      await page.locator('.react-flow__node').first().waitFor()
      await openSheet()
      await applied.getByText('v1.0.0', { exact: false }).waitFor()
      await load(policy('2.0.0', 'Who is on call for this store?'))
      await dialog.getByText('Changed check: Who is on call for this store?').waitFor()
      await act(button('Update this diagram to v2.0.0'))
      await applied.getByText('v2.0.0', { exact: false }).waitFor()

      await act(button('Remove Acme team rules from the review'))
      await applied.getByText('No policy yet.', { exact: false }).waitFor()
      if (!phone) assert(await applied.getByRole('heading').evaluate((element) => element === document.activeElement), `${at}: removing the policy lost the focus`)
      await openReview()
      await page.waitForFunction(() => !document.body.textContent.includes('turned off by a policy'))
    } finally {
      await context.close()
    }
  }
}
