import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { preview } from 'vite'
import { chromium, firefox, webkit } from 'playwright'
import { scenarios } from './smoke-drawing-cases.mjs'
import { draw } from './smoke-drawing-walk.mjs'

const engines = { chromium, firefox, webkit }
const browsers = [...new Set(process.env.BROWSERS?.split(',') ?? Object.keys(engines))]
const cases = [...new Set(process.argv.slice(2))]
const plans = cases.length ? cases.map((id) => scenarios.find((s) => s.id === id)) : scenarios
if (plans.includes(undefined) || browsers.some((b) => !Object.hasOwn(engines, b))) {
  throw Error('Choose chromium,firefox,webkit and scenarios from ' + scenarios.map((s) => s.id).join(', '))
}
const output = join('docs/superpowers/drawing', new Date().toISOString().replaceAll(':', '-'))
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
const server = await preview({ preview: { host: '127.0.0.1', port: 0, open: false } })
const results = []
console.log('Artifacts:', output)

async function run(browser, engine, plan) {
  const dir = join(output, engine, plan.id)
  await mkdir(dir, { recursive: true })
  const viewport =
    plan.persona === 'mobile'
      ? { width: 390, height: 844 }
      : plan.id === 'placement'
        ? { width: 1440, height: 900 }
        : { width: 1680, height: 1000 }
  const context = await browser.newContext({
    viewport,
    hasTouch: plan.persona === 'mobile',
    reducedMotion: 'reduce',
    recordVideo: { dir, size: viewport },
  })
  await context.tracing.start({ screenshots: true, snapshots: true })
  const page = await context.newPage()
  page.setDefaultTimeout(6000)
  const start = Date.now()
  const result = { commit, engine, version: browser.version(), viewport, ...plan, steps: [], drags: [], errors: [] }
  const shot = (name) => page.screenshot({ path: join(dir, name + '.png'), timeout: 4000 })
  page.on('pageerror', (err) => result.errors.push(err.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') result.errors.push(msg.text())
  })
  async function step(action, fn) {
    const entry = { action, atMs: Date.now() - start }
    result.steps.push(entry)
    await fn()
    entry.durationMs = Date.now() - start - entry.atMs
  }
  try {
    await step('Load fresh canvas', () => page.goto(server.resolvedUrls.local[0]))
    await draw(page, plan, result, step, shot)
    if (result.errors.length) throw Error('Browser error: ' + result.errors.join(', '))
  } catch (error) {
    result.failure = error.message
    await shot('failure').catch(() => {})
    await writeFile(
      join(dir, 'failure.txt'),
      error.stack +
        '\n' +
        (await page
          .locator('body')
          .ariaSnapshot({ timeout: 2000 })
          .catch(() => '')),
    )
    process.exitCode = 1
  } finally {
    result.elapsedMs = Date.now() - start
    await context.tracing.stop({ path: join(dir, 'trace.zip') })
    await context.close()
    await writeFile(join(dir, 'session.json'), JSON.stringify(result, null, 2) + '\n')
  }
  const status = result.failure ? 'FAIL ' + result.steps.at(-1)?.action + ' ' + result.failure.split('\n')[0] : 'PASS'
  console.log(engine, plan.id, status)
  results.push({ engine, id: plan.id, status, ms: result.elapsedMs, skipped: result.skipped })
}
try {
  const outcomes = await Promise.allSettled(
    browsers.map(async (engine) => {
      // Like smoke-webkit.mjs, isolate Firefox's macOS profile from the user's Library.
      const home =
        engine === 'firefox' && process.platform === 'darwin' && !process.env.CFFIXED_USER_HOME
          ? await mkdtemp(join(tmpdir(), 'drawing-firefox-'))
          : null
      let browser
      try {
        browser = await engines[engine].launch(home ? { env: { ...process.env, CFFIXED_USER_HOME: home } } : {})
        for (const plan of plans) await run(browser, engine, plan)
      } finally {
        await browser?.close()
        if (home) {
          execFileSync('chmod', ['-R', '-N', home])
          await rm(home, { recursive: true, force: true })
        }
      }
    }),
  )
  for (const [i, outcome] of outcomes.entries()) {
    if (outcome.status !== 'rejected') continue
    console.error(browsers[i], outcome.reason)
    results.push({ engine: browsers[i], status: 'ERROR', error: outcome.reason.message })
    process.exitCode = 1
  }
} finally {
  console.log(results.filter(r => r.status === 'PASS').length + '/' + (plans.length * browsers.length) + ' sessions passed')
  await server.close()
  await mkdir(output, { recursive: true })
  await writeFile(join(output, 'results.json'), JSON.stringify(results, null, 2) + '\n')
}
