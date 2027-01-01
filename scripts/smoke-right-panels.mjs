import assert from 'node:assert/strict'

async function checkToolbar(page) {
  const covered = await page.evaluate(() => {
    const names = ['Undo', 'Redo', 'Share a link to here…', 'Review panel', 'More']
    return names.filter(name => {
      const button = document.querySelector(`.topbar button[aria-label="${name}"]`)
      if (!button) return true
      const r = button.getBoundingClientRect()
      return !button.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
    })
  })
  assert.deepEqual(covered, [], 'all editor actions should remain within reach')
}

async function checkPanels(page, url, phone) {
  const activate = el => phone ? el.tap() : el.press('Enter')
  const button = name => page.getByRole('button', { name, exact: true })
  const review = button('Review panel')
  const more = button('More')
  const drawing = page.locator('#drawing-toggle')
  const inspector = page.locator('#inspector-panel')
  const chat = page.locator('dialog.drawing-chat[open]')
  const ai = page.locator('dialog.assistant[open]')
  const ask = async () => {
    await activate(more)
    await activate(page.getByRole('button', { name: /^(Ask AI|Resume AI)/ }))
    await ai.waitFor()
  }
  const escape = async (panel, opener) => {
    await page.keyboard.press('Escape')
    await panel.waitFor({ state: 'hidden' })
    await page.waitForFunction(el => el === document.activeElement, await opener.elementHandle())
  }
  const onlyChat = async panel => {
    await panel.waitFor()
    assert.equal(await inspector.isVisible(), false, 'chat and Review must not compete for space')
    assert.equal(await page.locator('dialog[open]').count(), 1)
    await panel.getByRole('button', { name: 'Minimize' }).waitFor()
    if (!phone) await checkToolbar(page)
  }

  await page.addInitScript(() => localStorage.setItem('sruja:tips', 'put away'))
  await page.goto(url + '?example=orders')
  await page.locator('.ovpage, .react-flow__node').first().waitFor()
  if (await page.locator('.ovpage').count()) await activate(page.getByRole('button', { name: /Resume diagram/ }))
  await page.locator('.react-flow__node').first().waitFor()
  if (phone && !await drawing.isVisible()) {
    await activate(more)
    await activate(page.getByRole('button', { name: /Edit diagram/ }))
  }
  if (!await inspector.isVisible()) await activate(review)
  await page.waitForFunction(() => {
    const el = document.getElementById('inspector-panel')
    return el && el.scrollHeight > el.clientHeight + 160
  })
  await checkToolbar(page)
  await inspector.evaluate(el => { el.scrollTop = 160 })
  const scroll = await inspector.evaluate(el => el.scrollTop)
  assert(scroll > 0, 'the example needs enough questions to scroll')

  await activate(drawing)
  await onlyChat(chat)
  await chat.locator('textarea').fill('Unsent change')
  // Phones use a modal. On a desktop the toolbar can switch panels directly.
  if (phone) await escape(chat, drawing)
  if (!await inspector.isVisible()) await activate(review)
  await inspector.waitFor()
  assert.equal(await chat.isVisible(), false)
  assert.equal(await inspector.evaluate(el => el.scrollTop), scroll, 'Review should keep its place')

  await ask()
  await onlyChat(ai)
  await ai.locator('textarea').first().fill('Unsent question')
  if (phone) await escape(ai, more)
  await activate(drawing)
  await onlyChat(chat)
  assert.equal(await chat.locator('textarea').inputValue(), 'Unsent change')
  if (phone) await activate(chat.getByRole('button', { name: 'Minimize' }))
  await ask()
  await onlyChat(ai)
  assert.equal(await ai.locator('textarea').first().inputValue(), 'Unsent question')
  await escape(ai, more)
  await checkToolbar(page)
  if (!await inspector.isVisible()) await activate(review)
  if (phone) {
    await activate(button('Close review panel'))
    await inspector.waitFor({ state: 'hidden' })
  } else {
    await page.locator('.inspector [role="tab"]:focus').waitFor()
    await escape(inspector, review)
  }
  // The phone dialog first focuses its heading. Escape there must not also clear the canvas selection.
  const block = page.locator('.react-flow__node').first()
  if (phone) await block.tap()
  else await block.click()
  const selected = page.locator('.react-flow__node.selected')
  await selected.waitFor()
  const id = await selected.getAttribute('data-id')
  await activate(drawing)
  await chat.waitFor()
  await escape(chat, drawing)
  assert.equal(await selected.count(), 1, 'closing Drawing chat must keep the selection')
  assert.equal(await selected.getAttribute('data-id'), id)
}

export async function checkRightPanels(browser, url) {
  for (const [width, height] of [[1440, 900], [1280, 720], [390, 844]]) {
    const phone = width < 600
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: phone, reducedMotion: 'reduce' })
    try {
      await checkPanels(page, url, phone)
    } finally {
      await page.close()
    }
  }
}
