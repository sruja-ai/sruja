/*
 * Undo and Redo of a step that changes diagrams which are not open, when another tab saved one of them after the step
 * (#774). Nothing may be written over the newer work, and the person is told. With no such change, both work.
 *
 * Run from smoke-crosstab.mjs, which serves the build and gives `open`: a new tab on the seeded system "Orders", with
 * the root "Orders" (blocks s1 and s2) and "Stock" inside s2.
 */
import assert from 'node:assert/strict'

const kept = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('sruja')))
const settle = (page) => page.waitForTimeout(700)
const press = async (page, keys) => {
  await page.bringToFront()
  await page.keyboard.press(keys)
  await settle(page)
}

/** Opens a diagram from the Library, unless the tab came up on it: a new tab opens where the last one stood. */
async function openFromLibrary(page, name) {
  if (name.test(await page.locator('.topbar__diagram-name').innerText())) return
  await page.locator('.topbar__home').click()
  await page.locator('.library__open').filter({ hasText: name }).first().click()
  await page.locator('.topbar__diagram-name').filter({ hasText: name }).waitFor()
  await settle(page)
}

async function chooseInLibrary(page, diagram, action) {
  await page.locator('.topbar__home').click()
  await page.getByRole('button', { name: `Actions for ${diagram}`, exact: true }).first().click()
  await page.getByRole('menuitem', { name: action, exact: true }).click()
}

/** Renames a block on the canvas and waits until the browser keeps the new name. */
async function renameBlock(page, id, name) {
  const block = page.locator(`.react-flow__node[data-id="${id}"]`)
  await block.waitFor()
  await block.focus()
  await page.keyboard.press('F2')
  await page.locator(`#rename-${id}`).fill(name)
  await page.keyboard.press('Enter')
  await page.waitForFunction((name) => localStorage.getItem('sruja').includes(name), name, { polling: 100 })
}

/** Each step: how the first tab makes it, which diagram the second tab opens (none where it comes up on the right one), and the block it renames there. */
const STEPS = [
  {
    said: 'Zoom in',
    make: async (page) => {
      await page.locator('.react-flow__node[data-id="s1"]').click({ position: { x: 100, y: 8 } })
      await page.locator('#tab-properties').click()
      await page.locator('#inspector-panel').getByRole('button', { name: /^Zoom in/ }).click()
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('sruja')).diagrams.length === 3)
    },
    touched: /^Orders/,
    block: 's2',
  },
  {
    said: 'Duplicate system',
    make: async (page) => {
      await chooseInLibrary(page, 'Orders', 'Duplicate system')
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('sruja')).diagrams.length === 4)
      await page.keyboard.press('Escape')
    },
    touched: null,
    block: 's1',
  },
]

export async function checkUndoAcrossTabs(browser, open) {
  const inTwoTabs = async (run) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    context.setDefaultTimeout(10_000)
    try {
      await run(await open(context), () => open(context))
    } finally {
      await context.close()
    }
  }

  const refused = async (step, direction) =>
    inTwoTabs(async (page, another) => {
      const at = `${direction} of ${step.said}`
      await step.make(page)
      await settle(page)
      if (direction === 'Redo') await press(page, 'ControlOrMeta+z')
      const other = await another()
      if (step.touched !== null) await openFromLibrary(other, step.touched)
      await renameBlock(other, step.block, 'Newer name')
      const before = (await kept(page)).diagrams

      await press(page, direction === 'Undo' ? 'ControlOrMeta+z' : 'ControlOrMeta+Shift+z')

      const after = (await kept(page)).diagrams
      assert(after.some((diagram) => diagram.model.nodes.some((block) => block.name === 'Newer name')), `${at} removed the name the other tab saved`)
      assert.deepEqual(after.map((diagram) => [diagram.id, diagram.model]), before.map((diagram) => [diagram.id, diagram.model]), `${at} wrote over what is kept`)
      await page.getByText(`This step cannot be ${direction === 'Undo' ? 'undone' : 'done again'}, because`).waitFor()
    })

  /** With the second tab only looking at the diagram, the step is undone and done again. */
  const works = async (step) =>
    inTwoTabs(async (page, another) => {
      await step.make(page)
      await settle(page)
      const made = (await kept(page)).diagrams.length
      const other = await another()
      if (step.touched !== null) await openFromLibrary(other, step.touched)
      await settle(other)
      await press(page, 'ControlOrMeta+z')
      assert.equal((await kept(page)).diagrams.length, 2, `Undo of ${step.said} did not work after another tab only looked`)
      await press(page, 'ControlOrMeta+Shift+z')
      assert.equal((await kept(page)).diagrams.length, made, `Redo of ${step.said} did not work after another tab only looked`)
    })

  const [zoomIn, duplicate] = STEPS
  await Promise.all([refused(zoomIn, 'Undo'), refused(zoomIn, 'Redo'), refused(duplicate, 'Undo'), works(zoomIn), works(duplicate)])
}
