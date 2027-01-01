// Run against a local build. These are scripted UI timings, never participant results.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'

const server = await preview({ configFile: false, base: '/editor/', preview: { host: '127.0.0.1', port: 0 } })
let browser
try {
  browser = await chromium.launch()
  for (const [width, height] of [[1440, 900], [390, 844], [320, 640]]) {
    const phone = width < 600
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: phone, reducedMotion: 'reduce' })
    page.setDefaultTimeout(10_000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    const button = name => page.getByRole('button', { name, exact: true })
    const activate = locator => phone ? locator.tap() : locator.click()
    const models = () => page.evaluate(() => JSON.parse(localStorage.getItem('sruja')).diagrams.map(d => d.model))
    const visible = locator => locator.evaluate(el => new Promise(resolve => {
      const observer = new IntersectionObserver(([entry]) => {
        observer.disconnect()
        resolve(entry.intersectionRatio >= 0.99)
      })
      observer.observe(el)
    }))
    const start = performance.now()
    const elapsed = () => Math.round(performance.now() - start)
    await page.goto(server.resolvedUrls.local[0] + '?example=sruja')
    if (!phone) await activate(page.locator('#topbar-overview'))
    const priority = page.locator('.architecture-priority')
    await priority.getByText('What happens when this instance dies?').waitFor()
    assert.match(await priority.innerText(), /Share service · Unconfirmed/)
    const promptMs = elapsed()
    const before = await models()
    await activate(button('Review now'))
    await page.locator('.react-flow__node.selected').filter({ hasText: 'Share service' }).waitFor()
    const rows = page.getByRole('region', { name: 'Start here' }).locator('.finding')
    const reopened = phone && !(await rows.first().isVisible())
    if (reopened) await activate(page.locator('#review-trigger'))
    await rows.nth(2).waitFor()
    const rules = await rows.evaluateAll(items => items.map(item => item.dataset.question.split(':')[1]))
    const card = rows.first()
    assert.equal(rules[0], 'core-single-instance-service')
    assert.match(await card.innerText(), /Share service/)
    await activate(card.locator('.finding__why-toggle'))
    const why = card.locator('.finding__why')
    await why.waitFor()
    assert.match(await why.innerText(), /Every caller sees errors/)
    const input = card.locator('.finding__input')
    assert.match(await input.innerText(), /Instances: 1 \(default .*not set on this block\)/)
    const suggestion = card.locator('.finding__suggestion')
    assert.match(await suggestion.innerText(), /at least two instances/)
    const belowFold = !(await visible(input))
    await card.locator('.finding__details').scrollIntoViewIfNeeded()
    for (const line of [why, input, suggestion]) {
      await line.scrollIntoViewIfNeeded()
      assert.ok(await visible(line), 'Review details must be reachable')
    }
    const detailsMs = elapsed()
    await activate(card.getByRole('button', { name: 'Open the properties of Share service' }))
    const field = page.locator('.field').filter({ has: page.getByText('Instances', { exact: true }) })
    await field.waitFor()
    assert.equal(await field.locator('.field__tag').textContent(), 'default')
    assert.equal(await field.locator('input').inputValue(), '1')
    await activate(button('Back to review'))
    await card.waitFor()
    assert.match(await card.innerText(), /What happens when this instance dies/)
    const returnMs = elapsed()
    assert.deepEqual(await models(), before)
    assert.deepEqual(errors, [])
    console.log(JSON.stringify({ width, promptMs, detailsMs, returnMs, reopened, belowFold, rules }))
    await page.close()
  }
} finally {
  await browser?.close()
  await server.close()
}
