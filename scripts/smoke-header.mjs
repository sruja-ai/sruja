import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { checkSwitcherDialogs } from './smoke-header-dialogs.mjs'

const LONG_NAME = 'Regional appointment booking and reminders platform, all sites'

/** What the bar of the Diagram view shows: its height, where each control stands, whether the diagram's name is cut, and whether the row is full. */
const readBar = (page) =>
  page.evaluate(() => {
    const bar = document.querySelector('.topbar')
    const controls = [...bar.querySelectorAll('button')]
      .filter((one) => one.offsetParent !== null)
      .map((one) => {
        const { left, right, top, bottom } = one.getBoundingClientRect()
        return { name: (one.getAttribute('aria-label') ?? one.innerText).trim().replace(/^Questions \d+$/, 'Questions'), left, right, top, bottom }
      })
    const name = bar.querySelector('.topbar__diagram-name')
    const line = bar.querySelector('.topbar__line-row')
    // What stands next after the line decides the room it has: the lens switch on a desk, the actions where there is no lens.
    const lens = bar.querySelector('.lens-switch')
    const neighbours = [lens, bar.querySelector('.topbar__actions')].filter(Boolean)
      .map((one) => one.getBoundingClientRect())
      .filter((box) => box.width > 0)
      .map((box) => box.left)
    const free = line === null || neighbours.length === 0 ? Infinity : Math.min(...neighbours) - line.getBoundingClientRect().right
    const full = free <= 24 && line.offsetWidth <= parseFloat(getComputedStyle(line).minWidth) + 1
    return { full, height: bar.offsetHeight, controls, name: name.textContent, nameWidth: name.clientWidth, cut: name.scrollWidth > name.clientWidth, switcher: bar.querySelector('.system-switcher__trigger') !== null }
  })

const checkFits = ({ controls }, width, at) => {
  for (const [index, one] of controls.entries()) {
    assert(one.left >= 0 && one.right <= width, `${at}: “${one.name}” stands outside the window`)
    for (const other of controls.slice(index + 1)) {
      const apart = one.right <= other.left + 1 || other.right <= one.left + 1 || one.bottom <= other.top + 1 || other.bottom <= one.top + 1
      assert(apart, `${at}: “${one.name}” and “${other.name}” overlap`)
    }
  }
}

/** Verify by behavior (not by name) that exactly one enabled control in `.topbar` opens the Library dialog, and that Escape restores focus to it. */
async function checkOneLibraryOpener(browser, url, query, at) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  try {
    await page.goto(url + query)
    await page.locator('.react-flow__node').first().waitFor()
    const enabledCount = await page.evaluate(() => [...document.querySelectorAll('.topbar button')].filter((one) => one.offsetParent !== null && !one.disabled).length)
    const openers = []
    for (let index = 0; index < enabledCount; index++) {
      await page.goto(url + query)
      await page.locator('.react-flow__node').first().waitFor()
      const info = await page.evaluate((targetIndex) => {
        const buttons = [...document.querySelectorAll('.topbar button')].filter((one) => one.offsetParent !== null && !one.disabled)
        const button = buttons[targetIndex]
        button.focus()
        return { name: (button.getAttribute('aria-label') ?? button.innerText).trim(), isHome: button.matches('.topbar__home') }
      }, index)
      await page.keyboard.press('Enter')
      await page.waitForTimeout(150)
      const libraryDialog = page.getByRole('dialog', { name: 'Library' })
      if (await libraryDialog.isVisible()) {
        openers.push(info)
        await page.keyboard.press('Escape')
        await libraryDialog.waitFor({ state: 'detached' })
        assert(
          await page.waitForFunction(() => document.activeElement?.matches('.topbar__home'), null, { timeout: 2000 }).then(() => true, () => false),
          `${at}: Escape from Library did not return focus to the brand button`,
        )
      }
    }
    assert.equal(openers.length, 1, `${at}: expected exactly 1 control opening Library, found ${openers.length} (${openers.map((one) => one.name).join(', ')})`)
    assert(openers[0].isHome, `${at}: expected .topbar__home to be the Library opener, got “${openers[0].name}”`)
  } finally {
    await context.close()
  }
}

/** The bar on a desktop is one row that names a system once and its diagram whole, and the Tidy dialog can be left by a button. */
export async function checkHeader(browser, url) {
  let saved = ''
  for (const width of [1600, 1440, 1366, 1280, 1180, 980]) {
    for (const [what, query] of [['a root', '?example=orders'], ['a root with a long name', ''], ['an inner diagram', '?example=payments-platform&d=pay-components']]) {
      const at = `${width}px, ${what}`
      const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' })
      if (query === '') await context.addInitScript((value) => localStorage.setItem('sruja', value), saved)
      const page = await context.newPage()
      page.setDefaultTimeout(10000)
      try {
        await page.goto(url + query)
        await page.locator('.react-flow__node').first().waitFor()
        await page.locator('.topbar__diagram-name').waitFor()
        const bar = await readBar(page)
        checkFits(bar, width, at)
        assert.equal(bar.height, 56, `${at}: the bar is ${bar.height}px tall`)
        assert.equal(bar.switcher, what === 'an inner diagram', `${at}: the switcher in front of the name`)
        assert(!bar.cut || bar.nameWidth >= 70, `${at}: only ${bar.nameWidth}px of “${bar.name}” shows`)
        if (width >= 1180) {
          const middles = new Set(bar.controls.map(({ top, bottom }) => Math.round((top + bottom) / 2)))
          assert.equal(middles.size, 1, `${at}: the controls stand on ${middles.size} lines`)
          // Fonts differ in width between systems, so below 1440 the long name may be cut, but only once the row has nothing left to give.
          const mayBeCut = what === 'an inner diagram' || (what === 'a root with a long name' && width < 1440 && bar.full)
          assert(!bar.cut || mayBeCut, `${at}: “${bar.name}” is cut`)
        }

        if (query === '?example=orders') {
          await page.waitForFunction(() => localStorage.getItem('sruja')?.includes('Orders system example'))
          saved = (await page.evaluate(() => localStorage.getItem('sruja'))).replaceAll('Orders system example', LONG_NAME)
        }
        if (width === 1440 && what === 'a root') {
          assert(!bar.controls.some((one) => one.name === 'Open the diagram above'), `${at}: Up has no destination at the root`)
          await checkOneLibraryOpener(browser, url, query, at)
        }
        if (width === 1440 && what === 'an inner diagram') {
          await checkOneLibraryOpener(browser, url, query, at)
          // The keyboard meets the controls in the order they are seen, from the diagrams toggle at the head of the bar.
          const met = []
          await page.locator('#diagrams-toggle').focus()
          for (const { left } of bar.controls) {
            met.push(await page.evaluate(() => document.activeElement.getBoundingClientRect().left))
            assert(Math.abs(met.at(-1) - left) < 1, `${at}: Tab does not follow the order on show`)
            await page.keyboard.press('Tab')
          }
        }
      } finally {
        await context.close()
      }
    }
  }
  await checkRenameToDiagramName(browser, url, saved)
  await checkSwitcherDialogs(browser, url, saved)
  await checkPhoneRow(browser, url)
  await checkPhoneEditing(browser, url)
  await checkTidyCancel(browser, url)
  console.log('Header: one row that names the system once and the diagram whole on a desktop, nothing overlaps from 980 to 1440 or at 390, a rename that takes the switcher away keeps the focus in the bar, and Tidy can be cancelled.')
}

/** A root named unlike its system shows the switcher. Renaming the system to the diagram's name takes it away, and the focus goes to the name. */
async function checkRenameToDiagramName(browser, url, saved) {
  const kept = JSON.parse(saved)
  for (const system of Object.values(kept.systems)) system.name = 'Order handling'
  for (const width of [1440, 980]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' })
    await context.addInitScript((value) => localStorage.setItem('sruja', value), JSON.stringify(kept))
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    try {
      await page.goto(url)
      await page.locator('.react-flow__node').first().waitFor()
      const switcher = page.locator('.topbar .system-switcher__trigger')
      await switcher.press('Enter')
      await page.getByRole('menuitem', { name: 'Rename system' }).press('Enter')
      await page.locator('#system-rename-name').fill(LONG_NAME)
      await page.keyboard.press('Enter')
      await switcher.waitFor({ state: 'detached' })
      const holds = (selector) => page.waitForFunction((one) => document.activeElement?.matches(one), selector, { timeout: 2000 }).then(() => true, () => false)
      assert(await holds('.topbar__home'), `${width}px: renaming the system to its diagram's name lost the focus`)
      await page.keyboard.press('Tab')
      assert(await holds('.topbar__line-icon'), `${width}px: Tab from the Library button does not go to the link button beside the status`)
      await page.keyboard.press('Shift+Tab')
      assert(await holds('.topbar__home'), `${width}px: Shift+Tab does not go back to the Library button`)
    } finally {
      await context.close()
    }
  }
}

/** On a phone the bar's controls stay on one row, inside the window. */
async function checkPhoneRow(browser, url) {
  for (const [what, query] of [['a root', '?example=orders'], ['an inner diagram', '?example=payments-platform&d=pay-components']]) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' })
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    try {
      await page.goto(url + query)
      // A root example opens as the system overview on a phone (#932); an inner diagram named by the link keeps the drawing.
      await page.locator('.ovpage, .ovpage-loading, .react-flow__node').first().waitFor()
      if ((await page.locator('.ovpage, .ovpage-loading').count()) > 0) {
        await page.getByRole('button', { name: /Resume diagram/ }).click()
        await page.locator('.ovpage').waitFor({ state: 'detached' })
      }
      await page.locator('.react-flow__node').first().waitFor()
      const bar = await readBar(page)
      const at = `390px, ${what}`
      checkFits(bar, 390, at)
      // The lens switch (About, Questions, Changes) stands as its own extra row on a phone; the bar's own controls stay on one line.
      const lens = bar.controls.filter(({ name }) => ['All systems', 'About', 'Questions', 'Changes'].includes(name))
      const others = bar.controls.filter(({ name }) => !['All systems', 'About', 'Questions', 'Changes'].includes(name))
      assert.equal(lens.length, 4, `${at}: the lens switch does not hold All systems and its three lenses`)
      const lensMiddles = new Set(lens.map(({ top, bottom }) => Math.round((top + bottom) / 2)))
      assert.equal(lensMiddles.size, 1, `${at}: the lens switch stands on ${lensMiddles.size} lines`)
      const middles = new Set(others.map(({ top, bottom }) => Math.round((top + bottom) / 2)))
      assert.equal(middles.size, 1, `${at}: the bar's controls stand on ${middles.size} lines`)
    } finally {
      await context.close()
    }
  }
}

/** Drawing on a phone gives the bar a second row and no third: the name stays first, and nothing overlaps, at the top or inside a system. */
async function checkPhoneEditing(browser, url) {
  for (const width of [320, 360, 390, 430]) {
    for (const [what, query] of [['a first block', ''], ['an inner diagram', '?example=payments-platform&d=pay-components']]) {
      const at = `${width}px, drawing in ${what}`
      const context = await browser.newContext({ viewport: { width, height: 844 }, hasTouch: true, reducedMotion: 'reduce' })
      const page = await context.newPage()
      page.setDefaultTimeout(10000)
      try {
        await page.goto(url + query)
        const local = query === '' && (width === 320 || width === 390)
        if (local) await checkStorageCue(page, at)
        if (query === '') {
          await page.locator('#empty-add-block').tap()
          await page.locator('#quick-add-name').fill('Orders')
          await page.locator('.quick-add__controls .button--primary').tap()
        } else {
          await page.getByRole('button', { name: 'More', exact: true }).tap()
          await page.getByRole('button', { name: 'Edit diagram' }).tap()
        }
        await page.locator('.react-flow__node').first().waitFor()
        await page.getByRole('button', { name: 'Undo', exact: true }).waitFor()
        const bar = await readBar(page)
        const kept = await page.locator('.topbar__line').evaluate((line) => {
          const { left, right, top, bottom } = line.getBoundingClientRect()
          return { name: line.textContent, left, right, top, bottom }
        })
        checkFits({ controls: [...bar.controls, kept] }, width, at)
        assert(kept.right - kept.left >= 60, `${at}: “${kept.name}” has no room to be read`)
        // The lens switch keeps its own row on a phone; the bar's own controls keep to two.
        const lens = bar.controls.filter(({ name }) => ['All systems', 'About', 'Questions', 'Changes'].includes(name))
        const others = bar.controls.filter(({ name }) => !['All systems', 'About', 'Questions', 'Changes'].includes(name))
        const lensRows = new Set(lens.map(({ top }) => Math.round(top)))
        assert.equal(lensRows.size, 1, `${at}: the lens switch stands on ${lensRows.size} rows`)
        const rows = new Set(others.map(({ top }) => Math.round(top)))
        assert.equal(rows.size, 2, `${at}: the bar's controls stand on ${rows.size} rows`)
        assert.match(bar.controls[0].name, /^(Show|Hide) diagrams$/, `${at}: the bar does not start with the diagrams toggle`)
        assert.match(bar.controls[1].name, /^Library/, `${at}: the bar does not hold the name next to it`)
        for (const name of ['Undo', 'Redo', 'Review panel', 'More']) assert(bar.controls.some((one) => one.name === name), `${at}: ${name} is missing`)
        assert.equal(await page.getByRole('button', { name: 'Open the diagram above' }).count(), query === '' ? 0 : 1, `${at}: the way up`)
        if (local) {
          await checkStorageCue(page, at)
          await page.reload()
          await page.locator('.react-flow__node').first().waitFor()
          await checkStorageCue(page, at)
          await page.getByRole('button', { name: /^Library/ }).tap()
          const library = page.getByRole('dialog', { name: 'Library' })
          await library.getByText('Only in this browser', { exact: true }).first().waitFor()
          const [file] = await Promise.all([page.waitForEvent('download'), library.getByRole('button', { name: 'Back up this diagram' }).tap()])
          const diagram = JSON.parse(await readFile(await file.path(), 'utf8'))
          assert.equal(diagram.nodes[0].type, 'unclassified', at)
          assert.equal(diagram.nodes[0].name, 'Orders', at)
        }
      } finally {
        await context.close()
      }
    }
  }
}

async function checkStorageCue(page, at) {
  const cue = page.locator('.topbar').getByText('Browser only', { exact: true })
  await cue.waitFor()
  assert(await cue.evaluate((element) => element.scrollWidth <= element.clientWidth), at + ': storage cue clipped')
}

async function checkTidyCancel(browser, url) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  try {
    await page.goto(`${url}?example=orders`)
    await page.locator('.react-flow__node').first().waitFor()
    const places = () => page.locator('.react-flow__node').evaluateAll((nodes) => nodes.map((node) => node.style.transform))
    const before = await places()
    // Opened with the keys, so the focus is given back to where it came from.
    await page.getByRole('button', { name: 'More', exact: true }).press('Enter')
    await page.locator('.more__row').filter({ hasText: 'Tidy' }).first().press('Enter')
    const dialog = page.getByRole('dialog', { name: 'Tidy diagram' })
    await dialog.getByRole('button', { name: 'Cancel' }).press('Enter')
    await dialog.waitFor({ state: 'detached' })
    assert.deepEqual(await places(), before, 'Cancel moved a block')
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'More', 'Cancel did not give the focus back')
  } finally {
    await context.close()
  }
}
