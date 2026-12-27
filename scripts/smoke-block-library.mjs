import assert from 'node:assert/strict'
import { resumeIfLanded } from './smoke-landing.mjs'
import { readFile } from 'node:fs/promises'

const type = (id, label, instances) => ({ type: id, label, colour: '#4F6BED', category: 'Acme', extends: 'service', defaults: { instances } })
const library = (version, blocks) => ({ schemaVersion: 1, id: 'acme.platform', name: 'Acme platform', version, maintainer: 'Platform team', blocks })
const FIRST = library('1.0.0', [type('acmeLedger', 'Ledger', 2)])
const SECOND = library('1.1.0', [type('acmeLedger', 'Ledger service', 3), type('acmeRisk', 'Risk check', 1)])

const asFile = (value) => ({ name: 'library.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(value)) })

/** The block types saved with the open diagram, and where they came from. */
const savedTypes = (page) => page.evaluate(() => {
  const kept = JSON.parse(localStorage.getItem('sruja'))
  const { blocks = [], blockSources = {} } = kept.diagrams.find((diagram) => diagram.id === kept.open).model
  return { labels: blocks.map((entry) => entry.label), versions: Object.values(blockSources).map((source) => source.version) }
})

/** Adds a library to a diagram, updates it, undoes the update, and saves the types, by keyboard at desktop width and by touch on a phone. */
export async function checkBlockLibrary(browser, url) {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const phone = width === 390
    const at = `block library at ${width}px`
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: phone, acceptDownloads: true })
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    const act = (control) => (phone ? control.tap() : control.press('Enter'))
    const dialog = page.getByRole('dialog', { name: 'Custom blocks' })
    const picker = dialog.getByLabel('Add from a library file')
    const openSheet = async () => {
      await act(page.getByRole('button', { name: /^More/ }).first())
      const row = page.getByText('Custom blocks', { exact: true })
      if (!(await row.isVisible())) await act(page.getByRole('button', { name: /^Advanced/ }))
      await row.click()
      await dialog.waitFor()
    }
    const saved = async (expected, step) => {
      await page.waitForFunction((labels) => {
        const kept = JSON.parse(localStorage.getItem('sruja') ?? 'null')
        const model = kept?.diagrams.find((diagram) => diagram.id === kept.open)?.model
        return JSON.stringify((model?.blocks ?? []).map((entry) => entry.label)) === JSON.stringify(labels)
      }, expected.labels).catch(() => {})
      assert.deepEqual(await savedTypes(page), expected, `${at}: ${step}`)
    }

    try {
      await page.goto(`${url}?example=orders`)
      await resumeIfLanded(page)
      await openSheet()

      await picker.setInputFiles(asFile({ ...FIRST, schemaVersion: 9 }))
      await dialog.getByRole('alert').getByText('schemaVersion: is 9', { exact: false }).waitFor()

      await picker.setInputFiles(asFile(FIRST))
      const heading = dialog.getByRole('heading', { name: 'Acme platform 1.0.0' })
      await heading.waitFor()
      assert.equal(await dialog.getByRole('alert').count(), 0, `${at}: the earlier problem is still shown`)
      assert(await heading.evaluate((element) => element === document.activeElement), `${at}: the preview did not take the focus`)
      await act(dialog.getByRole('button', { name: 'Add to the diagram' }))
      assert(await picker.evaluate((element) => element === document.activeElement), `${at}: the focus did not go back to the file field`)
      await saved({ labels: ['Ledger'], versions: ['1.0.0'] }, 'the types were not added')

      await picker.setInputFiles(asFile(SECOND))
      await dialog.getByText('name: Ledger → Ledger service; default of instances: 2 → 3', { exact: false }).waitFor()
      await dialog.getByText('New: Risk check').waitFor()
      const spill = await dialog.getByRole('region', { name: 'Block library' }).evaluate((element) => element.scrollWidth - element.clientWidth)
      assert(spill <= 0, `${at}: the library section is ${spill}px too wide`)
      await act(dialog.getByRole('button', { name: 'Update the diagram' }))
      await saved({ labels: ['Ledger service', 'Risk check'], versions: ['1.1.0', '1.1.0'] }, 'the types were not updated')

      await act(dialog.getByRole('button', { name: 'Save these types as a library' }))
      const download = page.waitForEvent('download')
      await act(dialog.getByRole('button', { name: 'Download library' }))
      const file = JSON.parse(await readFile(await (await download).path(), 'utf8'))
      assert.deepEqual(file, { schemaVersion: 1, id: SECOND.id, name: SECOND.name, version: SECOND.version, blocks: SECOND.blocks }, `${at}: the saved library is different`)

      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
      if (phone) await page.getByRole('button', { name: 'Undo' }).last().tap()
      else await page.keyboard.press('ControlOrMeta+z')
      await saved({ labels: ['Ledger'], versions: ['1.0.0'] }, 'one undo did not take the update back')
      await page.reload()
      await page.locator('.react-flow__node').first().waitFor()
      await saved({ labels: ['Ledger'], versions: ['1.0.0'] }, 'the types did not survive a reload')
    } finally {
      await context.close()
    }
  }
}
