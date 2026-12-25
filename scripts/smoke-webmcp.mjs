import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright'

// Local verification against the native experimental interface, never a mock.
const browser = await chromium.launch({ args: ['--enable-experimental-web-platform-features'] })
try {
  const file = 'examples/order-saga.json'
  const source = readFileSync(file, 'utf8')
  const [cli] = JSON.parse(execFileSync(process.execPath, ['cli/src/main.ts', 'questions', '--json', file]))
  const page = await browser.newPage()
  page.setDefaultTimeout(7000)
  await page.goto('http://localhost:5199/')
  await page.locator('.canvas-empty, .react-flow__node').first().waitFor()
  await page.locator('.topbar__home, .topbar__diagram[aria-haspopup="dialog"]').first().click()
  await page.locator('#diagram-file').setInputFiles(file)
  await page.locator('.react-flow__node').filter({ hasText: 'Customer' }).first().waitFor()
  const names = () => page.evaluate(async () => (await document.modelContext.getTools()).map(tool => tool.name).sort())
  const run = (name, input) => page.evaluate(async ({ name, input }) => {
    const api = document.modelContext
    const tool = (await api.getTools()).find(item => item.name === name)
    const output = await api.executeTool(tool, input)
    return typeof output === 'string' ? JSON.parse(output) : output
  }, { name, input })
  const saved = () => page.evaluate(() => localStorage.getItem('sruja'))
  assert.deepEqual(await names(), [])
  await page.getByRole('button', { name: /^More/ }).first().press('Enter')
  const allow = page.getByRole('button', { name: /Allow browser agent review/ })
  const stop = page.getByRole('button', { name: /Stop browser agent review/ })
  page.once('dialog', dialog => dialog.dismiss())
  await allow.press('Enter')
  assert.deepEqual(await names(), [])
  page.once('dialog', dialog => dialog.accept())
  await allow.press('Enter')
  await stop.waitFor()
  assert.deepEqual(await names(), ['review_open', 'review_preview'])
  const original = await saved()
  const read = await run('review_open', {})
  assert.deepEqual(read.questions, cli.questions)
  assert.deepEqual(read.blocking, cli.blocking)
  const proposal = { patchVersion: 1, operations: [{ target: 'block', op: 'add', value: { id: 'trial', type: 'service', name: 'Trial', props: {} } }] }
  const result = await run('review_preview', { baseRevision: read.revision, proposal })
  assert.deepEqual(result.changed?.blocksAdded, ['trial'], JSON.stringify(result).slice(0, 220))
  assert.equal(result.applied, false)
  assert.equal((await run('review_preview', { baseRevision: 'stale', proposal })).code, 'stale_revision')
  assert.deepEqual(await run('review_open', {}), read)
  assert.equal(await saved(), original)
  assert.equal(readFileSync(file, 'utf8'), source)
  await stop.press('Enter')
  assert.deepEqual(await names(), [])
  const enable = async () => {
    page.once('dialog', dialog => dialog.accept())
    await allow.press('Enter')
    await stop.waitFor()
    assert.deepEqual(await names(), ['review_open', 'review_preview'])
    await page.keyboard.press('Escape')
  }
  await enable()
  const customer = page.locator('.react-flow__node').filter({ hasText: 'Customer' }).first()
  await customer.press('Enter')
  await page.keyboard.press('Delete')
  await page.waitForFunction(async () => (await document.modelContext.getTools()).length === 0)
  await page.getByRole('button', { name: /^More/ }).first().press('Enter')
  await enable()
  await page.locator('.topbar__home, .topbar__diagram[aria-haspopup="dialog"]').first().click()
  await page.locator('#diagram-file').setInputFiles('examples/code-hosting-ci.json')
  await page.waitForFunction(async () => (await document.modelContext.getTools()).length === 0)
  console.log(browser.version(), 'native read, parity, preview, stale refusal, unchanged file and editor, cancellation passed')
} finally {
  await browser.close()
}
