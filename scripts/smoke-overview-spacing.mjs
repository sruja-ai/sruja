import assert from 'node:assert/strict'

const LONG_NAME = 'Regional appointment booking and reminders platform for every hospital'

/** The space around the Overview's words: the line shown while it loads, the texts of the context's boxes, and the hint under them. */
export async function checkOverviewSpacing(browser, url) {
  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    const at = `${viewport.width}×${viewport.height}`
    const context = await browser.newContext({ viewport, reducedMotion: 'reduce' })
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    try {
      await page.goto(`${url}?example=orders`)
      await page.locator('.react-flow__node').first().waitFor()
      await page.waitForFunction(() => localStorage.getItem('sruja')?.includes('Email provider'))
      const saved = (await page.evaluate(() => localStorage.getItem('sruja'))).replaceAll('Email provider', LONG_NAME)
      await context.close()

      // The page's own code is held back, so the line that stands in for it can be measured.
      const slow = await browser.newContext({ viewport, reducedMotion: 'reduce' })
      try {
        await slow.addInitScript((value) => localStorage.setItem('sruja', value), saved)
        const overview = await slow.newPage()
        overview.setDefaultTimeout(10000)
        let release = () => {}
        const held = new Promise((resolve) => (release = resolve))
        await overview.route(/SystemOverview[^/]*\.js/, async (route) => {
          await held
          await route.continue()
        })
        await overview.goto(url)
        await overview.locator('.react-flow__node').first().waitFor()
        await overview.getByRole('button', { name: /^(System overview|Overview)$/ }).first().click()
        const loading = overview.getByText('Opening the overview…')
        await loading.waitFor()
        const waiting = await loading.boundingBox()
        release()
        const title = overview.locator('.ovpage__name')
        await title.waitFor()
        await overview.locator('.overview-map__box').first().waitFor()
        const heading = await title.boundingBox()
        assert(waiting.x >= 16, `${at}: the loading line stands ${waiting.x}px from the edge`)
        assert(Math.abs(waiting.x - heading.x) < 1, `${at}: the loading line starts at ${waiting.x}px, the page at ${heading.x}px`)
        assert(Math.abs(waiting.y - heading.y) < 16, `${at}: the loading line is at ${waiting.y}px, the page's first line at ${heading.y}px`)

        const boxes = await overview.locator('.overview-map__group').evaluateAll((groups) =>
          groups.map((group) => {
            const rect = (selector) => group.querySelector(selector).getBoundingClientRect()
            const [box, name, role] = [rect('.overview-map__box'), rect('.overview-map__name'), rect('.overview-map__role')]
            const sides = [name, role].map((text) => Math.min(text.left - box.left, box.right - text.right, text.top - box.top, box.bottom - text.bottom))
            return { said: group.getAttribute('aria-label'), clear: Math.min(...sides), between: role.top - name.bottom }
          }),
        )
        assert(boxes.some(({ said }) => said.startsWith(LONG_NAME)), `${at}: the long name is not drawn`)
        for (const { said, clear, between } of boxes) {
          assert(clear >= 6, `${at}: “${said}” has ${clear}px clear inside its box`)
          assert(between >= 0, `${at}: the two texts of “${said}” overlap by ${-between}px`)
        }

        const empty = await overview.locator('.overview-map__details').evaluate((hint) => {
          const words = document.createRange()
          words.selectNodeContents(hint)
          return hint.getBoundingClientRect().height - words.getBoundingClientRect().height
        })
        assert(empty < 6, `${at}: ${empty}px stand empty under the hint`)
        console.log(`Overview at ${at}: the loading line starts where the page does, and every box keeps its words clear of its edges.`)
      } finally {
        await slow.close()
      }
    } finally {
      await context.close()
    }
  }
}
