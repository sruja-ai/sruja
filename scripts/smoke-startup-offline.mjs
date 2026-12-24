import assert from 'node:assert/strict'

const NAMES = ['alpha', 'beta']

/** Everything the app keeps in this browser, as raw text. */
const savedText = (page) =>
  page.evaluate(() => JSON.stringify(Object.keys(localStorage).filter((key) => key.startsWith('sruja')).sort().map((key) => [key, localStorage.getItem(key)])))

const asDiagram = (name) => ({
  name: `${name}.json`,
  mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify({ version: 1, nodes: [{ id: 'a', type: 'service', name: `${name} api`, props: {} }], edges: [] })),
})

const savedNames = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('sruja') ?? '{}').diagrams?.map((one) => one.model.nodes[0]?.name) ?? [])

const openBlock = (page) => page.locator('.react-flow__node').filter({ hasText: `${NAMES.at(-1)} api` })

/** Opens the diagrams in a browser context of their own and returns what that context keeps. */
async function saveDiagrams(browser, url) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 680 } })
  try {
    const page = await context.newPage()
    await page.goto(url)
    await page.locator('.canvas-empty').waitFor()
    for (const name of NAMES) {
      await page.locator('.topbar__home').first().click()
      await page.locator('#diagram-file').setInputFiles(asDiagram(name))
      await page.locator('.react-flow__node').filter({ hasText: `${name} api` }).waitFor()
    }
    await page.waitForFunction((name) => localStorage.getItem('sruja')?.includes(name), `${NAMES.at(-1)} api`)
    // Reloading once settles what the app writes by itself on the way out.
    await page.reload()
    await openBlock(page).waitFor()
    return { storageState: await context.storageState(), names: await savedNames(page) }
  } finally {
    await context.close()
  }
}

/**
 * Starts the app while the file that checks diagrams cannot be fetched: every saved diagram must stay as it was, and
 * the Reload button must bring the open one back once the file can be fetched again.
 */
export async function checkStartupOffline(browser, url) {
  const { storageState, names } = await saveDiagrams(browser, url)
  assert(names.length >= NAMES.length, 'the diagrams were not saved')
  for (const width of [320, 1440]) {
    // A new context has the saved diagrams but no cached files, so the missing one really is asked for.
    const context = await browser.newContext({ storageState, viewport: { width, height: 680 }, hasTouch: width === 320 })
    try {
      const page = await context.newPage()
      page.setDefaultTimeout(10_000)
      let blocked = 0
      const checkerFile = /\/assets\/schema-[^/]*\.js/
      await page.route(checkerFile, (route) => {
        blocked += 1
        return route.abort()
      })
      await page.goto(url)
      const alert = page.getByRole('alert').filter({ hasText: 'could not finish loading' })
      await alert.waitFor()
      assert(blocked > 0, 'the file that checks diagrams was never asked for, so nothing was tested')
      const before = await savedText(page)
      const given = storageState.origins.flatMap((origin) => origin.localStorage).find((entry) => entry.name === 'sruja')?.value
      assert.equal(await page.evaluate(() => localStorage.getItem('sruja')), given, 'a file that did not load changed the saved diagrams')

      const reload = alert.getByRole('button', { name: 'Reload' })
      const box = await reload.boundingBox()
      assert(box && box.x >= 0 && box.x + box.width <= width && box.y + box.height <= 680, 'Reload stands outside the window')
      const reloaded = page.waitForEvent('load')
      if (width === 320) await reload.tap()
      else {
        await reload.focus()
        await page.keyboard.press('Enter')
      }
      await reloaded
      await alert.waitFor()
      assert.equal(await savedText(page), before, 'reloading while the file is still missing changed what is saved')

      await page.unroute(checkerFile)
      await alert.getByRole('button', { name: 'Reload' }).click()
      await openBlock(page).waitFor()
      assert.deepEqual(await savedNames(page), names, 'the diagrams did not come back')
    } finally {
      await context.close()
    }
  }
  console.log('Startup: with the checker file missing, the saved diagrams stay as they were and Reload brings them back, at 320 and 1440 wide.')
}
