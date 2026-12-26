import assert from 'node:assert/strict'

const NAMES = ['alpha', 'beta', 'gamma']

/** Everything the app keeps in this browser, as raw text. */
const savedText = (page) =>
  page.evaluate(() => JSON.stringify(Object.keys(localStorage).filter((key) => key.startsWith('sruja')).sort().map((key) => [key, localStorage.getItem(key)])))

const failureAlert = (page) => page.getByRole('alert').filter({ hasText: 'could not finish loading' })

async function beforeFault(page, url) {
  await page.goto(new URL('favicon.svg', url).href)
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('sruja'))
    saved.prefs = { ...saved.prefs, theme: 'dark', author: 'Startup smoke', miniMapShown: true }
    localStorage.setItem('sruja', JSON.stringify(saved))
  })
  return savedText(page)
}

async function checkHistoryOnFailure(page, before) {
  await page.evaluate(() => {
    const { diagrams, open } = JSON.parse(localStorage.getItem('sruja'))
    const other = diagrams.find(({ id, model }) => id !== open && model.nodes.length > 0)
    history.replaceState({ id: other.id, trail: [] }, '', '?startup-history=back')
    history.pushState({ id: open, trail: [] }, '', '?startup-history=forward')
  })
  await page.goBack()
  await page.waitForURL('**/?startup-history=back')
  const afterBack = await savedText(page)
  await page.goForward()
  await page.waitForURL('**/?startup-history=forward')
  assert.equal(await savedText(page), before, 'Forward on the failure screen changed saved storage')
  assert.equal(afterBack, before, 'Back on the failure screen changed saved storage')
}

async function checkDropOnFailure(page, before) {
  const readDrop = await page.evaluate(async () => {
    const file = new File(['{}'], 'dropped.json', { type: 'application/json' })
    let read = false
    file.text = async () => {
      read = true
      return '{}'
    }
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(file)
    window.dispatchEvent(new DragEvent('drop', { dataTransfer, cancelable: true }))
    return read
  })
  assert.equal(readDrop, false, 'the failure screen read a dropped diagram')
  assert.equal(await savedText(page), before, 'dropping a file on the failure screen changed saved storage')
}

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
      const before = await beforeFault(page, url)
      let blocked = 0
      const checkerFile = /\/assets\/diagramReader-[^/]*\.js/
      await page.route(checkerFile, (route) => {
        blocked += 1
        return route.abort()
      })
      await page.goto(url)
      const alert = failureAlert(page)
      await alert.waitFor()
      assert(blocked > 0, 'the file that checks diagrams was never asked for, so nothing was tested')
      assert.equal(await savedText(page), before, 'the failed start changed saved storage')
      await checkHistoryOnFailure(page, before)
      await checkDropOnFailure(page, before)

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
  await checkStartupStylesheet(browser, url, storageState)
  await checkStartupCsp(browser, url, storageState)
  process.stdout.write('Startup: checker, stylesheet and CSP faults preserve storage and Reload recovers.\n')
}

async function checkStartupStylesheet(browser, url, storageState) {
  const context = await browser.newContext({ storageState })
  try {
    const page = await context.newPage()
    const before = await beforeFault(page, url)
    const stylesheet = /\/assets\/canvas-[^/]*\.css/
    let blocked = false
    await page.route(stylesheet, (route) => {
      blocked = true
      return route.abort()
    })
    await page.goto(url)
    const alert = failureAlert(page)
    await alert.or(openBlock(page)).waitFor()
    assert(blocked, 'the canvas stylesheet was never requested')
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
    assert.equal(await savedText(page), before, 'a missing canvas stylesheet changed saved storage')
    assert(await alert.isVisible(), 'the page started with the canvas stylesheet missing')
    await page.unroute(stylesheet)
    await alert.getByRole('button', { name: 'Reload' }).click()
    await openBlock(page).waitFor()
  } finally {
    await context.close()
  }
}

async function checkStartupCsp(browser, url, storageState) {
  const context = await browser.newContext({ storageState })
  try {
    const page = await context.newPage()
    const before = await beforeFault(page, url)
    let compileBlocked = false
    page.on('console', (message) => {
      if (message.text().includes('unsafe-eval')) compileBlocked = true
    })
    await page.route(url, async (route) => {
      const response = await route.fetch()
      await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': "script-src 'self' 'unsafe-inline'" } })
    })
    await page.goto(url)
    const alert = failureAlert(page)
    await alert.waitFor()
    assert(compileBlocked, 'the CSP did not prevent Ajv from compiling')
    const first = await savedText(page)
    const loaded = page.waitForEvent('load')
    await alert.getByRole('button', { name: 'Reload' }).click()
    await loaded
    await alert.waitFor()
    assert.equal(await savedText(page), before, 'retrying with Ajv compilation blocked changed saved storage')
    assert.equal(first, before, 'the first start with Ajv compilation blocked changed saved storage')
    await page.unroute(url)
    await alert.getByRole('button', { name: 'Reload' }).click()
    await openBlock(page).waitFor()
  } finally {
    await context.close()
  }
}
