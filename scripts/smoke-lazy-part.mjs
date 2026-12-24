import assert from 'node:assert/strict'

const POLICY_EDITOR_CODE = /\/PolicyEditor-[^/]*\.js$/
const SYSTEM_OVERVIEW_CODE = /\/SystemOverview-[^/]*\.js$/
const PART_UNAVAILABLE =
  'This part could not be loaded. Check the connection, then reload the page. Your diagrams are kept in this browser.'

/** Opens the orders example, adds a block, and returns the drawing's node count so an unsaved change can be looked for. */
async function openWithUnsavedBlock(page, url) {
  await page.goto(`${url}?example=orders`)
  const nodes = page.locator('.react-flow__node')
  await nodes.first().waitFor()
  const before = await nodes.count()
  await page.locator('.palette__button[aria-label="Add Database"]').first().click()
  await page.waitForFunction((wanted) => document.querySelectorAll('.react-flow__node').length === wanted, before + 1)
  return { nodes, count: before + 1 }
}

/**
 * A part fetched on first use whose file cannot be fetched says in its own place that it could not be loaded and to
 * reload the page. The diagram and the unsaved change on it stay, and the rest of the app keeps working. The policy
 * editor and the system overview are the two parts looked at here, in Chromium.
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
      const message = page.locator('.app > [role="alert"]')
      await message.waitFor()
      assert.equal((await message.innerText()).trim(), PART_UNAVAILABLE, 'the overview that could not be fetched did not say so')
      const box = await message.boundingBox()
      assert(box !== null && box.width > 0 && box.height > 0, 'the overview failure message does not stand on the page')
      assert.equal(await page.locator('.ovpage').count(), 0, 'the overview rendered although its code could not be fetched')
      assert.equal(await page.getByRole('dialog').count(), 0, 'the overview failure was raised as a dialog')

      await page.locator('#topbar-diagram').click()
      await nodes.first().waitFor()
      assert.equal(await nodes.count(), count, 'the failed overview took the diagram and its unsaved change with it')
      await page.locator('.palette__button[aria-label="Add Database"]').first().click()
      await page.waitForFunction((wanted) => document.querySelectorAll('.react-flow__node').length === wanted, count + 1)
      assert.deepEqual(wrong, [], `the overview failure raised an uncaught error: ${wrong.join(' | ')}`)
    } finally {
      await page.close()
    }
  }
}
