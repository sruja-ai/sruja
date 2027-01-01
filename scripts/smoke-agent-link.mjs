/*
 * A coding agent suggests changes on the open diagram, and the person decides (#941). Runs the packaged command, speaks to it
 * as an MCP client, and opens the editor it serves in a real browser.
 */
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import { checkAgentAsk } from './smoke-agent-ask.mjs'

export const DIAGRAM = {
  version: 1,
  nodes: [
    { id: 'orders', type: 'service', name: 'Orders API', props: { instances: 2 } },
    { id: 'payments', type: 'service', name: 'Payments', props: { instances: 2 } },
  ],
  edges: [{ id: 'pay', from: 'orders', to: 'payments', props: { call: 'sync', interaction: 'call', timeoutMs: 500, retries: 0 } }],
}

/** Starts the command and returns a way to call its tools. */
export async function startAgent(project, args = [], env = {}) {
  const child = spawn(process.execPath, [resolve('dist-cli/sruja.js'), 'mcp', '--project', project, ...args], { cwd: project, env: { ...process.env, ...env } })
  const waiting = new Map()
  createInterface({ input: child.stdout }).on('line', (line) => {
    const message = JSON.parse(line)
    waiting.get(message.id)?.(message)
    waiting.delete(message.id)
  })
  let said = ''
  child.stderr.on('data', (chunk) => (said += chunk))
  let id = 0
  const request = (method, params) => new Promise((answer) => {
    waiting.set(++id, answer)
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
  })
  await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'smoke', version: '1' } })
  child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
  const call = async (name, args = {}) => {
    const { result, error } = await request('tools/call', { name, arguments: args })
    assert.ok(result, JSON.stringify(error))
    return { isError: result.isError === true, value: result.structuredContent ?? JSON.parse(result.content[0].text) }
  }
  const names = async () => (await request('tools/list')).result.tools.map((tool) => tool.name)
  return { call, names, said: () => said, end: () => child.kill() }
}

/** Waits until `read` returns something, and returns it. */
export async function until(read, what) {
  for (let i = 0; i < 100; i++) {
    const found = await read()
    if (found) return found
    await new Promise((done) => setTimeout(done, 100))
  }
  throw new Error(`Never happened: ${what}`)
}

/** The agent opens the editor itself. A stand-in for the platform's opener notes the address, and the test browser goes there. */
async function checkAgentOpensEditor(browser, shots) {
  const project = await mkdtemp(join(tmpdir(), 'sruja-agent-opens-'))
  await mkdir(join(project, 'architecture'))
  await writeFile(join(project, 'architecture', 'orders.json'), JSON.stringify(DIAGRAM))
  const opened = join(project, 'opened.txt')
  const bin = join(project, 'bin')
  await mkdir(bin)
  for (const name of ['open', 'xdg-open']) await writeFile(join(bin, name), `#!/bin/sh\necho "$1" >> '${opened}'\n`, { mode: 0o755 })
  const agent = await startAgent(project, [], { PATH: `${bin}${delimiter}${process.env.PATH}` })
  const launches = async () => (await readFile(opened, 'utf8').catch(() => '')).split('\n').filter(Boolean)
  const file = join(project, 'architecture', 'orders.json')
  // The browser stays open when a tab closes, as a person's does, so the page's last message goes out.
  const context = await browser.newContext()
  const shared = async () => (await agent.call('open_diagram')).value.diagram
  const openPage = async (count, viewport) => {
    const asked = await agent.call('open_editor', { file })
    assert.equal(asked.value.state, 'opening', JSON.stringify(asked.value))
    const address = (await until(async () => ((await launches()).length === count ? launches() : null), 'the browser was asked to open')).at(-1)
    const page = await context.newPage()
    await page.setViewportSize(viewport)
    page.setDefaultTimeout(10_000)
    await page.goto(address)
    const allow = page.getByRole('region', { name: 'Coding agent' }).getByRole('button', { name: 'Allow' })
    await allow.waitFor()
    return { page, allow }
  }
  try {
    assert.ok((await agent.names()).includes('open_editor'))
    const { page, allow } = await openPage(1, { width: 1440, height: 900 })
    assert.equal((await agent.call('open_editor', { file })).value.state, 'open')
    await page.waitForTimeout(2500)
    assert.equal(await shared(), undefined, 'nothing is shared before the person allows it')
    if (shots) await page.screenshot({ path: join(shots, 'agent-asks-1440.png') })
    await allow.press('Enter')
    await until(shared, 'the allowed diagram was shared')
    assert.equal((await launches()).length, 1)

    // Closing the tab takes the diagram away from the agent, and the next page asks again.
    await page.close({ runBeforeUnload: true })
    await until(async () => !(await shared()), 'the closed diagram was taken back')
    const next = await openPage(2, { width: 390, height: 844 })
    assert.equal(await shared(), undefined)
    assert.equal(await next.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    if (shots) await next.page.screenshot({ path: join(shots, 'agent-asks-390.png') })
    await next.page.close()
    assert.equal(agent.said().includes('127.0.0.1'), false, 'the address is not printed')
  } finally {
    agent.end()
    await context.close()
    await rm(project, { recursive: true, force: true })
  }
}

export async function checkAgentLink(browser, { shots } = {}) {
  await promisify(execFile)(process.execPath, ['scripts/build-cli.mjs'])
  await checkAgentOpensEditor(browser, shots)
  await checkAgentAsk(browser, shots)
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const project = await mkdtemp(join(tmpdir(), 'sruja-agent-link-'))
    const file = join(project, 'architecture', 'orders.json')
    await mkdir(join(project, 'architecture'))
    await writeFile(file, JSON.stringify(DIAGRAM))
    const agent = await startAgent(project, ['--link', 'architecture/orders.json', '--no-open'])
    const url = await until(() => /http:\/\/127\.0\.0\.1:\d+\/#link=\S+/.exec(agent.said())?.[0], 'the command printed its address')
    const page = await browser.newPage({ viewport })
    page.setDefaultTimeout(10_000)
    const problems = []
    page.on('pageerror', (error) => problems.push(error.message))
    page.on('console', (message) => { if (message.text().includes('Content Security Policy')) problems.push(message.text()) })
    const shot = async (name) => {
      if (!shots) return
      // A sheet fades in.
      await page.waitForTimeout(400)
      await page.screenshot({ path: join(shots, `agent-${name}-${viewport.width}.png`) })
    }
    try {
      await page.goto(url)
      const bar = page.getByRole('region', { name: 'Coding agent' })
      await bar.getByRole('button', { name: 'Allow' }).press('Enter')
      await bar.getByText('Linked to your coding agent').waitFor()

      const open = async () => {
        for (let i = 0; i < 50; i++) {
          const { value } = await agent.call('open_diagram')
          if (value.diagram) return value
          await page.waitForTimeout(100)
        }
        throw new Error('The agent never saw the open diagram')
      }
      const suggestRetries = async (retries) => {
        // The link hears of a discard a moment after the page shows it.
        for (let i = 0; i < 50 && (await open()).suggestion; i++) await page.waitForTimeout(50)
        const { revision } = await open()
        const held = await agent.call('suggest_change', {
          baseRevision: revision, reason: 'The payment client retries.', source: { file: 'src/payments/client.ts', line: 42 },
          patch: { patchVersion: 1, operations: [{ op: 'update', target: 'connection', id: 'pay', changes: { props: { retries } } }] },
        })
        assert.equal(held.isError, false, JSON.stringify(held.value))
      }
      const retriesNow = async () => (await open()).diagram.edges[0].props.retries
      const settled = async (expected) => {
        for (let i = 0; i < 50 && (await retriesNow()) !== expected; i++) await page.waitForTimeout(100)
        assert.equal(await retriesNow(), expected)
      }
      const dialog = page.getByRole('dialog', { name: 'Suggestion from your coding agent' })

      // A suggestion waits quietly: nothing opens and the focus stays where it was.
      const focused = await page.evaluate(() => document.activeElement?.tagName)
      await suggestRetries(2)
      await bar.getByRole('button', { name: 'Review' }).waitFor()
      assert.equal(await dialog.count(), 0)
      assert.equal(await page.evaluate(() => document.activeElement?.tagName), focused)
      await shot('waiting')

      // Discarding changes nothing and lets the agent suggest again.
      await bar.getByRole('button', { name: 'Review' }).press('Enter')
      await dialog.getByText('src/payments/client.ts:42').waitFor()
      await dialog.getByText('0 → 2').waitFor()
      await shot('review')
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
      await dialog.getByRole('button', { name: 'Discard', exact: true }).press('Enter')
      await dialog.waitFor({ state: 'detached' })
      assert.equal(await retriesNow(), 0)

      if (viewport.width > 600) {
        await suggestRetries(3)
        await bar.getByRole('button', { name: 'Review' }).press('Enter')
        // One change takes one press, and what it adds to the review is said beside it. It is off until the change has been checked.
        await dialog.getByText('Adds 1 unverified blocking question', { exact: true }).waitFor()
        await dialog.locator('button:enabled', { hasText: 'Accept' }).press('Enter')
        await dialog.waitFor({ state: 'detached' })
        await settled(3)
        assert.equal(JSON.parse(await readFile(file, 'utf8')).edges[0].props.retries, 0, 'only Save writes the file')
        await page.getByRole('button', { name: 'Undo' }).first().click()
        await settled(0)

        // The person removes the connection the suggestion is about.
        await suggestRetries(4)
        await bar.getByRole('button', { name: 'Review' }).waitFor()
        await page.locator('.react-flow__node').filter({ hasText: 'Payments' }).first().click()
        await page.keyboard.press('Delete')
        await bar.getByRole('button', { name: 'Review' }).press('Enter')
        await dialog.getByText(/You changed this part of the diagram/).waitFor()
        await shot('changed')
        await dialog.getByRole('button', { name: 'Discard suggestion' }).press('Enter')
        await dialog.waitFor({ state: 'detached' })
      }

      const requests = []
      await bar.getByRole('button', { name: 'Stop' }).press('Enter')
      await bar.getByText('The link to your coding agent has ended').waitFor()
      page.on('request', (sent) => { if (sent.url().includes('/link/')) requests.push(sent.url()) })
      assert.equal((await agent.call('open_diagram')).isError, true)
      await page.locator('.react-flow__node, .ovpage').first().waitFor()
      await page.keyboard.press('ControlOrMeta+s')
      await page.waitForTimeout(2500)
      assert.deepEqual(requests, [])
      await shot('ended')
      assert.deepEqual(problems, [])
    } finally {
      agent.end()
      await page.close()
      await rm(project, { recursive: true, force: true })
    }
  }
}
