import assert from 'node:assert/strict'

/** A diagram file with `count` custom block types, whose one block uses the last of them. */
const fileWith = (count) => ({
  name: `archive-${count}.json`,
  mimeType: 'application/json',
  buffer: Buffer.from(
    JSON.stringify({
      version: 1,
      nodes: [{ id: 'own1', type: `own${count}`, name: 'Cold archive' }],
      edges: [],
      blocks: Array.from({ length: count }, (_, at) => ({ type: `own${at + 1}`, label: `Own ${at + 1}`, extends: 'database', category: 'Data', colour: '#4F6BED' })),
    }),
  ),
})

/** A file with more than twenty block types is refused whole, by keyboard on a desktop and by touch on a phone; a corrected copy then opens and survives a reload. */
export async function checkBlockLimit(browser, url) {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const at = `${width}px`
    const phone = width === 390
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: phone, reducedMotion: 'reduce' })
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    try {
      await page.goto(`${url}?example=orders`)
      await page.locator('.react-flow__node').nth(6).waitFor()
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('sruja') ?? '{}').diagrams?.some((diagram) => diagram.model.nodes.length === 7))
      const saved = () => page.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem('sruja')).diagrams))
      const act = (control) => (phone ? control.tap() : control.press('Enter'))
      const library = page.locator('.topbar__home, .topbar__diagram[aria-haspopup="dialog"]')
      const choose = async (file) => {
        await act(library)
        await page.locator('#diagram-file').setInputFiles(file)
        await page.getByRole('dialog').waitFor({ state: 'detached' })
      }

      const before = await saved()
      await choose(fileWith(21))
      const message = page.locator('.toast.is-error')
      await message.waitFor()
      const said = await message.innerText()
      for (const words of ['Nothing was changed', '21 custom block types', '20 at most', 'Own 21 (own21), used by 1 block', 'Keep this file', 'open the copy']) assert(said.includes(words), `${at}: “${words}” is not said, in ${said}`)
      assert.equal(await saved(), before, `${at}: the refused file changed what is saved`)
      assert.equal(await page.locator('.react-flow__node').count(), 7, `${at}: the refused file changed the drawing`)

      await act(message.getByRole('button', { name: 'Dismiss this message' }))
      await message.waitFor({ state: 'detached' })
      assert(await library.evaluate((button) => button === document.activeElement), `${at}: the focus did not go back to the Library button`)

      await choose(fileWith(20))
      await page.waitForFunction(() => document.querySelectorAll('.react-flow__node').length === 1)
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('sruja')).diagrams.some((diagram) => diagram.model.blocks?.length === 20))
      await page.reload()
      await page.getByRole('group', { name: /^Cold archive, Own 20/ }).waitFor()
    } finally {
      await context.close()
    }
  }
}
