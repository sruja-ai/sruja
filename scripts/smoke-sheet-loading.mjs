import assert from 'node:assert/strict'

const SHEET = 'Check against a policy'
const CODE = /\/PolicySheet-[^/]*\.js$/

/** Opens the example in a page where the code of the sheet arrives only when `arrive` is called. */
async function pageWithSlowSheet(browser, url, [width, height]) {
  const phone = width === 390
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: phone })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  let arrive
  const arrived = new Promise((done) => { arrive = done })
  await page.route(CODE, async (route) => {
    await arrived
    await route.continue()
  })
  await page.goto(`${url}?example=orders`)
  await page.locator('.react-flow__node').first().waitFor()

  const act = (control) => (phone ? control.tap() : control.press('Enter'))
  const more = page.getByRole('button', { name: /^More/ }).first()
  const dialog = page.getByRole('dialog', { name: SHEET })
  return {
    page,
    dialog,
    phone,
    arrive,
    close: async () => {
      arrive()
      await context.close()
    },
    openSheet: async () => {
      await act(more)
      const row = page.getByRole('button', { name: SHEET })
      if (!(await row.isVisible())) await act(page.getByRole('button', { name: /^Advanced/ }))
      await act(row)
      await dialog.waitFor()
    },
    dismiss: async () => {
      if (phone) await dialog.getByRole('button', { name: 'Close' }).tap()
      else await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
    },
    dialogHasFocus: () => dialog.evaluate((element) => element.contains(document.activeElement)),
    focusIsBack: () => more.evaluate((element) => element === document.activeElement),
  }
}

/** A sheet opened before its code is here can be dismissed, stays closed when the code arrives, and opens in place when it was kept. */
export async function checkSheetLoading(browser, url) {
  for (const size of [[1440, 900], [390, 844]]) {
    const at = `sheet loading at ${size[0]}px`

    const dismissed = await pageWithSlowSheet(browser, url, size)
    try {
      const { page, dialog } = dismissed
      await dismissed.openSheet()
      await dialog.getByRole('status').getByText('Loading…').waitFor()
      assert(await dismissed.dialogHasFocus(), `${at}: the wait did not take the focus`)
      await dismissed.dismiss()
      assert(await dismissed.focusIsBack(), `${at}: dismissing the wait did not give the focus back to More`)

      const response = page.waitForResponse(CODE)
      dismissed.arrive()
      await (await response).finished()
      await page.waitForTimeout(500)
      assert.equal(await dialog.count(), 0, `${at}: the dismissed sheet opened when its code arrived`)
      assert(await dismissed.focusIsBack(), `${at}: the late code moved the focus`)
    } finally {
      await dismissed.close()
    }

    const kept = await pageWithSlowSheet(browser, url, size)
    try {
      const { dialog } = kept
      await kept.openSheet()
      await dialog.getByText('Loading…').waitFor()
      kept.arrive()
      await dialog.getByLabel('Import a policy file').waitFor()
      assert.equal(await dialog.count(), 1, `${at}: the wait is still on screen beside the sheet`)
      assert(await kept.dialogHasFocus(), `${at}: the sheet did not take the focus when its code arrived`)
      await kept.dismiss()
      assert(await kept.focusIsBack(), `${at}: closing the loaded sheet did not give the focus back to More`)
    } finally {
      await kept.close()
    }
  }
}

const ROWS = ['Export', 'Describe a system', 'Tidy diagram', 'Compare designs', 'Architecture timeline', 'Compare with what is deployed', 'System dossier', 'Import from Backstage', SHEET, 'Custom blocks']

/** Closing a sheet that was opened from More by mouse or touch gives the focus back to More, however it is closed. A sheet with typed text stays through a press beside it. */
export async function checkSheetFocus(browser, url) {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const phone = width === 390
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: phone })
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    const press = (control) => (phone ? control.tap() : control.click())
    const more = page.getByRole('button', { name: 'More', exact: true })
    const moreHasFocus = () => more.evaluate((element) => element === document.activeElement)
    const beside = [5, height - 5]
    const pressBeside = () => (phone ? page.touchscreen.tap(...beside) : page.mouse.click(...beside))
    const openSheet = async (name) => {
      await press(more)
      await press(page.getByRole('button', { name: new RegExp(`^${name}`) }))
      const dialog = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Close', exact: true }) })
      await dialog.waitFor()
      await page.getByText('Loading…').waitFor({ state: 'hidden' })
      return dialog
    }
    try {
      await page.goto(`${url}?example=orders`)
      await page.locator('.react-flow__node').first().waitFor()
      if (phone) {
        await press(more)
        await press(page.getByRole('button', { name: 'Edit diagram' }))
      }
      for (const name of ROWS) {
        for (const way of ['Escape', 'Close', 'a press beside it']) {
          const dialog = await openSheet(name)
          if (way === 'Escape') await page.keyboard.press('Escape')
          else if (way === 'Close') await press(dialog.getByRole('button', { name: 'Close', exact: true }))
          else await pressBeside()
          await dialog.waitFor({ state: 'hidden' })
          assert(await moreHasFocus(), `${name} at ${width}px: ${way} did not give the focus back to More`)
        }
      }

      const at = `Describe a system at ${width}px`
      const dialog = await openSheet('Describe a system')
      const box = dialog.locator('textarea[name="outline"]')
      if (!phone) {
        const { x, y } = await box.boundingBox()
        for (const [from, to] of [[[x + 20, y + 20], beside], [beside, [x + 20, y + 20]]]) {
          await page.mouse.move(...from)
          await page.mouse.down()
          await page.mouse.move(...to, { steps: 5 })
          await page.mouse.up()
          assert(await dialog.isVisible(), `${at}: a drag over the edge of the sheet closed it`)
        }
      }
      await box.fill('Client app\n  Orders API')
      await pressBeside()
      assert(await dialog.evaluate((element) => element.contains(document.activeElement)), `${at}: a press beside the sheet took the focus out of it`)
      // The text typed for one source is kept while another is on show, and its box is used for both.
      await press(dialog.getByRole('tab', { name: 'Paste Mermaid' }))
      await dialog.locator('textarea[name="mermaid"]').fill('')
      await pressBeside()
      await press(dialog.getByRole('tab', { name: 'Outline' }))
      assert.equal(await box.inputValue(), 'Client app\n  Orders API', `${at}: the typed text was lost`)
      await pressBeside()
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
      assert(await moreHasFocus(), `${at}: Escape did not give the focus back to More`)
    } finally {
      await context.close()
    }
  }
}
