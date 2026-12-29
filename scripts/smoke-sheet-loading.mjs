import assert from 'node:assert/strict'
import { resumeIfLanded } from './smoke-landing.mjs'
import { checkDescribeSentence } from './smoke-describe-sentence.mjs'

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
  await resumeIfLanded(page)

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
  // A disconnect after idle must still allow a local export. Policy stays on demand.
  const offline = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  try {
    const loaded = offline.waitForResponse(/\/ExportDialog-[^/]*\.js$/)
    const requests = []
    offline.on('request', request => requests.push(request.url()))
    await offline.goto(url + '?example=orders')
    await resumeIfLanded(offline)
    await (await loaded).finished()
    await offline.waitForLoadState('networkidle')
    assert(!requests.some(path => CODE.test(path)), 'Policy loaded before it was opened')
    await offline.context().setOffline(true)
    await offline.getByRole('button', { name: /^More/ }).first().click()
    await offline.getByRole('button', { name: /^Export/ }).first().click()
    const download = offline.waitForEvent('download')
    await offline.getByRole('button', { name: 'Download .svg' }).click()
    assert.equal(await (await download).failure(), null)
  } finally {
    await offline.close()
  }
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

    for (const moment of ['while it loads', 'as it arrives']) {
      for (const way of ['Escape', 'Close']) {
        const pressed = await pageWithSlowSheet(browser, url, size)
        const { page, dialog, phone } = pressed
        const press = (control) => (phone ? control.tap() : control.click())
        try {
          await pressed.openSheet()
          const loading = dialog.getByText('Loading…')
          await loading.waitFor()
          if (moment === 'while it loads') await press(loading)
          else await dialog.evaluate(pressWhenReplaced)
          pressed.arrive()
          await dialog.getByLabel('Import a policy file').waitFor()
          await page.waitForFunction(() => document.querySelector('[role="dialog"]')?.contains(document.activeElement))
          if (way === 'Escape') await page.keyboard.press('Escape')
          else await press(dialog.getByRole('button', { name: 'Close', exact: true }))
          await dialog.waitFor({ state: 'hidden' })
          assert(await pressed.focusIsBack(), `${at}: after a press ${moment}, ${way} did not give the focus back to More`)
        } finally {
          await pressed.close()
        }
      }
    }
  }
}

/** Presses beside the loaded sheet as soon as it replaces `loading`, before its effects have run: too short a moment for a real press to hit each time. */
function pressWhenReplaced(loading) {
  new MutationObserver((_, watcher) => {
    if (loading.isConnected) return
    watcher.disconnect()
    const around = document.querySelector('.dialog')
    around.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    around.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
  }).observe(document.body, { childList: true, subtree: true })
}

const ROWS = ['Export', 'Describe a system', 'Tidy diagram', 'Compare designs', 'Architecture timeline', 'Compare with what is deployed', 'System dossier', 'Import from Backstage', SHEET, 'Custom blocks']

/** Closing a sheet that was opened from More by mouse or touch gives the focus back to More, and a press beside the sheet leaves it open with the focus in it. */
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
    const staysOpen = async (dialog, name) => {
      assert(await dialog.isVisible(), `${name} at ${width}px: a press beside the sheet closed it`)
      assert(await dialog.evaluate((element) => element.contains(document.activeElement)), `${name} at ${width}px: a press beside the sheet took the focus out of it`)
    }
    const openSheet = async (name) => {
      await press(more)
      const row = page.getByRole('button', { name: new RegExp(`^${name}`) })
      if (!(await row.isVisible())) await press(page.getByRole('button', { name: 'Advanced tools' }))
      await press(row)
      const dialog = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Close', exact: true }) })
      await dialog.waitFor()
      await page.getByText('Loading…').waitFor({ state: 'hidden' })
      return dialog
    }
    try {
      await page.goto(`${url}?example=orders`)
      await resumeIfLanded(page)
      if (phone) {
        await press(more)
        await press(page.getByRole('button', { name: 'Edit diagram' }))
      }
      for (const name of ROWS) {
        for (const way of ['Escape', 'Close']) {
          const dialog = await openSheet(name)
          await pressBeside()
          await staysOpen(dialog, name)
          if (!phone) await page.mouse.click(...beside, { button: 'right' })
          await staysOpen(dialog, name)
          if (way === 'Escape') await page.keyboard.press('Escape')
          else await press(dialog.getByRole('button', { name: 'Close', exact: true }))
          await dialog.waitFor({ state: 'hidden' })
          assert(await moreHasFocus(), `${name} at ${width}px: ${way} did not give the focus back to More`)
        }
      }

      const dialog = await openSheet('Describe a system')
      const box = dialog.locator('textarea[name="outline"]')
      await box.fill('Client app\n  Orders API')
      if (!phone) {
        const { x, y } = await box.boundingBox()
        const inside = [x + 20, y + 20]
        for (const [from, to] of [[inside, beside], [beside, inside]]) {
          await page.mouse.move(...from)
          await page.mouse.down()
          await page.mouse.move(...to, { steps: 5 })
          await page.mouse.up()
          await staysOpen(dialog, 'Describe a system')
        }
      }
      await pressBeside()
      assert.equal(await box.inputValue(), 'Client app\n  Orders API', `at ${width}px: a press beside the sheet changed the typed text`)
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
    } finally {
      await context.close()
    }
  }
  await checkDescribeSentence(browser, url)
}
