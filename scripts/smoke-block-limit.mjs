import assert from 'node:assert/strict'
import { resumeIfLanded } from './smoke-landing.mjs'

/** The text of a diagram with `count` custom block types, whose one block uses the last of them, and one entry that is not a block type. */
const textWith = (count) =>
  JSON.stringify({
    version: 1,
    nodes: [{ id: 'own1', type: `own${count}`, name: 'Cold archive' }],
    edges: [],
    blocks: [...Array.from({ length: count }, (_, at) => ({ type: `own${at + 1}`, label: `Own ${at + 1}`, extends: 'database', category: 'Data', colour: '#4F6BED' })), ...(count > 20 ? [{ type: 'noLabel' }] : [])],
  })

/** Stands in for the file pickers of Chrome and Edge, which a test cannot press: the files are kept on the page, with how often each is written. */
function standInPickers(files) {
  window.testFiles = Object.fromEntries(Object.entries(files).map(([name, text]) => [name, { text, writes: 0 }]))
  const handleOf = (name) => ({
    name,
    getFile: async () => new File([window.testFiles[name].text], name, { lastModified: window.testFiles[name].writes }),
    createWritable: async () => ({
      write: async (text) => {
        window.testFiles[name].text = text
        window.testFiles[name].writes += 1
      },
      close: async () => undefined,
    }),
  })
  window.showOpenFilePicker = async () => [handleOf(window.testPick)]
  window.showSaveFilePicker = async () => Promise.reject(new DOMException('', 'AbortError'))
}

/** Takes the file pickers away, as in Firefox and Safari, so that a file is read in and not linked. */
function withoutPickers() {
  delete window.showOpenFilePicker
  delete window.showSaveFilePicker
}

/** A file with more than twenty block types is refused whole, both opened and read in; a corrected copy then opens and survives a reload. */
async function checkWay(browser, url, { width, height, linked }) {
  const at = `${width}px, ${linked ? 'opened from the computer' : 'read in'}`
  const phone = width === 390
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: phone, reducedMotion: 'reduce' })
  const files = { 'work.json': JSON.stringify({ version: 1, nodes: [1, 2].map((one) => ({ id: `svc${one}`, type: 'service', name: `Work ${one}` })), edges: [] }), ...Object.fromEntries([20, 21, 27].map((count) => [`archive-${count}.json`, textWith(count)])) }
  if (linked) await context.addInitScript(standInPickers, files)
  else await context.addInitScript(withoutPickers)
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  try {
    await page.goto(`${url}?example=orders`)
    await resumeIfLanded(page)
    await page.locator('.react-flow__node').nth(6).waitFor()
    const act = (control) => (phone ? control.tap() : control.press('Enter'))
    const library = page.locator('.topbar__home, .topbar__diagram[aria-haspopup="dialog"]')
    const choose = async (name) => {
      await act(library)
      if (linked) {
        await page.evaluate((pick) => (window.testPick = pick), name)
        await act(page.getByRole('button', { name: 'Open a file…' }))
      } else await page.locator('#diagram-file').setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(files[name]) })
      await page.getByRole('dialog').waitFor({ state: 'detached' })
    }
    const drawn = (count) => page.waitForFunction((expected) => document.querySelectorAll('.react-flow__node').length === expected, count)
    const saved = () => page.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem('sruja')).diagrams))
    const savedWith = (count) => page.waitForFunction((expected) => {
      const kept = JSON.parse(localStorage.getItem('sruja') ?? '{}')
      return kept.diagrams?.find((diagram) => diagram.id === kept.open)?.model.nodes.length === expected
    }, count)

    await choose('work.json')
    await drawn(2)
    await savedWith(2)
    // The view is fitted and the blocks measured once the file is on screen, and that is saved a moment later.
    await page.waitForFunction(() => {
      const kept = JSON.parse(localStorage.getItem('sruja'))
      const { viewport, model } = kept.diagrams.find((diagram) => diagram.id === kept.open)
      const { x, y } = new DOMMatrix(getComputedStyle(document.querySelector('.react-flow__viewport')).transform).transformPoint()
      return Math.abs(viewport.x - x) < 1 && Math.abs(viewport.y - y) < 1 && viewport.x !== 0 && Object.values(model.layout).every((box) => box.h === document.querySelector('.react-flow__node').offsetHeight)
    })
    const message = page.locator('.toast.is-error')
    for (const count of [21, 27]) {
      const before = await saved()
      await choose(`archive-${count}.json`)
      await message.waitFor()
      const said = await message.innerText()
      const over = Array.from({ length: count - 20 }, (_, one) => `Own ${one + 21} (own${one + 21}), ${one + 21 === count ? 'used by 1 block' : 'not used'}`)
      for (const words of ['Nothing was changed', `${count} custom block types`, '20 at most', ...over, `blocks[${count}]: "noLabel"`, 'Keep this file', 'open the copy']) assert(said.includes(words), `${at}: “${words}” is not said, in ${said}`)
      // A long message scrolls, and its end can be reached with the keys too.
      const detail = message.getByRole('group', { name: 'What went wrong' })
      if (!phone) {
        await detail.focus()
        // Firefox scrolls nothing for a key that comes before the message has been drawn, which no person is quick enough to press.
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
        await page.keyboard.press('End')
        await page.waitForFunction((box) => box.scrollTop + box.clientHeight >= box.scrollHeight - 1, await detail.elementHandle())
      }
      assert.equal(await saved(), before, `${at}: the refused file changed what is saved`)
      assert.equal(await page.locator('.react-flow__node').count(), 2, `${at}: the refused file changed the drawing`)

      await act(message.getByRole('button', { name: 'Dismiss this message' }))
      await message.waitFor({ state: 'detached' })
      assert(await library.evaluate((button) => button === document.activeElement), `${at}: the focus did not go back to the Library button`)
    }

    if (linked) {
      await page.keyboard.press('ControlOrMeta+s')
      await page.waitForFunction(() => window.testFiles['work.json'].writes === 1)
      for (const count of [21, 27]) assert.deepEqual(await page.evaluate((name) => window.testFiles[name], `archive-${count}.json`), { text: files[`archive-${count}.json`], writes: 0 }, `${at}: a save wrote to a refused file`)
    }

    await choose('archive-20.json')
    await drawn(1)
    await savedWith(1)
    await page.reload()
    await page.getByRole('group', { name: /^Cold archive, Own 20/ }).waitFor()
    const kept = await page.evaluate(() => {
      const all = JSON.parse(localStorage.getItem('sruja'))
      return all.diagrams.find((diagram) => diagram.id === all.open).model.blocks.length
    })
    assert.equal(kept, 20, `${at}: the types kept after a reload`)
  } finally {
    await context.close()
  }
}

/** Runs the check by keyboard on a desktop and by touch on a phone, each with and without a link to the file. */
export async function checkBlockLimit(browser, url) {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    for (const linked of [true, false]) await checkWay(browser, url, { width, height, linked })
  }
}
