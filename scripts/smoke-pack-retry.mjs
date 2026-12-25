/*
 * A check of the retry offered when the file of the bundled packs does not arrive (#661), in a build. A saved diagram
 * that uses a pack is reloaded with the file refused. The message offers to try again, by keyboard or touch; once the
 * file is there the pack's blocks are back without a reload, and what is saved never changes.
 *
 * Run from smoke-webkit.mjs, or with the address of a preview: `node scripts/smoke-pack-retry.mjs <url>`.
 */
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'

const PACKS_FILE = '**/assets/packs-*.js'

/** What is saved of the diagrams themselves, without the time each was written: a reload saves again. */
const saved = async (page) =>
  JSON.parse(await page.evaluate(() => localStorage.getItem('sruja')), (key, value) => (key === 'savedAt' ? undefined : value)).diagrams

const viewportOf = (phone, engine) =>
  phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, ...(engine === 'firefox' ? {} : { isMobile: true }) } : { viewport: { width: 1440, height: 900 } }

/** The AWS sample as the app saves it, and what the canvas calls one of its blocks with the pack there. */
async function sampleWithPack(browser, url) {
  const context = await browser.newContext()
  try {
    const page = await context.newPage()
    await page.goto(`${url}?example=aws-orders`)
    const block = page.locator('.react-flow__node[data-id="elb1"]')
    await block.waitFor()
    // The canvas measures the blocks after it draws them, and the sizes are saved with the next write.
    await page.waitForTimeout(1500)
    return { stored: await page.evaluate(() => localStorage.getItem('sruja')), label: await block.getAttribute('aria-label') }
  } finally {
    await context.close()
  }
}

/** One walk at one size: refused, tried while still refused, then tried once the file is there. */
async function walk(browser, url, { stored, label }, phone) {
  // A context of its own, so that no file kept from an earlier load stands in for the refused one.
  const context = await browser.newContext(viewportOf(phone, browser.browserType().name()))
  const size = phone ? '390 by 844 with touch' : '1440 by 900 with keys'
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(10_000)
    const wrong = []
    page.on('pageerror', (error) => wrong.push(error.message))
    await page.addInitScript((text) => localStorage.getItem('sruja') ?? localStorage.setItem('sruja', text), stored)
    let isRefused = true
    await page.route(PACKS_FILE, (route) => (isRefused ? route.abort('failed') : route.continue()))
    await page.goto(url)
    const block = page.locator('.react-flow__node[data-id="elb1"]')
    const offer = page.locator('.toast').filter({ hasText: 'could not be loaded' })
    const again = offer.getByRole('button', { name: 'Try again' }).first()
    await again.waitFor()
    assert.notEqual(await block.getAttribute('aria-label'), label, `${size}: the pack was there though its file was refused`)
    const kept = await saved(page)
    const press = async () => {
      if (phone) return again.tap()
      await again.focus()
      await page.keyboard.press('Enter')
    }

    await press()
    await page.getByText('The packs still could not be loaded').waitFor()
    assert.deepEqual(await saved(page), kept, `${size}: a failed try changed what is saved`)

    isRefused = false
    await press()
    await page.getByText('The packs are loaded.').waitFor()
    await page.waitForFunction((wanted) => document.querySelector('.react-flow__node[data-id="elb1"]')?.getAttribute('aria-label') === wanted, label)
    assert.equal(await page.getByRole('button', { name: 'Try again' }).count(), 0, `${size}: the retry is still offered`)
    await page.screenshot({ path: process.env.SHOTS ? `${process.env.SHOTS}/661-${phone ? 390 : 1440}.png` : undefined })
    await page.waitForTimeout(700)
    assert.deepEqual(await saved(page), kept, `${size}: loading the packs changed what is saved`)
    assert.deepEqual(wrong, [], `${size}: the page went wrong`)
  } finally {
    await context.close()
  }
}

export async function checkPackRetry(browser, url) {
  const sample = await sampleWithPack(browser, url)
  for (const phone of [false, true]) await walk(browser, url, sample, phone)
  process.stdout.write(`Packs file refused: tried again by keyboard at 1440 and by touch at 390, the pack came back without a reload and the saved diagram did not change, in ${browser.browserType().name()}.\n`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const playwright = await import('playwright')
  const browser = await playwright[process.env.SMOKE_BROWSER ?? 'chromium'].launch()
  try {
    await checkPackRetry(browser, process.argv[2])
  } finally {
    await browser.close()
  }
}
