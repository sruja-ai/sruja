import assert from 'node:assert/strict'
import { resumeIfLanded } from './smoke-landing.mjs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const folder = fileURLToPath(new URL('../examples/project-links', import.meta.url))
const jsonFile = (name, value) => ({ name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(value)) })

/** Walk a real folder without importing it into the current editor. */
export async function checkProjectLinks(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1024, height: 700 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(7000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const button = name => page.getByRole('button', { name, exact: true })
  const library = page.getByRole('button', { name: /^Sruja — Library/ })
  const rows = page.locator('.library__name')
  try {
    await page.goto(url + '?example=orders')
    await page.locator('.react-flow__node').first().waitFor()
    await library.click()
    const original = await rows.allTextContents()
    await button('Browse a project…').click()
    const dialog = page.getByRole('dialog', { name: 'Local project', exact: true })
    // The overview remains usable with a missing target. Reselect the full folder to repair it.
    await dialog.locator('input[name="project-files"]').setInputFiles(join(folder, 'system.json'))
    await button('Open Payments').click()
    await button('Retry').click()
    await button('Retry').waitFor()
    assert(await button('Retry').evaluate(element => element === document.activeElement), 'a failed Retry lost focus to the dialog')
    assert.match(await dialog.getByRole('alert').innerText(), /services\/payments.json/)
    assert(await button('Select Payments').isVisible())
    await dialog.locator('input[webkitdirectory]').setInputFiles(folder)
    await button('system.json').click()
    await button('Zoom in').click()
    await button('Select Payments').click()
    // Force overflow even for the small fixture. A transient read error should leave this view intact.
    const canvas = dialog.getByRole('region', { name: 'Project diagram' })
    await page.addStyleTag({ content: '.project__canvas { max-width: 190px; }' })
    const offset = await canvas.evaluate(view => {
      view.scrollLeft = 25
      return view.scrollLeft
    })
    assert(offset > 0)
    await page.evaluate(() => {
      const read = File.prototype.arrayBuffer
      File.prototype.arrayBuffer = async function () {
        if (this.name !== 'payments.json') return read.call(this)
        File.prototype.arrayBuffer = read
        throw new Error('Temporary read error')
      }
    })
    await page.keyboard.press('o')
    await button('Retry').waitFor()
    assert.match(await dialog.getByRole('alert').innerText(), /Could not read/)
    await button('Retry').click()
    await button('Select Card processor').waitFor()
    await button('Back').click()
    assert.equal(await button('Select Payments').getAttribute('aria-pressed'), 'true')
    assert.match(await dialog.innerText(), /125%/)
    assert.equal(await canvas.evaluate(view => view.scrollLeft), offset)
    assert(await button('Select Payments').evaluate(element => element === document.activeElement), 'Back to the overview lost focus to the canvas')
    // Both teams use the same ledger. Back must restore the branch the reader came from.
    for (const [service, caller] of [['Payments', 'Card processor'], ['Orders', 'Checkout']]) {
      await button('Open ' + service).click()
      await button('Select ' + caller).waitFor()
      await button('Open Ledger').click()
      await button('Select Ledger writer').waitFor()
      await button('Back').click()
      await button('Select ' + caller).waitFor()
      await button('Back').click()
      await button('Select ' + service).waitFor()
    }
    await button('Preview offline copy').click()
    await dialog.getByText(/4 diagrams from these files/).waitFor()
    const download = page.waitForEvent('download')
    await button('Download JSON').click()
    const buffer = await readFile(await (await download).path())
    assert(!buffer.toString().includes('projectLinks'))
    const reader = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' })
    try {
      reader.setDefaultTimeout(7000)
      await reader.goto(url)
      await reader.locator('button.topbar__diagram').first().tap()
      // The editor loads its validator on demand. Keep the local static host available.
      await reader.route('**/*', route => {
        const request = route.request()
        const staticFile = ['script', 'stylesheet'].includes(request.resourceType())
        return staticFile && new URL(request.url()).origin === new URL(url).origin ? route.continue() : route.abort()
      })
      await reader.locator('#diagram-file').setInputFiles({ name: 'copy.json', mimeType: 'application/json', buffer })
      // The imported drawing opens as the system overview on a phone (#932); the reader resumes it from there.
      await resumeIfLanded(reader, '.react-flow__node[data-id="payments"]')
      const node = name => reader.locator('.react-flow__node').filter({ hasText: name }).first()
      for (const service of ['Orders', 'Payments']) {
        for (const name of [service, 'Ledger']) {
          const marker = node(name).locator('.opens-marker')
          const menu = await marker.getAttribute('aria-haspopup')
          await marker.tap()
          if (menu) await reader.locator('.peek-card__go').filter({ hasText: 'Linked diagram' }).tap()
        }
        await node('Ledger writer').waitFor()
        await reader.goBack()
        await node('Ledger').waitFor()
        await reader.goBack()
        await node('Orders').waitFor()
      }
    } finally {
      await reader.close()
    }
    await button('Back').click()
    await button('system.json').waitFor()
    assert(await button('system.json').evaluate(element => element === document.activeElement), 'Back to the chooser lost focus to the dialog')

    const projectFiles = [
      jsonFile('system.json', {
        version: 1, documentId: 'overview', edges: [],
        nodes: [
          { id: 'alpha', name: 'Alpha', type: 'service', props: {} },
          { id: 'beta', name: 'Beta', type: 'service', props: {} },
        ],
        projectLinks: [
          { diagram: 'root', block: 'alpha', document: './alpha.json', documentId: 'alpha-doc', diagramId: 'root' },
          { diagram: 'root', block: 'beta', document: './beta.json', documentId: 'beta-doc', diagramId: 'root' },
        ],
      }),
      jsonFile('alpha.json', {
        version: 1, documentId: 'alpha-doc', edges: [],
        nodes: [{ id: 'shared', name: 'Alpha child', type: 'service', props: {} }],
      }),
      jsonFile('beta.json', {
        version: 1, documentId: 'beta-doc', edges: [],
        nodes: [{ id: 'shared', name: 'Beta child', type: 'service', props: {} }],
      }),
    ]
    // A retry after a failed link saves the view as it is when Retry is pressed, not when the link first failed.
    await dialog.locator('input[name="project-files"]').setInputFiles(projectFiles)
    await button('system.json').click()
    await button('Select Alpha').waitFor()
    await button('Zoom in').click()
    await button('Select Alpha').click()
    await page.evaluate(() => {
      const read = File.prototype.arrayBuffer
      File.prototype.arrayBuffer = async function () {
        if (this.name !== 'alpha.json') return read.call(this)
        File.prototype.arrayBuffer = read
        throw new Error('Temporary read error')
      }
    })
    await button('Open Alpha').click()
    await button('Retry').waitFor()
    assert.match(await dialog.getByRole('alert').innerText(), /Could not read alpha\.json/)
    await button('Zoom in').click()
    await button('Select Beta').click()
    const changedOffset = await canvas.evaluate(view => {
      view.scrollLeft = 17
      return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(view.scrollLeft))))
    })
    assert(changedOffset > 0)
    await button('Retry').click()
    await button('Select Alpha child').waitFor()
    await button('Back').click()
    await button('Select Alpha').waitFor()
    assert.equal(await button('Select Beta').getAttribute('aria-pressed'), 'true')
    assert.equal(await button('Select Alpha').getAttribute('aria-pressed'), 'false')
    assert.match(await dialog.innerText(), /150%/)
    assert.equal(await canvas.evaluate(view => view.scrollLeft), changedOffset)

    // Changes made while a link is still reading must survive the trip and appear on Back.
    await dialog.locator('input[name="project-files"]').setInputFiles(projectFiles)
    await button('system.json').click()
    await button('Select Alpha').waitFor()
    await page.evaluate(() => {
      const read = File.prototype.arrayBuffer
      window.__projectRead = read
      window.__releaseAlpha = undefined
      File.prototype.arrayBuffer = function () {
        if (this.name !== 'alpha.json') return read.call(this)
        File.prototype.arrayBuffer = read
        return new Promise((resolve, reject) => {
          window.__releaseAlpha = () => read.call(this).then(resolve, reject)
        })
      }
    })
    await button('Open Alpha').click()
    await page.waitForFunction(() => typeof window.__releaseAlpha === 'function')
    await button('Zoom in').click()
    await button('Select Beta').click()
    const pendingOffset = await canvas.evaluate(view => {
      view.scrollLeft = 23
      return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(view.scrollLeft))))
    })
    assert(pendingOffset > 0)
    await page.evaluate(() => window.__releaseAlpha())
    await button('Select Alpha child').waitFor()
    await button('Back').click()
    await button('Select Alpha').waitFor()
    assert.equal(await button('Select Beta').getAttribute('aria-pressed'), 'true')
    assert.equal(await button('Select Alpha').getAttribute('aria-pressed'), 'false')
    assert.match(await dialog.innerText(), /125%/)
    assert.equal(await canvas.evaluate(view => view.scrollLeft), pendingOffset)
    await page.evaluate(() => {
      File.prototype.arrayBuffer = window.__projectRead
      delete window.__projectRead
      delete window.__releaseAlpha
    })

    // Two opens in the same tick: the second must not start a read or replace the first destination with stale state.
    await dialog.locator('input[name="project-files"]').setInputFiles(projectFiles)
    await button('system.json').click()
    await button('Select Alpha').waitFor()
    await page.evaluate(() => {
      const read = File.prototype.arrayBuffer
      window.__projectRead = read
      window.__projectReads = []
      window.__releaseAlpha = undefined
      File.prototype.arrayBuffer = function () {
        if (this.name !== 'alpha.json' && this.name !== 'beta.json') return read.call(this)
        window.__projectReads.push(this.name)
        if (this.name === 'beta.json') return read.call(this)
        return new Promise((resolve, reject) => {
          window.__releaseAlpha = () => read.call(this).then(resolve, reject)
        })
      }
    })
    await page.evaluate(() => {
      document.querySelector('[aria-label="Open Alpha"]').click()
      document.querySelector('[aria-label="Open Beta"]').click()
    })
    await page.waitForFunction(() => typeof window.__releaseAlpha === 'function')
    assert.deepEqual(await page.evaluate(() => window.__projectReads), ['alpha.json'], 'a second open started while the first was reading')
    await page.evaluate(() => window.__releaseAlpha())
    await button('Select Alpha child').waitFor()
    assert.deepEqual(await page.evaluate(() => window.__projectReads), ['alpha.json'])
    assert.match(await dialog.innerText(), /100%/)
    await page.evaluate(() => {
      File.prototype.arrayBuffer = window.__projectRead
      delete window.__projectRead
      delete window.__projectReads
      delete window.__releaseAlpha
    })

    // Repair only the moved path. Check the new source in a fresh selection.
    const moved = { ...projectFiles[1], name: 'moved.json' }
    const chooser = dialog.locator('input[name="project-files"]')
    await chooser.setInputFiles([projectFiles[0], moved, projectFiles[2]])
    await button('system.json').press('Enter')
    await button('Select Alpha').press('Enter')
    await button('Repair link · Alpha').press('Enter')
    const target = dialog.getByLabel('Target file')
    await target.selectOption('beta.json')
    await dialog.getByText('beta.json is not the file this link opened. Choose the one that was at ./alpha.json.').waitFor()
    assert.equal(await target.inputValue(), '', 'the refused file stayed chosen')
    await target.selectOption('moved.json')
    await dialog.getByText('Alpha → moved.json', { exact: true }).waitFor()
    const repaired = page.waitForEvent('download')
    await button('Download revised file').press('Enter')
    const revision = await readFile(await (await repaired).path())
    assert.equal(revision.toString(), projectFiles[0].buffer.toString().replace('./alpha.json', './moved.json'))
    await chooser.setInputFiles([{ ...projectFiles[0], buffer: revision }, moved, projectFiles[2]])
    await button('system.json').click()
    await button('Open Alpha').click()
    await button('Select Alpha child').waitFor()

    await page.keyboard.press('Escape')
    await library.click()
    assert.deepEqual(await rows.allTextContents(), original)
    assert.deepEqual(errors, [])
  } finally {
    await page.close()
  }
}
