/*
 * The acceptance walk of Phase 5A, the whole-system review: the two scopes, the questions of the
 * system grouped diagram by diagram in the order the tree hangs, the count under the canvas that
 * says what the system asks, the pointing at the children that ask, and following a question to
 * its diagram and back — with real clicks, real keys, real history. Nothing here reads the source;
 * what is asserted is what the page does.
 *
 * Run `npm run build` first, then:
 *   node scripts/phase5-acceptance.mjs                    (chromium)
 *   SMOKE_BROWSER=webkit node scripts/phase5-acceptance.mjs
 *   node scripts/phase5-acceptance.mjs --shots            (also writes the screenshots)
 */
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { createServer } from 'node:http'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, firefox, webkit } from 'playwright'
import { phase4Saved, PAYMENTS_ID, ROOT_ID, API_ID, FRAUD_ID } from './phase4-seed.mjs'

const DIST = resolve(fileURLToPath(new URL('../dist', import.meta.url)))
const SHOTS = process.argv.includes('--shots')
const SHOT_DIR = resolve(fileURLToPath(new URL('../docs/superpowers/screenshots/phase5a', import.meta.url)))
const ENGINE = process.env.SMOKE_BROWSER ?? 'chromium'

const TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.ico', 'image/x-icon'],
  ['.json', 'application/json'],
  ['.woff2', 'font/woff2'],
])

let server = null
function serve() {
  return new Promise((done) => {
    const server = createServer(async (request, response) => {
      try {
        const pathname = new URL(request.url ?? '/', 'http://localhost').pathname
        const file = resolve(DIST, pathname === '/' ? 'index.html' : `.${pathname}`)
        if (!file.startsWith(DIST)) return void response.writeHead(403).end()
        // The file is read before anything is said, so a miss says 404 with a clean head.
        const text = await import('node:fs/promises').then((fs) => fs.readFile(file))
        response.writeHead(200, { 'Content-Type': TYPES.get(extname(file)) ?? 'application/octet-stream' })
        response.end(text)
      } catch {
        if (!response.headersSent) response.writeHead(404)
        response.end()
      }
    })
    server.listen(0, '127.0.0.1', () => done(`http://127.0.0.1:${server.address().port}`))
  })
}

const CMD = ENGINE === 'webkit' ? 'Meta' : 'Control'

async function arrive(page, url) {
  await page.goto(url, { waitUntil: 'load' })
  await page.waitForSelector('.topbar')
  await page.waitForSelector('.react-flow__node, .canvas-empty')
}

const waitDiagram = (page, id) => page.waitForFunction((want) => new URL(location.href).searchParams.get('diagram') === want, id, { timeout: 10_000 })
const openId = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('sruja') ?? '{}').open)
const address = (page) => page.url()

async function shot(page, name) {
  if (!SHOTS) return
  await mkdir(SHOT_DIR, { recursive: true })
  await page.screenshot({ path: join(SHOT_DIR, `${name}.png`), fullPage: false })
}

/** Where the canvas's camera stands, read off the drawn view. */
const viewOf = (page) =>
  page.evaluate(() => {
    const drawn = document.querySelector('.react-flow__viewport')
    const numbers = /translate\(([-\d.e]+)px,\s*([-\d.e]+)px\)\s*scale\(([-\d.e]+)\)/.exec(drawn?.style.transform ?? '')
    return numbers ? { zoom: Number(numbers[3]), x: Number(numbers[1]), y: Number(numbers[2]) } : null
  })

/** What the line under the canvas says: this diagram's questions, and the system's beside them. */
async function countsOf(page) {
  return page.evaluate(() => {
    const own = document.querySelector('.statusbar__questions')?.textContent?.trim() ?? ''
    const system = document.querySelector('.statusbar__system')?.textContent?.trim() ?? ''
    return { own, system }
  })
}

async function openReview(page) {
  const tab = page.locator('#tab-review')
  if ((await tab.count()) > 0) await tab.click()
  await page.waitForSelector('.review', { timeout: 5000 })
}

/** The scope the review looks at, chosen by name. */
async function chooseScope(page, name) {
  await page.getByRole('radio', { name }).click()
  await page.waitForTimeout(200)
}

/** The names of the groups the whole-system review shows, in the order they hang. */
async function groupsOf(page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('.review__group[aria-label] .review__pack-name')).map((one) => one.textContent?.trim() ?? ''),
  )
}

/** Opens the system switcher from the bar when shown, or from the Map tab when the root shares its system's name (#498). */
async function openSwitcher(page) {
  const barTrigger = page.locator('.topbar__trail .system-switcher__trigger')
  if ((await barTrigger.count()) > 0 && (await barTrigger.first().isVisible())) {
    await barTrigger.first().click()
    return
  }
  if ((await page.locator('.diagram-sidebar').count()) === 0) await page.locator('#diagrams-toggle').click()
  await page.locator('.system-switcher__trigger').first().click()
}

/** The bar's accessible location: nav label, ancestor crumbs, and current diagram name. */
async function wayParts(page) {
  return page.evaluate(() => {
    const nav = document.querySelector('.topbar__trail')
    return {
      navLabel: nav?.getAttribute('aria-label') ?? null,
      ancestors: Array.from(nav?.querySelectorAll('.topbar__crumb-name') ?? []).map((one) => one.textContent?.trim() ?? ''),
      current: document.querySelector('.topbar__diagram-name')?.textContent?.trim() ?? null,
    }
  })
}

/** A whole-system question of one block, of the group named — a question of several things opens to name them, and is not the one followed. */
const rowOf = (page, group) => page.locator('.review__group', { hasText: group }).locator('.finding__main[aria-label]').first()

async function run() {
  const url = await serve()
  const stop = () => { try { server?.closeAllConnections?.(); server?.close() } catch {} }
  const kind = ENGINE === 'webkit' ? webkit : ENGINE === 'firefox' ? firefox : chromium
  // A Firefox on a mac cannot make its profile under a home the sandbox moves, so it is given one
  // of its own (the same courtesy the phase 4 walk pays it).
  let home = null
  const launch = async () => {
    if (kind !== firefox || process.platform !== 'darwin' || process.env.CFFIXED_USER_HOME !== undefined) return kind.launch()
    home = await mkdtemp(join(tmpdir(), 'phase5-acceptance-firefox-home-'))
    return kind.launch({ env: { ...process.env, CFFIXED_USER_HOME: home } })
  }
  const browser = await launch()
  try {
    // The walk's system: the payments tree of the phase 4 walk, whose diagrams carry the trap
    // drawing's questions, with the Ledger emptied so one child asks nothing — the pointing skips
    // it, the whole-system list leaves it out. Each diagram carries the block its child hangs from.
    const trapText = await readFile(new URL('../src/testing/trap.json', import.meta.url), 'utf8')
    const trap = JSON.parse(trapText)
    const service = (id, name) => ({ id, type: 'service', name, props: {} })
    // A seed is kept as it is, with no read of a file to fill in the layout: every block it carries
    // says where it stands, as a save does.
    const withBlocks = (...blocks) => {
      const nodes = [...trap.nodes, ...blocks.map(([id, name]) => service(id, name))]
      return { ...trap, nodes, dismissed: [], layout: Object.fromEntries(nodes.map((node, i) => [node.id, { x: 40, y: 40 + i * 110, w: 210, h: 64 }])) }
    }
    const seed = phase4Saved()
    const modelOf = (id, blocks = []) => {
      const diagram = seed.diagrams.find((one) => one.id === id)
      diagram.model = withBlocks(...blocks)
      return diagram
    }
    modelOf(ROOT_ID, [['block-api', 'Payment API'], ['block-ledger', 'Ledger'], ['block-health', 'Records']])
    // A child that lists a bundled pack: its questions can only be asked once the pack has arrived.
    seed.diagrams.push({
      id: 'pay-health',
      name: 'Records, inside',
      model: {
        version: 1,
        nodes: [{ id: 'hdb', type: 'database', name: 'Records store', props: { dataClass: 'personal' } }],
        edges: [],
        layout: { hdb: { x: 40, y: 40, w: 210, h: 64 } },
        dismissed: [],
        packs: [
          { id: 'core', version: '1.0.0' },
          { id: 'healthcare-india', version: '1.0.0' },
        ],
      },
      viewport: { x: 0, y: 0, zoom: 1 },
      savedAt: Date.now(),
      systemId: PAYMENTS_ID,
      parent: { diagramId: ROOT_ID, blockId: 'block-health' },
    })
    modelOf(API_ID, [['block-auth', 'Authorization']])
    modelOf('pay-auth', [['block-fraud', 'Fraud detection']])
    modelOf(FRAUD_ID)
    const ledger = modelOf('pay-ledger')
    ledger.model.nodes = []
    ledger.model.layout = {}
    ledger.model.edges = []

    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    // The bundled packs are held back a moment, so the page first counts without them, as a visit
    // on a slow road would (the PR #135 review's second finding).
    let heldBack = 0
    await context.route(/\/(?:manifest|packs)[^/]*\.js$/, async (route) => {
      heldBack += 1
      await new Promise((done) => setTimeout(done, 700))
      await route.continue()
    })
    const page = await context.newPage()
    const pageErrors = []
    page.on('pageerror', (error) => pageErrors.push(String(error)))
    await page.addInitScript((text) => {
      if (!sessionStorage.getItem('__phase5Seeded')) {
        sessionStorage.setItem('__phase5Seeded', '1')
        localStorage.setItem('sruja', text)
      }
    }, JSON.stringify(seed))

    // ---------------------------------------------------------------- 1. the two scopes, this diagram first
    console.error('step 1.');
    await arrive(page, `${url}/?system=${PAYMENTS_ID}&diagram=${ROOT_ID}`)
    assert.equal(await openId(page), ROOT_ID, 'the page opens on the payments root')
    // While the review is not on show, its count on the line is the way to it.
    await page.locator('.statusbar__questions').click()
    await shot(page, '01-review-this-diagram')
    assert.equal(await page.getByRole('radio', { name: 'This diagram', checked: true }).count(), 1, 'this diagram is the scope chosen at first')
    assert.equal(await page.getByRole('radio', { name: 'Whole system' }).count(), 1, 'the whole system waits beside it')

    // ---------------------------------------------------------------- 2. the line says what the system asks
    console.error('step 2.');
    const counts = await countsOf(page)
    assert.match(counts.own, /\d+ questions?/, `the diagram's own questions are said: ${counts.own}`)
    assert.match(counts.system, /\d+ questions?.* in system/, `what the system asks is said beside them: ${counts.system}`)
    const own = Number(/\d+/.exec(counts.own)?.[0])
    const inSystem = Number(/\d+/.exec(counts.system)?.[0])
    assert.ok(inSystem > own, `the system asks more than the root alone: ${inSystem} against ${own}`)

    // ---------------------------------------------------------------- 3. the whole system, grouped the way the tree hangs
    console.error('step 3.');
    await chooseScope(page, 'Whole system')
    await shot(page, '02-review-whole-system')
    const groups = await groupsOf(page)
    assert.deepEqual(groups, ['Payments overview', 'Payment API, inside', 'Authorization, inside', 'Fraud detection, inside', 'Records, inside'], `the groups hang in tree order: ${groups.join(', ')}`)
    assert.ok(!groups.includes('Ledger, inside'), 'the child that asks nothing is not listed')
    const said = await page.evaluate(() => document.querySelector('.review')?.textContent ?? '')
    assert.ok(said.includes('Payments overview ›'), 'the way from the top is said under the name')
    // A delayed pack can add findings between choosing the scope and reading its groups.
    // Compare both displays in one browser snapshot, independent of when the pack arrives.
    const { groupCounts, systemCount } = await page.evaluate(() => ({
      groupCounts: Array.from(document.querySelectorAll('.review__group[aria-label] .review__pack-count')).map((one) => Number(/\d+/.exec(one.textContent ?? '')?.[0])),
      systemCount: Number(/(\d+) questions?.* in system/.exec(document.querySelector('.statusbar__system')?.textContent ?? '')?.[1]),
    }))
    assert.equal(groupCounts.reduce((sum, one) => sum + one, 0), systemCount, 'the groups add up to what the line says of the system')

    // ---------------------------------------------------------------- 4. following a question to its diagram, and back
    console.error('step 4.');
    const viewBefore = await viewOf(page)
    const historyBefore = await page.evaluate(() => history.length)
    await rowOf(page, 'Fraud detection, inside').click()
    await waitDiagram(page, FRAUD_ID)
    assert.equal(await openId(page), FRAUD_ID, 'the question opens the diagram it is asked in')
    assert.equal(await page.evaluate(() => history.length), historyBefore + 1, 'exactly one entry pushed')
    assert.ok(address(page).includes(`diagram=${FRAUD_ID}`), `the address follows: ${address(page)}`)
    assert.equal(await page.getByRole('radio', { name: 'Whole system', checked: true }).count(), 1, 'the scope is kept while the question is followed')
    const way = await wayParts(page)
    assert.equal(way.navLabel, 'The way here', 'the breadcrumb nav has its accessible label')
    assert.deepEqual(
      way.ancestors,
      ['Payments overview', 'Payment API, inside', 'Authorization, inside'],
      `the bar lists the ancestor path: ${way.ancestors.join(' › ')}`,
    )
    assert.equal(way.current, 'Fraud detection, inside', 'the bar title names the followed diagram')
    assert.ok(!way.ancestors.includes('Fraud detection, inside'), 'the followed diagram is not duplicated in the ancestor crumbs')
    await shot(page, '03-followed-to-fraud')
    await page.goBack()
    await waitDiagram(page, ROOT_ID)
    await page.waitForTimeout(400)
    assert.equal(await openId(page), ROOT_ID, "the browser's own Back comes home")
    assert.equal(await page.getByRole('radio', { name: 'Whole system', checked: true }).count(), 1, 'Back retains the Whole system scope')
    const viewBack = await viewOf(page)
    assert.ok(viewBefore && viewBack && Math.abs(viewBack.zoom - viewBefore.zoom) < 0.05, `the view comes back with you: ${JSON.stringify(viewBack)} against ${JSON.stringify(viewBefore)}`)

    // ---------------------------------------------------------------- 5. pointing at the children that ask
    console.error('step 5.');
    await chooseScope(page, 'This diagram')
    const pointing = await page.evaluate(() => document.querySelector('.review')?.textContent ?? '')
    assert.match(pointing, /Payment API, inside has \d+ open questions?\./, 'the child that asks is pointed at, with what it asks alone')
    assert.ok(!pointing.includes('Ledger, inside has'), 'the child that asks nothing is not pointed at')
    assert.ok(!pointing.includes('Authorization, inside has'), 'a grandchild is pointed at only from its own parent')
    // What the move itself does to the browser's history: one entry pushed, none stood in place of
    // another. The count of entries is not read here — after a Back the browser prunes what is ahead,
    // so the length says little about one move — what the page writes to the history is.
    await page.evaluate(() => {
      window.__historyWrites = []
      const push = history.pushState.bind(history)
      const replace = history.replaceState.bind(history)
      history.pushState = (a, b, c) => { window.__historyWrites.push(['push', String(c ?? '')]); return push(a, b, c) }
      history.replaceState = (a, b, c) => { window.__historyWrites.push(['replace', String(c ?? '')]); return replace(a, b, c) }
    })
    await page.getByRole('button', { name: 'Open Payment API, inside' }).click()
    await waitDiagram(page, API_ID)
    await page.waitForTimeout(400)
    assert.equal(await openId(page), API_ID, 'following the pointing opens the child')
    const writes = await page.evaluate(() => window.__historyWrites)
    const pushes = writes.filter(([kind]) => kind === 'push')
    // A replace with no address only stores the sidebar's scroll position in the same entry (rememberMapVisit).
    const replaces = writes.filter(([kind, address]) => kind === 'replace' && address !== '')
    assert.equal(pushes.length, 1, `one entry pushed, as any move of the person's own: ${JSON.stringify(writes)}`)
    assert.ok(pushes[0][1].includes(`diagram=${API_ID}`), `the push targets the child diagram: ${JSON.stringify(writes)}`)
    assert.ok(replaces.length <= 1, `at most one replace to save the leaving visit (#216): ${JSON.stringify(writes)}`)
    if (replaces.length === 1) {
      assert.ok(replaces[0][1].includes(`diagram=${ROOT_ID}`), `the replace updates the leaving root entry, not another: ${JSON.stringify(writes)}`)
      const replaceAt = writes.findIndex(([kind]) => kind === 'replace')
      const pushAt = writes.findIndex(([kind]) => kind === 'push')
      assert.ok(replaceAt < pushAt, `the leaving entry is updated before pushing the child: ${JSON.stringify(writes)}`)
    }
    // Back returns to the root with the Review panel and This diagram scope intact; Forward returns to the child.
    await page.goBack()
    await waitDiagram(page, ROOT_ID)
    await page.waitForTimeout(300)
    assert.equal(await openId(page), ROOT_ID, 'Back returns to the root after following the pointing')
    assert.equal(await page.getByRole('radio', { name: 'This diagram', checked: true }).count(), 1, 'Back retains This diagram scope')
    await page.goForward()
    await waitDiagram(page, API_ID)
    await page.waitForTimeout(300)
    assert.equal(await openId(page), API_ID, 'Forward returns to the child')
    // Undo is not the way back from a visit: nothing of the drawing was changed by it.
    await page.keyboard.press(`${CMD}+z`)
    await page.waitForTimeout(300)
    assert.equal(await openId(page), API_ID, 'undo does not take the visit back')
    await shot(page, '04-in-the-api-by-the-pointing')

    // ---------------------------------------------------------------- 6. putting one aside, before the save, and undo
    console.error('step 6.');
    const before = await countsOf(page)
    const ownBefore = Number(/\d+/.exec(before.own)?.[0])
    const systemBefore = Number(/\d+/.exec(before.system)?.[0])
    await openReview(page)
    await page.locator('.finding__action[title="Put aside"]').first().click()
    await page.waitForTimeout(250)
    const after = await countsOf(page)
    const ownAfter = Number(/\d+/.exec(after.own)?.[0])
    const systemAfter = Number(/\d+/.exec(after.system)?.[0])
    assert.equal(ownAfter, ownBefore - 1, `this diagram asks one less, before the save: ${ownAfter} against ${ownBefore}`)
    assert.equal(systemAfter, systemBefore - 1, `and the system with it: ${systemAfter} against ${systemBefore}`)
    await page.keyboard.press(`${CMD}+z`)
    await page.waitForTimeout(300)
    const restored = await countsOf(page)
    assert.equal(Number(/\d+/.exec(restored.own)?.[0]), ownBefore, 'undo asks the question again')
    assert.equal(Number(/\d+/.exec(restored.system)?.[0]), systemBefore, 'and the system counts it again')

    // ---------------------------------------------------------------- 8. the packs arrive late, and every count says so
    console.error('step 8.');
    assert.ok(heldBack > 0, 'the pack files were held back, so the page began without them')
    // The drill-in markers live on the root's canvas, where the walk began.
    await page.getByRole('button', { name: 'Open the diagram above' }).click()
    await waitDiagram(page, ROOT_ID)
    await page.waitForTimeout(500)
    // Up lands on the block it came from, and the block's properties open, as any chosen block's do.
    // The pointing is said in the review, which is opened for its reading here.
    await openReview(page)
    // The drill-in marker of the Records block, read once now that the road is done.
    const markerCount = page.locator('.react-flow__node', { hasText: 'Records' }).first().locator('.opens-marker__counts')
    await markerCount.waitFor({ state: 'visible', timeout: 10_000 })
    const late = Number(await markerCount.textContent())
    // The review's pointing at the same child says what it asks, on its own.
    const pointingSaid = await page.evaluate(() => document.querySelector('.review')?.textContent ?? '')
    const pointed = Number((/Records, inside has (\d+) open questions?\./.exec(pointingSaid) ?? [])[1])
    assert.ok(pointed > 0, `the review points at the child that asks: ${pointingSaid.match(/Records, inside has[^.]*\./)?.[0] ?? 'nothing said'}`)
    assert.equal(late, pointed, `the marker and the review say the same of the child: ${late} against ${pointed}`)

    assert.deepEqual(pageErrors, [], 'the page raised no error')
    console.error('phase 5A walk: every step held.')

    // ================================================================ 5B. the migration, and a move into a system
    // A fresh context, on a save from before systems: links that cannot stand — a link to a diagram
    // nobody kept, two blocks opening one diagram, a circle, and a diagram opening itself — and one
    // standalone tree that wants moving into the others.
    const context5b = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page5b = await context5b.newPage()
    const errors5b = []
    page5b.on('pageerror', (error) => errors5b.push(String(error)))
    const v2 = {
      version: 2,
      open: 'a-root',
      prefs: {},
      diagrams: [
        {
          id: 'a-root', name: 'A overview',
          model: { version: 1, nodes: [{ id: 'b1', type: 'service', name: 'Occupied', props: {} }, { id: 'b2', type: 'service', name: 'Spare one', props: {} }], edges: [], layout: { b1: { x: 40, y: 40, w: 210, h: 64 }, b2: { x: 40, y: 160, w: 210, h: 64 } }, dismissed: [], packs: [{ id: 'core', version: '1.0.0' }] },
          viewport: { x: 0, y: 0, zoom: 1 }, savedAt: 1000,
        },
        {
          id: 'b-root', name: 'B overview',
          model: { version: 1, nodes: [{ id: 'back', type: 'service', name: 'Back to A', props: {} }, { id: 'ghosty', type: 'service', name: 'Nowhere', props: {} }], edges: [], layout: { back: { x: 40, y: 40, w: 210, h: 64 }, ghosty: { x: 40, y: 160, w: 210, h: 64 } }, dismissed: [], packs: [{ id: 'core', version: '1.0.0' }] },
          viewport: { x: 0, y: 0, zoom: 1 }, savedAt: 2000,
        },
        {
          id: 'c-root', name: 'C overview',
          model: { version: 1, nodes: [{ id: 'me', type: 'service', name: 'Myself', props: {} }], edges: [], layout: { me: { x: 40, y: 40, w: 210, h: 64 } }, dismissed: [], packs: [{ id: 'core', version: '1.0.0' }] },
          viewport: { x: 0, y: 0, zoom: 1 }, savedAt: 3000,
        },
        {
          id: 'd-root', name: 'D standalone',
          model: { version: 1, nodes: [{ id: 'dx', type: 'service', name: 'On its own', props: {} }], edges: [], layout: { dx: { x: 40, y: 40, w: 210, h: 64 } }, dismissed: [], packs: [{ id: 'core', version: '1.0.0' }] },
          viewport: { x: 0, y: 0, zoom: 1 }, savedAt: 4000,
        },
      ],
    }
    // The links: A opens B twice (one dropped as a repeated parent), B opens A (the circle's far
    // side) and a diagram nobody kept (dropped), C opens itself (dropped).
    v2.diagrams[0].model.nodes[0].opens = 'b-root'
    v2.diagrams[0].model.nodes[1].opens = 'b-root'
    v2.diagrams[1].model.nodes[0].opens = 'a-root'
    v2.diagrams[1].model.nodes[1].opens = 'ghost'
    v2.diagrams[2].model.nodes[0].opens = 'c-root'

    await page5b.addInitScript((text) => {
      if (!sessionStorage.getItem('__phase5bSeeded')) {
        sessionStorage.setItem('__phase5bSeeded', '1')
        localStorage.setItem('sruja', text)
      }
    }, JSON.stringify(v2))
    await arrive(page5b, `${url}/`)
    await page5b.waitForSelector('.migration', { timeout: 10_000 })
    // The moved save is written by the page's first keeping; the counts wait for it, for before it
    // the storage still holds what came before systems.
    await page5b.waitForFunction(() => JSON.parse(localStorage.getItem('sruja') ?? '{}').version === 3, { timeout: 10_000 })
    await shot(page5b, '07-migration-report')

    // Every diagram came through the move into systems: none is lost, however torn its links were.
    const migrated = await page5b.evaluate(() => JSON.parse(localStorage.getItem('sruja') ?? '{}'))
    assert.equal(migrated.diagrams.length, 4, `every diagram survives the move into systems: ${migrated.diagrams.length}`)
    assert.equal(Object.keys(migrated.systems ?? {}).length, 3, `a system of two, and two of one: ${JSON.stringify(Object.keys(migrated.systems ?? {}))}`)

    // The move into systems kept the save it replaced under one backup, however many readings came
    // between it and the first save of the new shape (the change, phase 5B): Done will take exactly
    // that one away, and nothing else of the keeping.
    const backupsOfMigration = await page5b.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('sruja.backup.')))
    assert.equal(backupsOfMigration.length, 1, `the migration kept one backup, not one per reading: ${JSON.stringify(backupsOfMigration)}`)

    // The report says what was gathered, what stands alone, and what could not stand, and why.
    const reportSaid = await page5b.evaluate(() => document.querySelector('.migration')?.textContent ?? '')
    for (const said of ['Your diagrams are now grouped into systems.', 'another block opened the same diagram first', 'the diagram it opened is not kept', 'it opened its own diagram', 'Move', 'into a system']) {
      assert.ok(reportSaid.includes(said), 'the report says what it must: ' + reportSaid.slice(0, 200))
    }

    // The standalone tree is offered the move, and takes it: a system, then a free block.
    await page5b.getByRole('button', { name: /Move .*D standalone.* into a system/ }).click()
    await page5b.waitForSelector('.move', { timeout: 5000 })
    await page5b.locator('.move').getByRole('button', { name: 'A overview' }).click()
    await page5b.waitForTimeout(200)
    // A block with an inside takes nobody new: the occupied block of A is not on offer.
    const offered = await page5b.evaluate(() => document.querySelector('.move')?.textContent ?? '')
    assert.ok(offered.includes('Spare one'), 'the free blocks are offered: ' + offered)
    assert.ok(!offered.includes('Occupied'), 'the occupied block is not offered: ' + offered)
    await page5b.locator('.move').getByRole('button', { name: /Spare one/ }).click()
    await page5b.waitForTimeout(600)
    assert.equal(await page5b.locator('.move').count(), 0, 'the choosing is done once the move is kept')
    const movedSave = await page5b.evaluate(() => JSON.parse(localStorage.getItem('sruja') ?? '{}'))
    const dRoot = movedSave.diagrams.find((diagram) => diagram.id === 'd-root')
    assert.equal(dRoot?.systemId, migrated.diagrams.find((one) => one.id === 'a-root')?.systemId, 'the moved tree stands in the system of the block it hangs from')

    // Taken back and done again, across the systems, with the keys alone.
    await page5b.keyboard.press(`${CMD}+z`)
    await page5b.waitForTimeout(400)
    const taken = await page5b.evaluate(() => JSON.parse(localStorage.getItem('sruja') ?? '{}'))
    assert.ok(taken.systems['d-root'] !== undefined, 'undo stands the tree back in the system it stood in')
    assert.notEqual(taken.diagrams.find((diagram) => diagram.id === 'd-root')?.systemId, movedSave.diagrams.find((one) => one.id === 'd-root')?.systemId, 'undo says the move went')
    await page5b.keyboard.press(`${CMD}+y`)
    await page5b.waitForTimeout(400)
    const done = await page5b.evaluate(() => JSON.parse(localStorage.getItem('sruja') ?? '{}'))
    assert.equal(done.diagrams.find((diagram) => diagram.id === 'd-root')?.systemId, movedSave.diagrams.find((one) => one.id === 'd-root')?.systemId, 'redo moves it again')

    // Done: the report goes, its flag with it, and a reload does not bring it back.
    await page5b.getByRole('button', { name: 'Done' }).click()
    await page5b.waitForTimeout(300)
    assert.equal(await page5b.locator('.migration').count(), 0, 'Done puts the report away')
    const flag = await page5b.evaluate(() => localStorage.getItem('sruja.migrated-report-pending'))
    assert.equal(flag, null, 'the flag goes with the report')
    const backupsAfterDone = await page5b.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('sruja.backup.')))
    assert.equal(backupsAfterDone.length, 0, 'Done takes the migration backup away, and only that one')
    await page5b.reload({ waitUntil: 'load' })
    await page5b.waitForSelector('.topbar')
    assert.equal(await page5b.locator('.migration').count(), 0, 'a reload does not bring the report back')

    // A keeper that cannot keep: the browser's own keeping is made to refuse the keys the app writes,
    // in the words a full browser uses, so the step is told the same on every engine — filling the
    // room for real depends on the engine's quota, and the walk cannot count on it. A move is asked
    // for all the same: the choosing stays open to try again, and the diagram being moved stands
    // exactly where it stood — which, once the keeping is given back, keeps the move.
    // The walk goes into the system of one diagram, whose move the switcher offers.
    await openSwitcher(page5b)
    await page5b.getByRole('menuitemradio', { name: /C overview/ }).click()
    await page5b.waitForTimeout(600)
    await page5b.evaluate(() => {
      // The keeping is refused on the prototype the browser's own storage reads its method from: an
      // own `setItem` laid on the storage object is read as an item to keep by some engines, not as
      // a method in its place (Firefox), so the instance alone is not enough. The method as it was
      // is held on the page, so the walk can put it back.
      window.__keeping = Storage.prototype.setItem
      Storage.prototype.setItem = function (key, value) {
        // The keys the app writes are refused; nothing else is, so the walk lifts the patch without
        // disturbing anything it kept of its own.
        if (key === 'sruja' || key === 'sruja:previous' || key.startsWith('sruja.backup.')) {
          throw Object.assign(new Error('The storage is full.'), { name: 'QuotaExceededError' })
        }
        return window.__keeping.call(this, key, value)
      }
    })
    await openSwitcher(page5b)
    await page5b.getByRole('menuitem', { name: 'Move into a system…' }).click()
    await page5b.waitForSelector('.move', { timeout: 5000 })
    await page5b.locator('.move').getByRole('button', { name: 'A overview' }).click()
    await page5b.waitForTimeout(200)
    await page5b.locator('.move').getByRole('button', { name: /Back to A/ }).click()
    await page5b.waitForTimeout(600)
    // The keeper refused: the choosing stays open, and the diagram being moved — said of that one,
    // not of another — stands in the system it stood in, hanging from nothing still.
    assert.equal(await page5b.locator('.move').count(), 1, 'a refused write leaves the choosing open')
    const refusedTree = await page5b.evaluate(() => JSON.parse(localStorage.getItem('sruja') ?? '{}'))
    const stillStanding = refusedTree.diagrams.find((diagram) => diagram.id === 'c-root')
    assert.equal(stillStanding?.systemId, 'c-root', 'the diagram being moved stands in the system it stood in')
    assert.equal(stillStanding?.parent ?? null, null, 'the diagram being moved hangs from nothing still')
    assert.ok(refusedTree.systems['c-root'] !== undefined, 'the system it stood in is still kept')
    // The keeping is given back, and the same choosing keeps the move.
    await page5b.evaluate(() => {
      Storage.prototype.setItem = window.__keeping
      delete window.__keeping
    })
    await page5b.locator('.move').getByRole('button', { name: /Back to A/ }).click()
    await page5b.waitForTimeout(600)
    assert.equal(await page5b.locator('.move').count(), 0, 'the choosing keeps the move once the keeping is given back')
    const keptAfter = await page5b.evaluate(() => JSON.parse(localStorage.getItem('sruja') ?? '{}'))
    assert.equal(
      keptAfter.diagrams.find((diagram) => diagram.id === 'c-root')?.systemId,
      keptAfter.diagrams.find((diagram) => diagram.id === 'a-root')?.systemId,
      'the move stands in the system of the block it hangs from',
    )

    assert.deepEqual(errors5b, [], 'the page raised no error in the migration and the move')
    await context5b.close()
    console.error('phase 5B walk: every step held.')

    // ---------------------------------------------------------------- 5B, again. Back across a move:
    // a page on the diagram that moved, the move taken back, and the browser's own Back to the entry
    // that was there before the move — the diagram, the way to it, and the address.
    const contextBack = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const pageBack = await contextBack.newPage()
    const errorsBack = []
    pageBack.on('pageerror', (error) => errorsBack.push(String(error)))
    const small = {
      version: 2,
      open: 't-root',
      prefs: {},
      diagrams: [
        { id: 't-root', name: 'Target overview', model: { version: 1, nodes: [{ id: 'tf', type: 'service', name: 'Free block', props: {} }], edges: [], layout: { tf: { x: 40, y: 40, w: 210, h: 64 } }, dismissed: [], packs: [{ id: 'core', version: '1.0.0' }] }, viewport: { x: 0, y: 0, zoom: 1 }, savedAt: 1000 },
        { id: 's-root', name: 'Sole overview', model: { version: 1, nodes: [{ id: 'sx', type: 'service', name: 'The mover', props: {} }], edges: [], layout: { sx: { x: 40, y: 40, w: 210, h: 64 } }, dismissed: [], packs: [{ id: 'core', version: '1.0.0' }] }, viewport: { x: 0, y: 0, zoom: 1 }, savedAt: 2000 },
      ],
    }
    await pageBack.addInitScript((text) => {
      if (!sessionStorage.getItem('__phase5cSeeded')) {
        sessionStorage.setItem('__phase5cSeeded', '1')
        localStorage.setItem('sruja', text)
      }
    }, JSON.stringify(small))
    await arrive(pageBack, `${url}/`)
    // The report of this small migration is done with at once: its work is the other walk's story.
    await pageBack.getByRole('button', { name: 'Done' }).click()
    await pageBack.waitForTimeout(300)

    // Onto the standalone diagram, by the map: an entry of the person's own is written.
    await openSwitcher(pageBack)
    await pageBack.getByRole('menuitemradio', { name: /Sole overview/ }).click()
    await pageBack.waitForTimeout(600)
    assert.equal(await pageBack.evaluate(() => JSON.parse(localStorage.getItem('sruja') ?? '{}').open), 's-root', 'the walk stands on the standalone')

    // The switcher offers the move for a system of one: the diagram on screen goes into the other.
    await openSwitcher(pageBack)
    await pageBack.getByRole('menuitem', { name: 'Move into a system…' }).click()
    await pageBack.waitForSelector('.move', { timeout: 5000 })
    await pageBack.locator('.move').getByRole('button', { name: 'Target overview' }).click()
    await pageBack.waitForTimeout(200)
    await pageBack.locator('.move').getByRole('button', { name: /Free block/ }).click()
    await pageBack.waitForTimeout(600)
    assert.equal(await pageBack.locator('.move').count(), 0, 'the move is kept')
    const addressAfterMove = pageBack.url()
    assert.ok(addressAfterMove.includes('diagram=s-root'), `the page is re-landed on the moved diagram: ${addressAfterMove}`)

    // Taken back: the diagram stands where it stood, and the bar shows it at its own top.
    await pageBack.keyboard.press(`${CMD}+z`)
    await pageBack.waitForTimeout(500)
    const afterUndo = await wayParts(pageBack)
    assert.deepEqual(afterUndo.ancestors, [], `no ancestors after undoing the move: ${afterUndo.ancestors.join(' › ')}`)
    assert.equal(afterUndo.current, 'Sole overview', `the diagram on screen is the old standalone: ${afterUndo.current}`)

    // The browser's own Back goes to the entry that was there before the move was made.
    await pageBack.goBack()
    await waitDiagram(pageBack, 't-root')
    await pageBack.waitForTimeout(400)
    assert.ok(pageBack.url().includes('diagram=t-root'), `the address is the one before the move: ${pageBack.url()}`)
    const afterBack = await wayParts(pageBack)
    assert.deepEqual(afterBack.ancestors, [], `the way at the target's top has no ancestors: ${afterBack.ancestors.join(' › ')}`)
    assert.equal(afterBack.current, 'Target overview', `the bar title names the target overview: ${afterBack.current}`)

    assert.deepEqual(errorsBack, [], 'the page raised no error across the back-and-forth')
    await contextBack.close()
    console.error('the Back-across-a-move walk: every step held.')
  } finally {
    await browser.close()
    stop()
    // The home is the system's to sweep when it likes: Firefox keeps parts of it unreadable, and
    // its removal is not worth a failure after the walk has held.
    if (home !== null) await rm(home, { recursive: true, force: true }).catch(() => {})
  }
}

run().catch((error) => {
  console.error(error)
  process.exitCode = 1
}).finally(() => process.exit(process.exitCode ?? 0))
