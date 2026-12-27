import assert from 'node:assert/strict'
import { createReadStream } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, resolve } from 'node:path'
import { chromium } from 'playwright'

const OUTLINE = 'Client app\n  Orders API\n    Real-time stream\n    Billing API'
const DIST = resolve(process.env.SMOKE_DIST ?? 'dist')
const MIME = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.json', 'application/json'],
  ['.woff2', 'font/woff2'],
])

/** Builds an allowlist of files under dist/ so request paths never reach the filesystem directly. */
async function collectFiles(root, prefix = '') {
  const files = new Map()
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const rel = `${prefix}/${entry.name}`
    const full = join(root, entry.name)
    if (entry.isDirectory()) {
      for (const [k, v] of await collectFiles(full, rel)) files.set(k, v)
    } else if (entry.isFile()) {
      files.set(rel, full)
    }
  }
  return files
}

async function serveDist() {
  const files = await collectFiles(DIST)
  const fallback = files.get('/index.html')
  const server = createServer((req, res) => {
    const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname
    const filePath = files.get(pathname === '/' ? '/index.html' : pathname) ?? fallback
    if (!filePath) {
      res.writeHead(404).end()
      return
    }
    res.setHeader('Content-Type', MIME.get(extname(filePath)) ?? 'application/octet-stream')
    createReadStream(filePath).pipe(res)
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  const address = server.address()
  return { server, url: `http://127.0.0.1:${address.port}` }
}

/** Exercises the Design only and All questions views on desktop and phone with keyboard access and explicit counts. */
export async function checkReviewViews(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(5000)
  const button = (name) => page.getByRole('button', { name, exact: true })

  await page.addInitScript(() => localStorage.setItem('sruja:tips', 'put away'))
  await page.goto(url)
  await button('More').click()
  await page.getByText('Describe a system', { exact: true }).click()
  await page.locator('textarea[name="outline"]').fill(OUTLINE)
  await button('Show types and connections').press('Enter')
  await button('Draw it').press('Enter')

  await button('Questions').press('Enter')
  const reviewTab = page.getByRole('tab', { name: /Review/ })
  if ((await reviewTab.getAttribute('aria-selected')) !== 'true') {
    await reviewTab.click()
  }

  // All questions shows the single-instance question with omitted default provenance.
  const status = page.locator('#inspector-panel [role="status"]').first()
  const fullSummary = (await status.innerText()).replace(/\s+/g, ' ').trim()
  assert.match(fullSummary, /1 high/)
  assert.match(fullSummary, /3 consider/)
  assert.match(fullSummary, /Show 1 unverified check/)
  assert.doesNotMatch(fullSummary, /block CI/, 'a sketch with only unconfirmed values is not told that it blocks CI')

  const singleInstanceCard = page.locator('.finding').filter({ hasText: 'What happens when this instance dies?' })
  await singleInstanceCard.getByRole('button', { name: /Why this question/ }).press('Enter')
  const omittedDetails = await singleInstanceCard.locator('.finding__inputs').innerText()
  assert.match(omittedDetails, /Orders API · Instances: not supplied — assumed default 1/)
  assert.match(omittedDetails, /Billing API · Instances: not supplied — assumed default 1/)

  // Switch to Design only via arrow-key navigation and confirm counts and disclosure.
  const viewGroup = page.getByRole('radiogroup', { name: 'Review view' })
  const conceptualRadio = viewGroup.getByRole('radio', { name: 'Design only' })
  const fullRadio = viewGroup.getByRole('radio', { name: 'All questions' })
  await fullRadio.focus()
  await fullRadio.press('ArrowRight')
  assert.equal(await conceptualRadio.getAttribute('aria-checked'), 'true')
  assert.equal(await conceptualRadio.evaluate((el) => document.activeElement === el), true)
  const conceptualSummary = (await status.innerText()).replace(/\s+/g, ' ').trim()
  assert.match(conceptualSummary, /3 consider/)
  assert.match(conceptualSummary, /1 about running it, grouped below/)
  assert.match(conceptualSummary, /Show 1 unverified check/)
  assert.equal(await singleInstanceCard.count(), 0)

  // Keyboard-activating a deployment badge while Design only is collapsed must keep focus and draft past 5s expiry,
  // and Hide must still collapse the section immediately.
  const ordersBadge = page.locator('.react-flow__node').filter({ hasText: 'Orders API' }).locator('button.block__badge')
  await ordersBadge.focus()
  await ordersBadge.press('Enter')
  await singleInstanceCard.waitFor()
  await singleInstanceCard.getByRole('button', { name: /Answer/ }).click()
  const answerInput = singleInstanceCard.locator('textarea')
  await answerInput.fill('Scaling plan in Q1.')
  await answerInput.focus()
  await page.waitForTimeout(5300)
  assert.equal(await singleInstanceCard.count(), 1, 'deployment card must stay mounted after 5s focus highlight expires')
  assert.equal(await answerInput.inputValue(), 'Scaling plan in Q1.', 'answer draft must stay intact past 5s')
  assert.equal(await answerInput.evaluate((el) => document.activeElement === el), true, 'focus must stay in answer textarea past 5s')
  await page.getByRole('button', { name: 'Hide 1 question about running it', exact: true }).click()
  assert.equal(await singleInstanceCard.count(), 0, 'Hide must collapse deployment assumptions immediately')

  const toggle = page.getByRole('button', { name: 'Show 1 question about running it', exact: true })
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
  await toggle.focus()
  await toggle.press('Enter')
  assert.equal(await page.getByRole('button', { name: 'Hide 1 question about running it', exact: true }).getAttribute('aria-expanded'), 'true')
  assert.equal(await singleInstanceCard.count(), 1)
  assert.match(await page.locator('.review__deployment').innerText(), /A setting nobody gave is taken at its usual value until confirmed/)

  // Change Orders API to 2 instances and Billing API to confirmed 1 instance.
  const orders = page.locator('.react-flow__node').filter({ hasText: 'Orders API' })
  await orders.locator('.block__name').click()
  const propertiesTab = page.getByRole('tab', { name: 'Properties', exact: true })
  if ((await propertiesTab.getAttribute('aria-selected')) !== 'true') await propertiesTab.click()
  const instances = page.getByRole('textbox', { name: 'Instances', exact: true })
  await instances.fill('2')
  await instances.press('Enter')

  const billing = page.locator('.react-flow__node').filter({ hasText: 'Billing API' })
  await billing.locator('.block__name').click()
  await button('Confirm Instances').click()

  await reviewTab.click()
  assert.equal(await conceptualRadio.getAttribute('aria-checked'), 'true')
  const updatedSummary = (await status.innerText()).replace(/\s+/g, ' ').trim()
  assert.match(updatedSummary, /1 about running it, grouped below/)
  assert.match(updatedSummary, /Show 1 unverified check/)
  assert.equal(await singleInstanceCard.count(), 1)

  const whyButton = singleInstanceCard.getByRole('button', { name: /Why this question/ })
  if ((await whyButton.getAttribute('aria-expanded')) !== 'true') await whyButton.press('Enter')
  const confirmedDetails = await singleInstanceCard.locator('.finding__inputs').innerText()
  assert.match(confirmedDetails, /Instances: 1 \(confirmed\)/)
  assert.doesNotMatch(confirmedDetails, /not supplied/)

  // Desktop screenshot (dark default or active theme) for visual check.
  await page.screenshot({ path: '/tmp/review-views-desktop.png' })

  // Check contrast of .finding__input.is-default on a default-based finding or restore omitted instance via Undo.
  // Returning to All questions restores the full summary without losing changes.
  await fullRadio.focus()
  await fullRadio.press('Enter')
  assert.equal(await fullRadio.getAttribute('aria-checked'), 'true')
  const restoredSummary = (await status.innerText()).replace(/\s+/g, ' ').trim()
  assert.match(restoredSummary, /1 high/)
  assert.match(restoredSummary, /3 consider/)
  assert.match(restoredSummary, /Show 1 unverified check/)

  // Phone viewport check: reopen Review drawer after the responsive layout collapses it, then confirm Design only view fits.
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(100)
  if (!(await viewGroup.isVisible().catch(() => false))) {
    await page.getByRole('button', { name: /Review/ }).first().click()
  }
  await viewGroup.waitFor()
  await conceptualRadio.click()
  const overflow = await page.evaluate(() => {
    const panel = document.getElementById('inspector-panel')
    if (!panel) return 0
    return Math.max(0, panel.scrollWidth - panel.clientWidth)
  })
  assert.equal(overflow, 0, 'inspector panel should not horizontally overflow on phone')
  await page.screenshot({ path: '/tmp/review-views-phone.png' })

  await page.close()
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { server, url } = await serveDist()
  const browser = await chromium.launch()
  try {
    await checkReviewViews(browser, url)
    console.log('smoke-review-views: passed')
  } finally {
    await browser.close()
    server.close()
  }
}
