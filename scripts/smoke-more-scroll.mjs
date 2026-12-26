import assert from 'node:assert/strict'
import { resumeIfLanded } from './smoke-landing.mjs'

const SIZES = [[1440, 900], [390, 844], [844, 390]]

/** The More sheet fades the edge that has more rows past it, and its Close stays in view while the rows scroll. */
export async function checkMoreScroll(browser, url) {
  for (const [width, height] of SIZES) {
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' })
    page.setDefaultTimeout(5000)
    const where = `${width}×${height}`
    const sheet = page.getByRole('dialog', { name: 'More', exact: true })
    const cueIs = (above, below) =>
      page.waitForFunction(([wantAbove, wantBelow]) => {
        const cue = document.querySelector('.popover__scroll')
        const shown = (edge) => getComputedStyle(cue, edge).opacity === '1'
        return cue && shown('::before') === wantAbove && shown('::after') === wantBelow
      }, [above, below])
    const scrollTo = (share) =>
      page.locator('.popover__body').evaluate((body, part) => {
        body.scrollTop = (body.scrollHeight - body.clientHeight) * part
      }, share)
    const closeInView = () =>
      sheet.getByRole('button', { name: 'Close', exact: true }).evaluate((close) => {
        const box = close.getBoundingClientRect()
        return close.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
      })

    try {
      await page.goto(url + '?example=orders')
      await resumeIfLanded(page)
      if (width === 1440) {
        const palette = page.locator('.palette--compact')
        await palette.waitFor()
        const fade = (visible) => page.waitForFunction((wanted) =>
          getComputedStyle(document.querySelector('.palette--compact'), '::after').opacity === (wanted ? '1' : '0'), visible)
        await fade(true)
        await palette.evaluate((rail) => { rail.scrollTop = rail.scrollHeight })
        await fade(false)
        await palette.evaluate((rail) => { rail.scrollTop = 0 })
        await fade(true)
        await page.getByRole('button', { name: 'More', exact: true }).press('Enter')
        await sheet.getByRole('button', { name: 'Advanced tools' }).waitFor()
        assert(await sheet.locator('.popover__body').evaluate((body) => body.scrollHeight <= body.clientHeight), 'More needs scrolling before either fold opens')
        await page.keyboard.press('Escape')
      }
      await page.getByRole('button', { name: 'Overview' }).first().click()
      await page.getByRole('button', { name: 'More', exact: true }).click()
      await sheet.waitFor()

      // The Overview is still loading when the sheet opens on a first visit. Its arrival leaves the focus in the sheet.
      const rows = page.locator('.popover__body button')
      await rows.first().focus()
      await page.locator('.ovpage').waitFor()
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
      assert(await rows.first().evaluate((row) => row === document.activeElement), `${where}: the Overview took the focus from the More sheet`)

      // Both folds open independently. Their combined rows exercise the fades even on desktop.
      const advanced = sheet.getByRole('button', { name: 'Advanced tools' })
      assert.equal(await advanced.getAttribute('aria-expanded'), 'false')
      await advanced.press('Enter')
      await sheet.getByRole('button', { name: 'View', exact: true }).press('Space')
      await sheet.getByRole('button', { name: /^Custom blocks/ }).waitFor()
      await sheet.getByRole('radio', { name: 'Dark', exact: true }).waitFor()
      await scrollTo(0)
      await cueIs(false, true)
      await scrollTo(0.5)
      await cueIs(true, true)
      assert(await closeInView(), `${where}: Close left the More sheet with the rows`)
      await scrollTo(1)
      await cueIs(true, false)
      assert(await closeInView(), `${where}: Close left the More sheet with the rows`)

      // Rows walked by keyboard scroll clear of the fades, in both directions.
      const count = await rows.count()
      await scrollTo(0)
      await rows.first().focus()
      const focusClear = () =>
        page.evaluate(() => {
          const body = document.querySelector('.popover__body')
          const frame = body.getBoundingClientRect()
          const row = document.activeElement.getBoundingClientRect()
          const above = body.scrollTop > 1 ? 32 : 0
          const below = body.scrollTop + body.clientHeight < body.scrollHeight - 1 ? 32 : 0
          return body.contains(document.activeElement) && row.top >= frame.top + above - 1 && row.bottom <= frame.bottom - below + 1
        })
      const tab = browser.browserType().name() === 'webkit' ? 'Alt+Tab' : 'Tab'
      for (const key of [tab, `Shift+${tab}`]) {
        for (let step = 1; step < count; step += 1) {
          await page.keyboard.press(key)
          assert(await focusClear(), `${where}: ${key} ${step} left a row under the edge of the More sheet`)
        }
      }

      // The row under the lower fade still takes the pointer.
      await scrollTo(0)
      await cueIs(false, true)
      const passesThrough = await page.locator('.popover__scroll').evaluate((cue) => {
        const box = cue.getBoundingClientRect()
        const hit = document.elementFromPoint(box.x + box.width / 2, box.bottom - 8)
        return hit !== cue && cue.contains(hit)
      })
      assert(passesThrough, `${where}: the fade of the More sheet takes the pointer`)

      // Every row fits a tall window, so nothing fades there.
      if (width === 1440) {
        await page.setViewportSize({ width, height: 1400 })
        await cueIs(false, false)
      }
    } finally {
      await page.close()
    }
  }
}
