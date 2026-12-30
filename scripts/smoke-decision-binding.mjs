import assert from 'node:assert/strict'
import { resumeIfLanded } from './smoke-landing.mjs'

/*
 * The walk of #1124: a decision recorded on a database is bound to it and to the one service it
 * permits, from the Decisions section, after a preview of what it means for the drawing. The review
 * then asks about the connection that contradicts it, and one undo takes the binding back with the
 * question. At a laptop width with a mouse, and on a phone with a finger.
 */

const DRAWING = {
  version: 1,
  nodes: [
    { id: 'svc-payments', type: 'service', name: 'Payments', props: {} },
    { id: 'svc-reporting', type: 'service', name: 'Reporting', props: {} },
    { id: 'db-payments', type: 'database', name: 'Payments DB', props: {} },
  ],
  edges: [
    { id: 'svc-payments->db-payments', from: 'svc-payments', to: 'db-payments', props: { interaction: 'reads' } },
    { id: 'svc-reporting->db-payments', from: 'svc-reporting', to: 'db-payments', props: { interaction: 'writes' } },
  ],
  layout: {
    'svc-payments': { x: 0, y: 0, w: 200, h: 64 },
    'svc-reporting': { x: 0, y: 160, w: 200, h: 64 },
    'db-payments': { x: 320, y: 80, w: 200, h: 64 },
  },
  dismissed: [],
  packs: [{ id: 'core', version: '1.0.0' }],
  decisions: [{ id: 'd1', target: 'db-payments', statement: 'Only Payments may directly access the Payments DB.', status: 'accepted' }],
}

export async function checkDecisionBinding(browser, url) {
  for (const width of [1440, 390]) {
    const phone = width === 390
    const page = await browser.newPage({ viewport: { width, height: 844 }, hasTouch: phone })
    page.setDefaultTimeout(8000)
    const wrong = []
    page.on('pageerror', (error) => wrong.push(error.message))
    const button = (name) => page.getByRole('button', { name, exact: true })
    const tab = (name) => page.getByRole('tab', { name, exact: name !== 'Review' })
    const act = (control) => (phone ? control.tap() : control.click())
    try {
      await page.goto(url)
      await page.locator('.canvas-empty').waitFor()
      // The way into the library is the home button on a laptop and the diagram's own menu on a phone; the file input is behind both.
      await act(page.locator('.topbar__home, .topbar__diagram[aria-haspopup="dialog"]').first())
      await page.locator('#diagram-file').setInputFiles({ name: 'payments.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(DRAWING)) })
      await page.getByRole('dialog').waitFor({ state: 'detached' })
      // An imported drawing opens as the system overview on a phone (#932); the walk resumes it from there, and switches
      // it from looking to drawing the way the More sheet offers, since a page that is only looked at changes nothing.
      await resumeIfLanded(page, '.react-flow__node[data-id="db-payments"]')
      if (phone) {
        await act(page.getByRole('button', { name: 'More', exact: true }))
        await act(page.getByRole('dialog', { name: 'More', exact: true }).getByText('Edit diagram', { exact: true }))
        await page.getByRole('dialog', { name: 'More', exact: true }).waitFor({ state: 'detached' })
      }
      const database = page.locator('.react-flow__node').filter({ hasText: 'Payments DB' })

      // The decision is bound where it is recorded, after a preview of what it means for the drawing as it stands.
      // The top and bottom touch handles overlap the centre of a short block at fit zoom.
      if (phone) await database.tap({ position: { x: 36, y: 22 } })
      else await database.click()
      await act(tab('Properties'))
      await act(button('Check this decision against the drawing'))
      await page.getByRole('combobox', { name: 'Database' }).selectOption({ label: 'Payments DB' })
      await page.getByRole('combobox', { name: 'The one service permitted' }).selectOption({ label: 'Payments' })
      await page.getByText('Only Payments may reach straight into Payments DB.').waitFor()
      await page.getByText('Payments → Payments DB (reads) is allowed.').waitFor()
      await page.getByText('Reporting → Payments DB (writes) conflicts with this decision.').waitFor()
      assert.equal(await button('Confirm').isDisabled(), false, `${width}px: Confirm is disabled with both chosen`)
      assert.equal(await page.getByText('Checked against the drawing').count(), 0, `${width}px: something was written before Confirm`)
      await act(button('Confirm'))
      await page.getByText('2 connections checked, 1 conflict').waitFor()

      // The review asks about the connection that contradicts the decision, says why when asked, and says how much was checked.
      await act(tab('Review'))
      await page.getByText('Reporting → Payments DB').first().waitFor()
      await page.getByText('Who may reach straight into this database?').first().waitFor()
      await act(page.getByRole('button', { name: /Why this question/ }).first())
      await page.getByText('Decision d1 permits only Payments to reach straight into Payments DB; this connection is from Reporting.').waitFor()
      await page.getByText('1 decision checked against the drawing · 2 connections checked · code is not checked').waitFor()

      // One undo takes the binding back, and the question with it. Undo is the keyboard's, on a phone's emulated page as on a laptop's.
      await page.keyboard.press('ControlOrMeta+z')
      await page.getByText('Who may reach straight into this database?').waitFor({ state: 'detached' })
      assert.equal(await page.getByRole('region', { name: 'Decision checks' }).count(), 0, `${width}px: the coverage stayed after the undo`)
      await act(tab('Properties'))
      await button('Check this decision against the drawing').waitFor()
      assert.deepEqual(wrong, [], `${width}px: the page went wrong`)
    } finally {
      await page.close()
    }
    console.log(`Decision binding at ${width}px: bound from Decisions after a preview, asked about in the review, and taken back by one undo.`)
  }
}
