import assert from 'node:assert/strict'
import { addCanvasBlock } from './smoke-landing.mjs'
import { mapSaved } from './perf-seed.mjs'

const POLICY_EDITOR_CODE = /\/PolicyEditor-[^/]*\.js$/
const SYSTEM_OVERVIEW_CODE = /\/SystemOverview-[^/]*\.js$/
const GENERAL_BLOCK_CODE = /\/GeneralBlockNotice-[^/]*\.js$/
const PART_UNAVAILABLE =
  'This part could not be loaded. Check the connection. Save or download any unsaved work before you reload the page.'

/** Opens the orders example, adds a block, and returns the drawing's node count so an unsaved change can be looked for. */
async function openWithUnsavedBlock(page, url) {
  await page.goto(`${url}?example=orders`)
  const nodes = page.locator('.react-flow__node')
  await nodes.first().waitFor()
  const before = await nodes.count()
  await addCanvasBlock(page, 'Database')
  await page.waitForFunction((wanted) => document.querySelectorAll('.react-flow__node').length === wanted, before + 1)
  return { nodes, count: before + 1 }
}

/**
 * A part fetched on first use whose file cannot be fetched says in its own place that it could not be loaded and to
 * reload the page. The diagram and the unsaved change on it stay, and the rest of the app keeps working. The policy
 * editor, system overview and General block notice are checked in Chromium.
 */
export async function checkLazyPart(browser, url) {
  {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    page.setDefaultTimeout(8000)
    const wrong = []
    page.on('pageerror', (error) => wrong.push(error.message))
    try {
      const { nodes, count } = await openWithUnsavedBlock(page, url)
      await page.route(POLICY_EDITOR_CODE, (route) => route.abort('failed'))
      const openPolicySheet = async () => {
        await page.getByRole('button', { name: /^More/ }).first().click()
        const row = page.getByText('Check against a policy', { exact: true }).first()
        if (!(await row.isVisible())) await page.getByRole('button', { name: /^Advanced/ }).first().click()
        await row.click()
        await page.getByRole('dialog', { name: 'Check against a policy' }).waitFor()
      }
      await openPolicySheet()
      const dialog = page.getByRole('dialog', { name: 'Check against a policy' })
      await dialog.getByRole('button', { name: 'New policy', exact: true }).click()
      const message = dialog.getByRole('alert')
      await message.waitFor()
      assert.equal((await message.innerText()).trim(), PART_UNAVAILABLE, 'the editor that could not be fetched did not say so')
      assert.equal(await nodes.count(), count, 'the failed editor took the unsaved change from the drawing')
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
      assert.equal(await nodes.count(), count, 'closing the failed editor took the drawing with it')

      await openPolicySheet()
      await dialog.getByRole('button', { name: 'New policy', exact: true }).waitFor()
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
      assert.deepEqual(wrong, [], `the policy editor failure raised an uncaught error: ${wrong.join(' | ')}`)
    } finally {
      await page.close()
    }
  }

  {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    page.setDefaultTimeout(8000)
    const wrong = []
    page.on('pageerror', (error) => wrong.push(error.message))
    try {
      await page.route(SYSTEM_OVERVIEW_CODE, (route) => route.abort('failed'))
      const { nodes, count } = await openWithUnsavedBlock(page, url)
      await page.locator('#topbar-overview').click()
      // The page's shell wraps the overview in its own body now, and the notice of a part that could not be fetched stands in it.
      const message = page.locator('.app__body--overview > [role="alert"]')
      await message.waitFor()
      assert.equal((await message.innerText()).trim(), PART_UNAVAILABLE, 'the overview that could not be fetched did not say so')
      const box = await message.boundingBox()
      assert(box !== null && box.width > 0 && box.height > 0, 'the overview failure message does not stand on the page')
      assert.equal(await page.locator('.ovpage').count(), 0, 'the overview rendered although its code could not be fetched')
      assert.equal(await page.getByRole('dialog').count(), 0, 'the overview failure was raised as a dialog')

      await page.locator('#topbar-diagram').click()
      await nodes.first().waitFor()
      assert.equal(await nodes.count(), count, 'the failed overview took the diagram and its unsaved change with it')
      await addCanvasBlock(page, 'Database')
      await page.waitForFunction((wanted) => document.querySelectorAll('.react-flow__node').length === wanted, count + 1)
      assert.deepEqual(wrong, [], `the overview failure raised an uncaught error: ${wrong.join(' | ')}`)
    } finally {
      await page.close()
    }
  }

  await checkGeneralBlockNotice(browser, url)
}

async function checkGeneralBlockNotice(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(8000)
  const wrong = []
  page.on('pageerror', (error) => wrong.push(error.message))
  try {
    const saved = mapSaved()
    const [diagram] = saved.diagrams
    const { id } = diagram.model.nodes[0]
    diagram.model.nodes = [{ id, type: 'core.general', name: 'General test block', props: {} }]
    diagram.model.layout = { [id]: diagram.model.layout[id] }
    saved.diagrams = [diagram]
    saved.systems = { [diagram.systemId]: saved.systems[diagram.systemId] }
    await page.addInitScript((state) => {
      localStorage.setItem('sruja', JSON.stringify(state))
      localStorage.setItem('sruja:tips', 'put away')
    }, saved)
    await page.route(GENERAL_BLOCK_CODE, (route) => route.abort('failed'))
    await page.goto(url)
    const block = page.locator('.react-flow__node').filter({ hasText: 'General test block' })
    await block.waitFor()
    await addCanvasBlock(page, 'Database')
    await page.locator('.react-flow__node').nth(1).waitFor()
    await block.press('Enter')
    const properties = page.getByRole('tab', { name: 'Properties', exact: true })
    if (!(await properties.isVisible())) await page.getByRole('button', { name: 'Review panel', exact: true }).click()
    await properties.press('Enter')
    const inspector = page.locator('#inspector-panel')
    await inspector.getByRole('alert').getByText(PART_UNAVAILABLE, { exact: true }).waitFor()
    assert(await properties.evaluate((tab) => tab === document.activeElement), 'the failed notice moved focus from Properties')
    assert.equal(await inspector.getByLabel('Name', { exact: true }).inputValue(), 'General test block')

    await block.press('Escape')
    await inspector.getByRole('alert').waitFor({ state: 'hidden' })
    assert(await block.evaluate((node) => node === document.activeElement && !node.classList.contains('selected')),
      'Escape did not clear the selection and keep the block focused')
    assert.equal(await page.locator('.react-flow__node').count(), 2, 'the failed notice took the unsaved block from the drawing')
    assert.deepEqual(wrong, [], `the General block notice raised an uncaught error: ${wrong.join(' | ')}`)
  } finally {
    await page.close()
  }
}
