import assert from 'node:assert/strict'
import { resumeIfLanded } from './smoke-landing.mjs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build, preview } from 'vite'

const ACCESS_CODE = /\/LinkAccessControl-[^/]+\.js$/
const LINK_ID = 'abcdefghijklmnop'
const FIXTURE_PATH = '/smoke-link-access-fixture.js'

// Load the real production app with a test-only sign-in and a locally kept team link.
const fixture = {
  name: 'smoke-link-access-fixture',
  transformIndexHtml: {
    order: 'pre',
    handler: () => [{ tag: 'script', attrs: { type: 'module', src: FIXTURE_PATH }, injectTo: 'head-prepend' }],
  },
  resolveId: (id) => id === FIXTURE_PATH ? '\0' + FIXTURE_PATH : null,
  load(id) {
    if (id !== '\0' + FIXTURE_PATH) return null
    return `
      import { firebaseAuthIs } from '/src/io/firebaseAuth.ts'
      import { shareServiceIs } from '/src/io/share.ts'
      import { useDiagrams } from '/src/state/diagrams.ts'
      import { useDiagram } from '/src/state/store.ts'
      import { setOrigin, setTeamLinkRecord } from '/src/state/teamLinks.ts'
      import { useUi } from '/src/state/ui.ts'

      const user = { uid: 'owner', hd: 'example.test', email: 'owner@example.test' }
      firebaseAuthIs({
        available: true, current: () => user, idToken: async () => 'smoke-token',
        whenChanged: (heard) => { heard(user); return () => {} },
      })
      shareServiceIs(location.origin + '/test-share')
      window.seedLinkAccessSmoke = (mode) => {
        const share = '${LINK_ID}'
        const diagram = useDiagrams.getState().id
        setOrigin(diagram, { share, version: 1 })
        if (mode !== 'Share') {
          setTeamLinkRecord(share, {
            version: 1, note: '', summary: '', diagramJson: JSON.stringify(useDiagram.getState().model),
            publishedAt: new Date().toISOString(), title: 'Orders', days: 90, publisherUid: user.uid,
          })
        }
        if (useUi.getState().viewOnly) useUi.getState().toggleViewOnly()
        if (!useUi.getState().paletteOpen) useUi.getState().togglePalette()
      }
    `
  },
}

async function openLinkDialog(page, mode, narrow) {
  if (mode === 'Link settings') {
    const library = page.locator(narrow ? 'button.topbar__diagram' : '[title="Open Library"]')
    await library.press('Enter')
    const opener = page.getByRole('dialog', { name: 'Library' }).getByRole('button', { name: 'Link settings', exact: true })
    await opener.press('Enter')
    return opener
  }
  if (narrow) {
    const opener = page.getByRole('button', { name: /^More/ }).first()
    await opener.press('Enter')
    await page.getByRole('button', { name: mode, exact: true }).press('Enter')
    return opener
  }
  const opener = page.getByRole('button', { name: mode, exact: true })
  await opener.press('Enter')
  return opener
}

async function checkDialog(browser, url, mode, width, dismissals = ['Escape', 'Close']) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] })
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    const errors = []
    const writes = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.route('**/test-share/**', (route) => {
      const request = route.request()
      if (request.method() !== 'GET') writes.push(request.method())
      const path = new URL(request.url()).pathname
      if (path.endsWith('/config')) return route.fulfill({ json: { maxBytes: 2_000_000, days: 90, turnstile: null } })
      if (path.endsWith('/me/shares')) return route.fulfill({ json: { shares: [
        { id: LINK_ID, title: 'Orders', mode: 'team', expiresAt: '2030-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' },
      ] } })
      return route.fulfill({ status: 404 })
    })
    let abort
    const hold = new Promise((done) => { abort = done })
    await page.route(ACCESS_CODE, async (route) => {
      await hold
      await route.abort('failed')
    })
    await page.goto(`${url}?example=orders`)
    await resumeIfLanded(page)
    const nodes = page.locator('.react-flow__node')
    await page.evaluate((name) => window.seedLinkAccessSmoke(name), mode)
    const count = await nodes.count()
    const add = page.locator('#canvas-add-button')
    const addBlock = async (wanted) => {
      // A phone looks at the drawing until it is asked to draw, and the diagrams sidebar may still stand over it: both
      // are put right before the block is added through the canvas's own way.
      if ((await add.count()) === 0) {
        await page.getByRole('button', { name: 'More', exact: true }).click()
        await page.getByRole('button', { name: 'Edit diagram', exact: true }).click()
      }
      const dismiss = page.getByRole('button', { name: 'Dismiss diagrams' })
      if ((await dismiss.count()) > 0 && (await page.locator('.diagram-sidebar').isVisible())) await dismiss.click()
      await add.click()
      const search = page.locator('#quick-add-search')
      await search.waitFor()
      await search.fill('Database')
      await page.locator('#quick-add-list [role="option"]').first().click()
      await page.waitForFunction((n) => document.querySelectorAll('.react-flow__node').length === n, wanted)
    }
    await addBlock(count + 1)

    const label = `${mode} at ${width}px`
    const dialog = page.getByRole('dialog', { name: new RegExp('^' + mode) })
    const [opener] = await Promise.all([
      openLinkDialog(page, mode, width < 500),
      page.waitForRequest(ACCESS_CODE).catch((error) => {
        throw new Error(`${label}: no access chunk request`, { cause: error })
      }),
    ])
    try {
      if (mode === 'Publish') {
        const publish = dialog.getByRole('button', { name: 'Publish update', exact: true })
        await publish.waitFor()
        assert.equal(await publish.isDisabled(), true, `${label}: Publish enabled while the chunk was pending`)
        await dialog.getByLabel('What changed, in a line').click()
      }
    } finally {
      abort()
    }
    for (const [index, dismiss] of dismissals.entries()) {
      await dialog.getByRole('alert').getByText('This part could not be loaded.', { exact: false }).waitFor()
      assert(await dialog.evaluate((card) => card.contains(document.activeElement)), `${label}: the dialog lost focus on failure`)
      const keys = mode === 'Publish' && dismiss === 'Close' ? [] : ['Tab', 'Shift+Tab', 'Tab']
      for (const key of keys) {
        await page.keyboard.press(key)
        assert(await dialog.evaluate((card) => card.contains(document.activeElement)), `${label}: ${key} moved focus outside the dialog`)
      }
      if (mode === 'Publish') {
        await dialog.getByLabel('What changed, in a line').fill('A database was added.')
        const publish = dialog.getByRole('button', { name: 'Publish update', exact: true })
        assert.equal(await publish.isDisabled(), true, `${label}: Publish enabled without its access code`)
        if (dismiss === 'Escape') await publish.press('Enter')
        assert.equal(await dialog.getByRole('button', { name: 'Share a copy…' }).isEnabled(), true)
      } else if (mode === 'Link settings') {
        await dialog.getByRole('button', { name: 'Copy link' }).click()
        await dialog.getByRole('button', { name: 'Copied', exact: true }).waitFor()
        assert.equal(await dialog.getByRole('button', { name: 'Stop sharing' }).count(), 0)
      } else {
        await dialog.getByLabel('The link this copy came from').focus()
        assert.equal(await dialog.getByRole('button', { name: 'Watch', exact: true }).isEnabled(), true)
      }
      if (dismiss === 'Escape') await page.keyboard.press('Escape')
      else await dialog.locator('.dialog__header').getByRole('button', { name: 'Close' }).click()
      await dialog.waitFor({ state: 'hidden' })
      assert(await opener.evaluate((button) => button === document.activeElement), `${label}: ${dismiss} did not restore opener focus`)
      assert.equal(await nodes.count(), count + 1, `${label}: the unsaved block disappeared`)
      if (index + 1 < dismissals.length) {
        if (mode === 'Link settings') await opener.press('Enter')
        else await openLinkDialog(page, mode, width < 500)
      }
    }
    if (mode === 'Link settings') await page.keyboard.press('Escape')
    await addBlock(count + 2)
    assert.deepEqual(writes, [], `${label}: unexpected share writes`)
    assert.deepEqual(errors, [], `${label}: uncaught browser errors`)
  } finally {
    await context.close()
  }
}

export async function checkLinkAccessFailure(browser) {
  const outDir = await mkdtemp(join(tmpdir(), 'sruja-link-access-'))
  try {
    await build({ plugins: [fixture], logLevel: 'error', build: { outDir, emptyOutDir: true } })
    const server = await preview({ logLevel: 'error', build: { outDir }, preview: { host: '127.0.0.1', port: 0 } })
    try {
      const { port } = server.httpServer.address()
      for (const width of [1440, 390]) {
        for (const mode of ['Share', 'Publish', 'Link settings']) {
          await checkDialog(browser, `http://127.0.0.1:${port}`, mode, width)
        }
        await checkDialog(browser, `http://127.0.0.1:${port}`, 'Publish', width, ['Close'])
      }
    } finally {
      await new Promise((done) => server.httpServer.close(done))
    }
  } finally {
    await rm(outDir, { recursive: true, force: true })
  }
}
