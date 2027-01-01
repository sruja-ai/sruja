/*
 * The reroute preview on a conflict marker (#1128), walked in a real browser. On the shipped Reporting reroute example: the
 * bundled route — Explore alternative, Use the example proposal, the ghosts and the legend, the lock, one grouped decline,
 * Apply as one undoable edit, Discard — at a laptop's size and on a phone, again with the keyboard alone, with reduced motion
 * and with the network off. Against the packaged command, with a stand-in for `codex`: the link route, which names the
 * binding the connection violates before anything is sent and reviews the agent's proposal in place. And on a copy of the
 * example with a recorded step and a decision nobody has bound: the warning route, where a step that travels the removed
 * connection is said and shown in Flows, nothing is drawn, and the canvas stays editable.
 *
 * Run `node scripts/smoke-reroute-preview.mjs`, or `SMOKE_BROWSER=chromium node scripts/smoke-reroute-preview.mjs`: WebKit
 * is the engine when none is named, as `smoke-webkit.mjs` names it. `SMOKE_SHOTS` names a folder for screenshots on the way.
 */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { chromium, webkit } from 'playwright'
import { createServer } from 'vite'
import { startAgent, until } from './smoke-agent-link.mjs'

const DESKTOP = { width: 1440, height: 900 }
const PHONE = { width: 390, height: 844 }
const EXAMPLE = '?example=reporting-reroute'
/** The drawing as the example ships, and after the reroute is applied, as the canvas lists them. */
const CLEAN = '{"nodes":["db-payments","svc-orders","svc-payments","svc-reporting"],"edges":["e-orders-call","e-payments-writes","e-reporting-reads"]}'
const ROUTED = '{"nodes":["db-payments","q-payments","svc-orders","svc-payments","svc-reporting"],"edges":["e-consume","e-orders-call","e-payments-writes","e-publish"]}'
const GHOSTS = '.block--preview-added, .edge--preview-added, .edge--preview-removed'
const LOCKED = /Preview mode · Editing is paused\./
/** What the canvas library says when a connection cannot find the blocks it joins: the mark of a ghost it dropped. */
const HANDLE_WARNING = /Couldn't create edge|handle id/
/** The reroute as an agent hands it over; the bundled route adds the revision of the example, the paste that of the copy. */
const PATCH = { patchVersion: 1, operations: [
  { target: 'connection', op: 'remove', id: 'e-reporting-reads' },
  { target: 'block', op: 'add', value: { id: 'q-payments', type: 'queue', name: 'Payment events' } },
  { target: 'connection', op: 'add', value: { id: 'e-publish', from: 'svc-payments', to: 'q-payments', props: { interaction: 'sends', retries: 2 } } },
  { target: 'connection', op: 'add', value: { id: 'e-consume', from: 'q-payments', to: 'svc-reporting', props: { interaction: 'takes' } } },
] }
const PROPOSAL = JSON.stringify({ kind: 'proposal', answer: null, reason: null, proposal: {
  patch: JSON.stringify(PATCH), reason: 'Reports can lag. Reporting must tolerate duplicate events.', source: { file: 'docs/examples/reporting-reroute.json', line: 20 },
} })

/** Runs one step of a route, says that it passed, and names the step in what it throws. */
async function step(name, run) {
  const started = performance.now()
  try {
    await run()
  } catch (error) {
    throw new Error(`${name}: ${error.message.split('\n')[0]}`, { cause: error })
  }
  console.log(`  ok ${name} (${((performance.now() - started) / 1000).toFixed(1)} s)`)
}

/** Opens the app for one route: a window of its own, with what the page says wrong collected, and a screenshot when `shots` names a folder. */
async function open(browser, { phone = false, reducedMotion } = {}) {
  const context = await browser.newContext({ viewport: phone ? PHONE : DESKTOP, hasTouch: phone, isMobile: phone, ...(reducedMotion ? { reducedMotion } : {}) })
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  const person = { page, context, problems: [], tag: `${phone ? 'phone' : 'desk'}` }
  page.on('pageerror', (error) => person.problems.push(error.message))
  // A page that says it could not start is a fault, wherever the walk's own waits were met. The browser's own word of a refused
  // request is not: the refusals below are what the walk asks for, as a Send the link's guard refuses and a link that has ended.
  // WebKit also warns about Vite's modulepreload hint on the packaged editor when the walk sits past load.
  page.on('console', (message) => {
    const text = message.text()
    if (['error', 'warning'].includes(message.type()) && !text.startsWith('Failed to load resource') && !text.includes('was preloaded using link preload')) {
      person.problems.push(text)
    }
  })
  person.shot = async (name) => {
    if (!process.env.SMOKE_SHOTS) return
    await page.waitForTimeout(400)
    await page.screenshot({ path: join(process.env.SMOKE_SHOTS, `reroute-${person.tag}-${name}.png`) })
  }
  return person
}

/** Asks for the drawing while the overview stands: a phone may open on the system overview a frame after its first fit, and the drawing is one switch away. */
async function toDrawing(page) {
  for (let turn = 0; turn < 100 && !(await page.locator('.react-flow__node[data-id="svc-payments"]').isVisible().catch(() => false)); turn++) {
    const overview = page.locator('#topbar-overview')
    if ((await overview.count()) > 0 && /Diagram/.test(await overview.innerText())) await overview.click()
    await page.waitForTimeout(100)
  }
  await page.locator('.react-flow__node[data-id="svc-payments"]').waitFor()
}

/** Brings the example's drawing up, as a person finds it: a phone lands on the system overview, and only looks at the diagram until Edit diagram. */
async function openExample(person, url) {
  const { page } = person
  await page.goto(`${url}${EXAMPLE}`)
  await toDrawing(page)
  if (person.tag === 'phone') {
    await page.waitForTimeout(1500)
    await toDrawing(page)
    await page.getByRole('button', { name: 'More' }).click()
    await page.getByRole('button', { name: 'Edit diagram' }).click()
    await page.locator('.topbar__second').waitFor()
  }
  await page.locator('.link__decision-marker.is-violated').waitFor()
}

/** What the canvas holds, as text: each block and connection by id, a ghost marked so. */
const drawing = (page) => page.evaluate(() => JSON.stringify({
  nodes: [...document.querySelectorAll('.react-flow__node')].map((one) => one.dataset.id + (one.querySelector('.block--preview-added') ? '(ghost)' : '')).sort(),
  edges: [...document.querySelectorAll('.react-flow__edge')].map((one) => one.dataset.id).sort(),
}))

/** Opens the marker's explanation and its Explore alternative region, from the marker, with the pointer. */
async function explore(person) {
  await person.page.locator('.link__decision-marker.is-violated').click()
  await alternative(person)
}
async function alternative(person) {
  const { page } = person
  const toggle = page.getByRole('button', { name: 'Explore alternative' })
  await toggle.waitFor()
  // An explanation left open for the same marker keeps its region: the button then says it is pressed, and pressing it would close it.
  if ((await page.getByRole('region', { name: 'Explore alternative' }).count()) === 0) await toggle.click()
  await page.getByRole('region', { name: 'Explore alternative' }).waitFor()
}
const region = (page) => page.getByRole('region', { name: 'Explore alternative' })
const panel = (page) => page.locator('section.proposal[aria-label="Proposed change"]')

/** Waits for the review of the bundled proposal, with its ghosts, its legend and its lock on show. */
async function previewShown(person) {
  const { page } = person
  await panel(page).getByRole('button', { name: 'Proposed', exact: true }).waitFor()
  await page.locator('.react-flow__node[data-id="q-payments"] .block--preview-added').waitFor()
  await page.locator('.proposal-legend').waitFor()
  assert.equal(await page.getByRole('button', { name: 'Proposed', exact: true }).getAttribute('aria-pressed'), 'true', 'the preview is not on by default')
}

/** The diagram must actually be visible, not just mounted behind the review. */
async function checkLayout(page) {
  await page.waitForFunction(() => {
    const box = selector => document.querySelector(selector).getBoundingClientRect()
    const pane = box('.react-flow')
    const dock = box('#decision-popover')
    const footer = box('.proposal__footer')
    const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
    const obstacles = [dock, box('.proposal-legend'), box('.react-flow__controls')]
    return footer.bottom <= dock.bottom && footer.top >= dock.top &&
      [...document.querySelectorAll('.react-flow__node')].every(node => {
        const rect = node.getBoundingClientRect()
        return rect.left >= pane.left && rect.right <= pane.right && rect.top >= pane.top && rect.bottom <= pane.bottom &&
          obstacles.every(other => !overlaps(rect, other))
      })
  })
}

/** Hides the preview and takes the explanation with it, then waits for the canvas to be the example again. */
async function editDrawing(person) {
  await panel(person.page).getByRole('button', { name: 'Edit the drawing' }).click()
  await person.page.locator('#decision-popover').waitFor({ state: 'detached' })
  await gone(person)
}
async function gone(person) {
  await person.page.locator(GHOSTS).first().waitFor({ state: 'detached' }).catch(() => {})
  assert.equal(await person.page.locator(`${GHOSTS}, .proposal-legend`).count(), 0, 'a ghost or the legend stayed')
}

/** Where each point of a ghost connection's line lands under the pointer: in the ghost, in the explanation over it, on the pane, or elsewhere. */
const hitsAlong = (page) => page.evaluate(() => ['e-publish', 'e-consume'].map((id) => {
  const edge = document.querySelector(`.react-flow__edge[data-id="${id}"]`)
  const path = edge.querySelector('path.react-flow__edge-path')
  const matrix = path.getScreenCTM()
  const length = path.getTotalLength()
  const hits = Array.from({ length: 16 }, (_, at) => {
    const point = path.getPointAtLength((length * (at + 0.5)) / 16)
    const under = document.elementFromPoint(point.x * matrix.a + point.y * matrix.c + matrix.e, point.x * matrix.b + point.y * matrix.d + matrix.f)
    return under === null ? 'nothing' : edge.contains(under) ? 'ghost' : under.closest('#decision-popover') ? 'explanation' : under.classList.contains('react-flow__pane') ? 'pane' : under.closest('.react-flow__node:not(.block--preview-added)') ? 'block' : 'other'
  })
  return { id, length, hits }
}))

/** A ghost takes no pointer: nothing of it is reached, and with the explanation hidden for the measure, its line is the pane below, or the real block it leaves or arrives at. */
async function ghostsTakeNoPointer(person) {
  const { page } = person
  for (const { id, length, hits } of await hitsAlong(page)) {
    assert(length > 0, `${id}: its line is not drawn`)
    assert.equal(await page.locator(`.react-flow__edge[data-id="${id}"] .edge--preview-added`).count(), 1, `${id}: the added connection is not marked as a ghost`)
    assert(!hits.includes('ghost'), `${id}: the pointer reaches the ghost through the explanation: ${hits.join(', ')}`)
  }
  const hidden = await page.addStyleTag({ content: '#decision-popover { visibility: hidden !important; }' })
  const clear = await hitsAlong(page)
  await hidden.evaluate((one) => one.remove())
  for (const { id, hits } of clear) {
    assert(hits.includes('pane'), `${id}: no point of its line reaches the pane: ${hits.join(', ')}`)
    assert(!hits.some((hit) => hit === 'ghost' || hit === 'other'), `${id}: a point of its line is neither the pane nor a real block: ${hits.join(', ')}`)
  }
  const stops = await page.evaluate(() => [...document.querySelectorAll('.react-flow__node.block--preview-added, .react-flow__edge:has(.edge--preview-added)')]
    .flatMap((root) => [root, ...root.querySelectorAll('*')]).filter((one) => one.tabIndex >= 0).length)
  assert.equal(stops, 0, 'a ghost is a tab stop')
  assert(!person.problems.some((line) => HANDLE_WARNING.test(line)), `the canvas library complained of a ghost's handles: ${person.problems.join(' | ')}`)
}

/** Bundled route with the pointer: the proposal, the preview and its lock, a drag, one grouped decline, Apply and one Undo, then Discard. */
async function bundled(browser, url, { phone = false, reducedMotion, offline = false } = {}) {
  const person = await open(browser, { phone, reducedMotion })
  // The name of the pass in what it says and shoots.
  if (offline) person.tag = 'offline'
  if (reducedMotion) person.tag = 'reduced'
  const { page, tag } = person
  try {
    await openExample(person, url)
    if (offline) {
      await contextOffline(person)
    }
    await step(`${person.tag}: Properties is closed, so nothing covers the marker`, async () => {
      assert.equal(await page.locator('#tab-properties[aria-selected="true"]').count(), 0, 'Properties is open over the marker')
      assert.equal(await page.locator('.link__decision-marker.is-violated').count(), 1, 'the example has no conflict marker')
      assert.equal(await drawing(page), CLEAN, 'the example did not open as it ships')
    })
    await step(`${person.tag}: Explore alternative offers the bundled proposal on the example, and a paste`, async () => {
      await explore(person)
      await region(page).getByRole('button', { name: 'Use the example proposal' }).waitFor()
      for (const name of ['Paste a proposal', 'Edit route in Properties', 'Show in Review']) assert.equal(await region(page).getByRole('button', { name }).count(), 1, `${name} is not offered`)
      await person.shot('1-offered')
    })
    await step(`${person.tag}: the example proposal shows one added block, two added connections and one removed, with the legend and the lock`, async () => {
      await region(page).getByRole('button', { name: 'Use the example proposal' }).click()
      await previewShown(person)
      // Wait for React Flow to measure the added block's handles and mount both ghost edges.
      await page.locator('.edge--preview-added').nth(1).waitFor({ state: 'attached' })
      assert.equal(await page.locator('.react-flow__node .block--preview-added').count(), 1, 'not one added block is drawn')
      assert.equal(await page.locator('.edge--preview-added').count(), 2, 'not two added connections are drawn')
      assert.equal(await page.locator('.edge--preview-removed').count(), 1, 'not one removed connection is marked')
      assert.match(await page.locator('.proposal-legend').innerText(), /3 added\s+1 removed/, 'the legend does not count the change')
      // The summary counts distinct blockers the way the review does (#1403): one unverified question in its three places,
      // with the edits' own assumptions named apart from it, where raw findings would say three new blockers.
      assert.match(await panel(page).locator('[role="status"] strong').innerText(),
        /2 resolved · 1 new unverified blocker in 3 places · 4 unresolved assumptions/,
        'the summary does not count distinct blockers the way the review does')
      if (phone) {
        const second = page.locator('.topbar__second')
        assert.match(await second.innerText(), /Browser only/, 'the phone lost the line that says where the diagram lives')
        assert.equal(await second.getByRole('button', { name: 'Undo' }).count(), 0, 'the phone offers Undo while the drawing is only looked at')
      } else assert.match(await page.locator('footer.statusbar').innerText(), LOCKED, 'the status line does not say the drawing is only looked at')
      assert.equal(await panel(page).getByRole('button', { name: /^Apply to local draft$/ }).isDisabled(), true, 'Apply is offered before anything is taken')
      await panel(page).getByRole('heading', { name: 'Example proposal' }).waitFor()
      await checkLayout(page)
      await person.shot('2-preview')
      if (phone) {
        await page.setViewportSize({ width: 375, height: 667 })
        await checkLayout(page)
        await person.shot('2-small')
        await page.setViewportSize(PHONE)
        await checkLayout(page)
      }
    })
    await step(`${person.tag}: two ghost lines are drawn, take no pointer and no tab stop, and raise no handle warning`, () => ghostsTakeNoPointer(person))
    await step(`${person.tag}: a ghost connection picked from its row shows no controls to reroute or reconnect it`, async () => {
      const row = panel(page).locator('.proposal__items > li').filter({ hasText: 'Payments → Payment events' })
      await row.locator('.proposal__pick').click()
      const picked = page.locator('.react-flow__edge.selected[data-id="e-publish"]')
      await picked.waitFor({ state: 'attached' })
      assert.equal(await picked.locator('.link__controls, .link__end-handle, .link__segment-grip, .link__hit').count(), 0, 'the ghost connection offers a control')
    })
    await step(`${person.tag}: Original hides the ghosts, the legend and the lock, and takes the ghost from the selection; Proposed brings them back`, async () => {
      const payment = page.locator('.react-flow__node[data-id="svc-payments"]')
      const position = await payment.boundingBox()
      await panel(page).getByRole('button', { name: 'Original' }).click()
      await gone(person)
      assert.equal(await page.locator('.react-flow__edge.selected, .react-flow__node.selected').count(), 0, 'a ghost stayed in the selection with the preview gone')
      if (!phone) assert.doesNotMatch(await page.locator('footer.statusbar').innerText(), LOCKED, 'the lock stayed with nothing drawn')
      assert.deepEqual(await payment.boundingBox(), position, 'switching views moved Payments')
      await panel(page).getByRole('button', { name: 'Proposed', exact: true }).click()
      await previewShown(person)
      assert.equal(await panel(page).locator('.proposal__pick').count(), 4, 'a row lost its way to the canvas')
    })
    if (!phone) await step(`${tag}: a drag under the preview moves nothing and changes no model`, async () => {
      const model = await page.evaluate(() => JSON.stringify(window.sruja.diagram.getState().model))
      const block = page.locator('.react-flow__node[data-id="svc-orders"]')
      const before = await block.getAttribute('style')
      const box = await block.boundingBox()
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await page.mouse.down()
      await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 + 80, { steps: 8 })
      await page.mouse.up()
      assert.equal(await block.getAttribute('style'), before, 'the drag moved a block')
      assert.equal(await page.evaluate(() => JSON.stringify(window.sruja.diagram.getState().model)), model, 'the model changed under the preview')
    })
    await step(`${person.tag}: rejecting the linked changes declines all four, says "Declined. The conflict stays." and draws and locks nothing; accepting restores`, async () => {
      const row = panel(page).getByRole('group', { name: 'Review linked changes' })
      assert.match(await row.innerText(), /4 linked changes/)
      await row.getByRole('button', { name: 'Reject' }).click()
      await panel(page).getByText('Declined. The conflict stays.').waitFor()
      assert.equal(await panel(page).getByRole('button', { name: 'Reject', pressed: true }).count(), 1, 'the linked changes need a single Reject button')
      await gone(person)
      assert.equal(await panel(page).getByRole('button', { name: 'Proposed', exact: true }).count(), 0, 'an all-declined selection offers the toggle')
      if (!phone) assert.doesNotMatch(await page.locator('footer.statusbar').innerText(), LOCKED, 'nothing is drawn, and the drawing is still only looked at')
      await row.getByRole('button', { name: 'Accept' }).click()
      await panel(page).getByRole('button', { name: 'View decision' }).waitFor()
      assert.equal(await panel(page).getByRole('button', { name: 'Accept', pressed: true }).count(), 1, 'the linked changes need a single Accept button')
      await previewShown(person)
    })
    await step(`${person.tag}: Apply puts the route in place with no ghost, legend or lock left, and one Undo takes the model back`, async () => {
      const history = await page.evaluate(() => window.sruja.diagram.getState().history.past.length)
      const model = await page.evaluate(() => JSON.stringify(window.sruja.diagram.getState().model))
      await panel(page).getByRole('button', { name: /^Apply to local draft \(4\)$/ }).click()
      await page.locator('.react-flow__node[data-id="q-payments"]:not(:has(.block--preview-added))').waitFor()
      assert.equal(await drawing(page), ROUTED, 'the new route is not the one on the canvas')
      assert.equal(await page.locator(`${GHOSTS}, .proposal-legend, #decision-popover`).count(), 0, 'something of the preview stayed')
      if (!phone) assert.doesNotMatch(await page.locator('footer.statusbar').innerText(), LOCKED, 'the lock stayed after Apply')
      assert.equal(await page.evaluate(() => window.sruja.diagram.getState().history.past.length), history + 1, 'Apply is not one history entry')
      // The review counts what the summary promised: one unverified blocker, not three (issue #1403).
      assert.match(await page.locator('#review-trigger').getAttribute('title'), /CI blockers · 0 proven · 1 unverified$/,
        'the review does not count the applied route as one unverified blocker')
      await person.shot('3-applied')
      const undo = phone ? page.locator('.topbar__second').getByRole('button', { name: 'Undo' }) : page.getByRole('button', { name: 'Undo', exact: true })
      await undo.click()
      await page.locator('.react-flow__edge[data-id="e-reporting-reads"]').waitFor({ state: 'attached' })
      assert.equal(await drawing(page), CLEAN, 'one Undo did not take the drawing back')
      assert.equal(await page.evaluate(() => JSON.stringify(window.sruja.diagram.getState().model)), model, 'one Undo did not restore the previous model')
    })
    await step(`${person.tag}: reopened, Discard leaves the drawing and the history as they were`, async () => {
      const history = await page.evaluate(() => window.sruja.diagram.getState().history)
      const viewport = page.locator('.react-flow__viewport')
      const before = await viewport.evaluate(el => el.style.transform)
      await explore(person)
      await region(page).getByRole('button', { name: 'Use the example proposal' }).click()
      await previewShown(person)
      await panel(page).getByRole('button', { name: 'Discard' }).click()
      await gone(person)
      await region(page).getByRole('button', { name: 'Use the example proposal' }).waitFor()
      assert.equal(await page.locator('.react-flow__node.selected, .react-flow__edge.selected').count(), 0, 'a selection stayed')
      assert.equal(await drawing(page), CLEAN, 'Discard changed the drawing')
      assert.equal(await viewport.evaluate(el => el.style.transform), before, 'Discard left the drawing zoomed to the review')
      assert.deepEqual(await page.evaluate(() => window.sruja.diagram.getState().history), history, 'Discard moved the history')
      if (phone) assert.equal(await page.locator('.topbar__second').getByRole('button', { name: 'Undo' }).count(), 1, 'the steps did not come back with the preview gone')
      else assert.doesNotMatch(await page.locator('footer.statusbar').innerText(), LOCKED, 'the lock stayed after Discard')
    })
    if (reducedMotion) await step('reduced motion: the ghosts came with nothing moving', async () => {
      assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true, 'the page does not see the reduced-motion setting')
      // The explanation stays open after Discard, back at its offers.
      await region(page).getByRole('button', { name: 'Use the example proposal' }).click()
      await page.locator('.react-flow__node[data-id="q-payments"] .block--preview-added').waitFor()
      const moving = await page.evaluate(() => document.getAnimations().filter((one) => one.effect?.target?.closest?.('.react-flow, .proposal-legend, #decision-popover')).map((one) => one.animationName ?? one.id))
      assert.deepEqual(moving, [], 'something of the preview moves under reduced motion')
      assert.equal(await page.locator('.react-flow__edge[data-id="e-publish"] path.react-flow__edge-path').evaluate((path) => getComputedStyle(path).animationName), 'none', 'a ghost line is animated')
    })
    if (offline) await step('offline: the browser was offline for the whole route', async () => assert.equal(await page.evaluate(() => navigator.onLine), false, 'the page was not offline'))
    await step(`${person.tag}: the page said nothing wrong`, () => assert.deepEqual(person.problems, [], 'the page said something wrong'))
  } finally {
    await person.context.close()
  }
}

async function contextOffline(person) {
  await person.page.waitForTimeout(1000)
  await person.context.setOffline(true)
  await person.page.waitForFunction(() => navigator.onLine === false)
}

/** The element the keys have reached, by class, id, label and text. */
const focused = (page) => page.evaluate(() => { const one = document.activeElement; return { tag: one.tagName, cls: one.getAttribute('class') ?? '', text: one.textContent?.trim() ?? '', label: one.getAttribute('aria-label') ?? '' } })
/** Presses Tab, backwards with `backward`, until `reached` holds of the focused element; fails with the way it took when it never does. */
async function tabUntil(page, what, reached, backward = false) {
  // WebKit uses Option+Tab to include buttons when full keyboard access is off.
  const tab = page.context().browser()?.browserType().name() === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab'
  const trail = []
  for (let press = 0; press < 150; press++) {
    const at = await focused(page)
    if (reached(at)) return
    trail.push(at.text.slice(0, 24) || at.label.slice(0, 24) || at.tag)
    await page.keyboard.press(backward ? `Shift+${tab}` : tab)
  }
  assert.fail(`${what} is not reachable by Tab; the way was: ${trail.slice(0, 12).join(' > ')}…`)
}
const buttonNamed = (name) => (at) => at.text === name || at.label === name

/** The bundled route with the keyboard alone, at the laptop's size: Tab to the marker, Enter, and the same way through. */
async function withKeys(browser, url) {
  const person = await open(browser)
  person.tag = 'keys'
  const { page } = person
  try {
    await openExample(person, url)
    await step('keys: Tab reaches the conflict marker, and Enter opens its explanation', async () => {
      await tabUntil(page, 'the conflict marker', (at) => at.cls.includes('is-violated'))
      await page.keyboard.press('Enter')
      await page.locator('#decision-popover').waitFor()
    })
    await step('keys: Shift+Tab reaches Use the example proposal, and Enter shows the preview', async () => {
      await tabUntil(page, 'Explore alternative', buttonNamed('Explore alternative'))
      await page.keyboard.press('Enter')
      await region(page).getByRole('button', { name: 'Use the example proposal' }).waitFor()
      await tabUntil(page, 'Use the example proposal', buttonNamed('Use the example proposal'), true)
      await page.keyboard.press('Enter')
      await previewShown(person)
    })
    await step('keys: Tab and Enter switch between Original and Proposed', async () => {
      await tabUntil(page, 'Original', buttonNamed('Original'))
      await page.keyboard.press('Enter')
      await gone(person)
      assert.doesNotMatch(await page.locator('footer.statusbar').innerText(), LOCKED, 'the lock stayed with nothing drawn')
      await tabUntil(page, 'Proposed', buttonNamed('Proposed'))
      await page.keyboard.press('Enter')
      await previewShown(person)
    })
    await step('keys: Tab reaches Reject, and Enter declines the whole group; Enter on Accept restores it', async () => {
      await tabUntil(page, 'Reject', buttonNamed('Reject'))
      await page.keyboard.press('Enter')
      await panel(page).getByText('Declined. The conflict stays.').waitFor()
      assert.equal(await panel(page).getByRole('button', { name: 'Reject', pressed: true }).count(), 1, 'the linked changes need a single Reject button')
      await tabUntil(page, 'Accept', buttonNamed('Accept'))
      await page.keyboard.press('Enter')
      await previewShown(person)
    })
    await step('keys: Tab reaches Apply, Enter puts the route in place, and Tab to Undo takes it back in one step', async () => {
      await tabUntil(page, 'Apply to local draft', (at) => at.text.startsWith('Apply to local draft'))
      await page.keyboard.press('Enter')
      await page.locator('.react-flow__node[data-id="q-payments"]:not(:has(.block--preview-added))').waitFor()
      assert.equal(await drawing(page), ROUTED, 'the new route is not the one on the canvas')
      await tabUntil(page, 'Undo', buttonNamed('Undo'))
      await page.keyboard.press('Enter')
      await page.locator('.react-flow__edge[data-id="e-reporting-reads"]').waitFor({ state: 'attached' })
      assert.equal(await drawing(page), CLEAN, 'one Undo did not take the drawing back')
    })
    await step('keys: opened again from the marker, Tab reaches Discard, and Enter leaves the drawing and the history as they were', async () => {
      const viewport = page.locator('.react-flow__viewport')
      const before = await viewport.evaluate(el => el.style.transform)
      const history = await page.evaluate(() => JSON.stringify(window.sruja.diagram.getState().history))
      await page.locator('.link__decision-marker.is-violated').waitFor()
      await tabUntil(page, 'the conflict marker', (at) => at.cls.includes('is-violated'))
      await page.keyboard.press('Enter')
      await tabUntil(page, 'Explore alternative', buttonNamed('Explore alternative'))
      await page.keyboard.press('Enter')
      await region(page).getByRole('button', { name: 'Use the example proposal' }).waitFor()
      await tabUntil(page, 'Use the example proposal', buttonNamed('Use the example proposal'), true)
      await page.keyboard.press('Enter')
      await previewShown(person)
      await tabUntil(page, 'Discard', buttonNamed('Discard'))
      await page.keyboard.press('Enter')
      await gone(person)
      assert.equal(await drawing(page), CLEAN, 'Discard changed the drawing')
      assert.equal(await viewport.evaluate(el => el.style.transform), before, 'Discard left the drawing zoomed to the review')
      assert.equal(await page.evaluate(() => JSON.stringify(window.sruja.diagram.getState().history)), history, 'Discard moved the history')
    })
    await step('keys: the explanation stays after Discard; from its offer again, Escape closes it and its preview and changes nothing', async () => {
      await region(page).getByRole('button', { name: 'Use the example proposal' }).waitFor()
      await tabUntil(page, 'Use the example proposal', buttonNamed('Use the example proposal'))
      await page.keyboard.press('Enter')
      await previewShown(person)
      await page.keyboard.press('Escape')
      await page.locator('#decision-popover').waitFor({ state: 'detached' })
      await gone(person)
      assert.equal(await drawing(page), CLEAN, 'Escape changed the drawing')
      assert.doesNotMatch(await page.locator('footer.statusbar').innerText(), LOCKED, 'the lock stayed after Escape')
    })
    await step('keys: the page said nothing wrong', () => assert.deepEqual(person.problems, [], 'the page said something wrong'))
  } finally {
    await person.context.close()
  }
}

/** A stand-in for `codex exec --json`: notes its arguments and stdin, then prints, after a moment, the turn the file in its folder names. */
const STUB = `
import { appendFileSync, readFileSync } from 'node:fs'
const dir = process.env.SRUJA_STUB_DIR
let stdin = ''
for await (const chunk of process.stdin) stdin += chunk
appendFileSync(dir + '/calls.jsonl', JSON.stringify({ argv: process.argv.slice(2), stdin }) + '\\n')
const say = (event) => process.stdout.write(JSON.stringify(event) + '\\n')
say({ type: 'thread.started', thread_id: 'stub' })
say({ type: 'turn.started' })
// Long enough for the walk to act while the turn runs.
await new Promise((done) => setTimeout(done, 10_000))
say({ type: 'item.completed', item: { id: 'i2', type: 'agent_message', text: readFileSync(dir + '/reply.json', 'utf8') } })
say({ type: 'turn.completed', usage: { input_tokens: 1200, cached_input_tokens: 0, output_tokens: 80, reasoning_output_tokens: 0 } })
`
const QUESTION = 'How can Reporting get payment totals without reading the Payments DB?'
const BINDING = { decisionId: 'd1', databaseId: 'db-payments', serviceId: 'svc-payments', callerId: 'svc-reporting', connectionId: 'e-reporting-reads' }
const ROW = 'Decision d1: only Payments (svc-payments) may reach Payments DB (db-payments) directly; this connection is Reporting (svc-reporting) → Payments DB'
const SENTENCE = 'A listed violation says which permitted caller the selected connection contradicts; propose a route that does not.'

/** Starts the packaged command on the example as the linked file, with `--ask codex` and a stand-in for `codex` on its PATH, and opens its editor. */
async function linked(browser, example, phone) {
  const project = await mkdtemp(join(tmpdir(), 'sruja-reroute-'))
  await mkdir(join(project, 'architecture'))
  await writeFile(join(project, 'architecture', 'reporting-reroute.json'), JSON.stringify(example))
  const bin = join(project, 'bin')
  const stub = join(project, 'stub')
  await mkdir(bin)
  await mkdir(stub)
  await writeFile(join(stub, 'stub.mjs'), STUB)
  await writeFile(join(stub, 'reply.json'), PROPOSAL)
  await writeFile(join(bin, 'codex'), `#!/bin/sh\nexec "${process.execPath}" '${join(stub, 'stub.mjs')}' "$@"\n`, { mode: 0o755 })
  const calls = async () => (await readFile(join(stub, 'calls.jsonl'), 'utf8').catch(() => '')).split('\n').filter(Boolean).map((line) => JSON.parse(line))
  const agent = await startAgent(project, ['--link', 'architecture/reporting-reroute.json', '--no-open', '--ask', 'codex'], { PATH: `${bin}${delimiter}${process.env.PATH}`, SRUJA_STUB_DIR: stub })
  const url = await until(() => /http:\/\/127\.0\.0\.1:\d+\/#link=\S+/.exec(agent.said())?.[0], 'the command printed its address')
  const person = await open(browser, { phone })
  const { page } = person
  page.on('request', (request) => { if (request.method() === 'POST' && new URL(request.url()).pathname === '/link/ask') person.posted.push(request.postData()) })
  person.posted = []
  await page.goto(url)
  await page.getByRole('region', { name: 'Coding agent' }).getByRole('button', { name: 'Allow' }).press('Enter')
  await page.getByRole('region', { name: 'Coding agent' }).getByText('Linked to your coding agent').waitFor()
  // A phone opens the linked file on the system overview too; the drawing is one switch away.
  await toDrawing(page)
  await page.locator('.link__decision-marker.is-violated').waitFor({ state: 'attached' })
  const close = async () => { agent.end(); await person.context.close(); await rm(project, { recursive: true, force: true }) }
  return { person, agent, calls, close }
}

/** Link route: the Ask from Explore alternative names the violated binding before Send, sends it, and the proposal is reviewed in place. */
async function agentRoute(browser, example, phone) {
  const { person, agent, calls, close } = await linked(browser, example, phone)
  const { page, tag } = person
  const ask = page.getByRole('dialog', { name: 'Ask Codex' })
  const bar = page.getByRole('region', { name: 'Coding agent' })
  /** Sends one question. The Ask picks the connection as it opens, and the link refuses a request whose selection it has not received yet: that refusal is read, and sent again. Returns whether the first press was so refused. */
  const send = async (question) => {
    await ask.getByRole('textbox', { name: 'Question' }).fill(question)
    await ask.getByRole('button', { name: 'Send' }).press('Enter')
    await page.waitForTimeout(1200)
    const refused = (await ask.getByRole('button', { name: 'Stop' }).count()) === 0
    if (refused) {
      assert.match(await ask.getByRole('alert').innerText(), /Wait for the link to (update|receive your latest changes)/, 'the first Send was refused for another reason')
      await ask.getByRole('button', { name: 'Send' }).press('Enter')
    }
    await ask.getByRole('button', { name: 'Stop' }).waitFor()
    return refused
  }
  try {
    await step(`${tag}: with a client on the link, the explanation offers the Ask for the decision, and not the offline ways`, async () => {
      await explore(person)
      await region(page).getByRole('button', { name: 'Ask Codex about decision d1' }).waitFor()
      for (const name of ['Use the example proposal', 'Paste a proposal']) assert.equal(await region(page).getByRole('button', { name }).count(), 0, `${name} is offered with an agent on the link`)
    })
    await step(`${tag}: before Send, the Ask names the binding the picked connection violates and what the client receives; nothing is sent`, async () => {
      await region(page).getByRole('button', { name: 'Ask Codex about decision d1' }).click()
      await ask.getByText('Violates a decision').waitFor()
      const said = (await ask.innerText()).split('\n')
      assert(said.includes(ROW), `the row does not name the decision, the permitted caller and this connection: ${JSON.stringify(said)}`)
      assert(said.includes('e-reporting-reads'), 'the picked connection is not named')
      assert(said.some((line) => line.includes('the decision, database, service, caller and connection ids.')), 'what the client receives does not name the ids')
      assert.equal(await ask.getByRole('button', { name: 'Send' }).isDisabled(), true, 'Send is offered before a question')
      assert.deepEqual(await calls(), [], 'opening the Ask ran the client')
      assert.deepEqual(person.posted, [], 'opening the Ask posted to the link')
      await person.shot('1-disclosed')
    })
    await step(`${tag}: Send posts the binding with the question, and the prompt the command hands the client carries it beside the decision's own words`, async () => {
      // A Send before the link has the pick is refused and said; the next one goes, so one request was taken.
      const refused = await send(QUESTION)
      assert.equal(person.posted.length, refused ? 2 : 1, 'not one request was taken by the link')
      assert.deepEqual(JSON.parse(person.posted.at(-1)).violated, [BINDING], 'the request does not carry the binding')
      assert.equal(JSON.parse(person.posted.at(-1)).question, QUESTION, 'the request does not carry the question')
      await until(async () => (await calls()).length === 1, 'the client was called')
      const { stdin } = (await calls())[0]
      assert(stdin.includes(`"violated":[${JSON.stringify(BINDING)}]`), 'the prompt does not carry the binding')
      assert(stdin.includes(SENTENCE) && stdin.includes('Only Payments may directly access Payments DB'), 'the prompt does not say what a violation is for, beside the decision text')
      assert(stdin.includes(QUESTION), 'the prompt does not carry the question')
      assert.equal(await ask.getByRole('button', { name: 'Close', exact: true }).count(), 1, 'the dialog does not offer its way back while the client runs')
      await ask.getByRole('button', { name: 'Close', exact: true }).press('Enter')
      await ask.waitFor({ state: 'detached' })
    })
    await step(`${tag}: the proposal is reviewed in the explanation with its ghosts and the lock`, async () => {
      await bar.getByText('Your coding agent suggests a change.').waitFor({ timeout: 30_000 })
      await previewShown(person)
      assert.match(await panel(page).innerText(), /Reports can lag\. Reporting must tolerate duplicate events\./, 'the review does not say the proposer\'s reason')
      assert.equal(await (await agent.call('open_diagram')).value.suggestion.reason, 'Reports can lag. Reporting must tolerate duplicate events.', 'the link does not hold the suggestion')
      if (!phone) assert.match(await page.locator('footer.statusbar').innerText(), LOCKED, 'the status line does not say the drawing is only looked at')
      await person.shot('2-reviewed')
      await checkLayout(page)
    })
    await step(`${tag}: a question started on the agent bar keeps running when the explanation closes, by Edit the drawing and by Escape`, async () => {
      // On desktop, also confirm a follow-up for a different block stays running.
      if (!phone) {
        await page.locator('.react-flow__node[data-id="svc-orders"]').click()
        await until(async () => (await agent.call('open_diagram')).value.selection?.nodes?.includes('svc-orders'), 'the pick shared')
      }
      await bar.getByRole('button', { name: 'See the answer' }).press('Enter')
      await ask.getByRole('button', { name: 'Ask again' }).press('Enter')
      await send('And what would the queue cost?')
      await ask.getByRole('button', { name: 'Close', exact: true }).press('Enter')
      await ask.waitFor({ state: 'detached' })
      await editDrawing(person)
      const thinking = async () => {
        await bar.getByRole('button', { name: 'Ask', exact: true }).press('Enter')
        await ask.waitFor()
        const text = await ask.innerText()
        await ask.getByRole('button', { name: 'Close', exact: true }).press('Enter')
        await ask.waitFor({ state: 'detached' })
        return /is thinking…/.test(text) && !/You stopped this question\./.test(text)
      }
      assert.equal(await thinking(), true, 'the follow-up was ended by Edit the drawing')
      await explore(person)
      await page.locator('#decision-popover').press('Escape')
      await page.locator('#decision-popover').waitFor({ state: 'detached' })
      assert.equal(await thinking(), true, 'the follow-up was ended by closing the explanation')
      await bar.getByRole('button', { name: 'Ask', exact: true }).press('Enter')
      await ask.getByRole('button', { name: 'Stop' }).press('Enter')
      await ask.getByText(/stopped/).waitFor()
      await ask.getByRole('button', { name: 'Close', exact: true }).press('Enter')
    })
    await step(`${tag}: the link ends cleanly, and the page said nothing wrong`, async () => {
      await bar.getByRole('button', { name: 'Stop', exact: true }).press('Enter')
      await bar.getByText('The link to your coding agent has ended').waitFor()
      assert.deepEqual(person.problems, [], 'the page said something wrong')
    })
  } finally {
    await close()
  }
}

/** The example with a recorded step on the connection the reroute removes, and a decision nobody has bound, about the drawing itself. */
async function copyWithStep() {
  const example = JSON.parse(await readFile(new URL('../docs/examples/reporting-reroute.json', import.meta.url), 'utf8'))
  return {
    ...example,
    flows: [{ id: 'flow-1', name: 'Build a statement', steps: [{ id: 's1', type: 'message', edge: 'e-reporting-reads', caption: 'Read the charge records' }] }],
    decisions: [...example.decisions, { id: 'd2', target: 'diagram', statement: 'Statements may lag by a day', status: 'accepted' }],
  }
}

/** Warning route: on a copy with a recorded step, the same proposal is warned about rather than drawn, and the canvas stays editable. */
async function warningRoute(browser, url) {
  const person = await open(browser)
  const { page, tag } = person
  const revision = () => page.evaluate(async () => {
    const bytes = new TextEncoder().encode(JSON.stringify(window.sruja.diagram.getState().model, null, 2) + '\n')
    return 'sha256:' + [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('')
  })
  const paste = async (patch) => {
    await region(page).getByRole('button', { name: 'Paste a proposal' }).click()
    await region(page).getByRole('textbox', { name: 'Reply from the chat or agent' }).fill(JSON.stringify({ baseRevision: await revision(), proposal: patch }))
    await region(page).getByRole('button', { name: 'Check proposal' }).click()
  }
  const check = page.getByRole('button', { name: 'Check this decision against the drawing' })
  const settings = page.getByRole('tab', { name: 'Diagram settings' })
  try {
    await step(`${tag}: a copy with a recorded step and an unbound decision opens, and offers the decision's check while nothing is previewed`, async () => {
      await page.goto(url)
      await page.locator('.canvas-empty').waitFor()
      await page.locator('.topbar__home, .topbar__diagram[aria-haspopup="dialog"]').first().click()
      await page.locator('#diagram-file').setInputFiles({ name: 'reporting-reroute-copy.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(await copyWithStep())) })
      await page.getByRole('dialog').waitFor({ state: 'detached' })
      await page.locator('.link__decision-marker.is-violated').waitFor()
      await page.getByRole('button', { name: 'Review panel' }).click()
      await settings.click()
      await check.waitFor()
    })
    await step(`${tag}: the copy is not the example, so the bundled proposal is not offered and the paste is`, async () => {
      await explore(person)
      await region(page).getByRole('button', { name: 'Paste a proposal' }).waitFor()
      assert.equal(await region(page).getByRole('button', { name: 'Use the example proposal' }).count(), 0, 'the bundled proposal is offered on a copy')
    })
    await step(`${tag}: pasted with the copy's own revision, the proposal is warned about: the step that travels the removed connection, with Show in Flows`, async () => {
      await paste(PATCH)
      await panel(page).getByRole('status').filter({ hasText: 'travels along "e-reporting-reads"' }).waitFor()
      assert.match(await panel(page).innerText(), /Show in Flows/, 'the warning does not offer Show in Flows')
      await gone(person)
      assert.equal(await panel(page).getByRole('button', { name: 'Proposed', exact: true }).count(), 0, 'a warning offers the toggle')
      assert.doesNotMatch(await page.locator('footer.statusbar').innerText(), LOCKED, 'a warning locked the drawing')
      assert.equal(await check.count(), 1, 'a warning took the decision\'s check away')
      await panel(page).getByRole('heading', { name: 'Pasted proposal' }).waitFor()
      await person.shot('1-warning')
    })
    await step(`${tag}: the canvas stays editable: a drag moves a block, and Undo takes it back`, async () => {
      const block = page.locator('.react-flow__node[data-id="svc-orders"]')
      const before = await block.boundingBox()
      await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2)
      await page.mouse.down()
      await page.mouse.move(before.x + before.width / 2 + 60, before.y + before.height / 2 + 40, { steps: 6 })
      await page.mouse.up()
      assert.notEqual((await block.boundingBox()).y, before.y, 'the drag did not move the block')
      await page.getByRole('button', { name: 'Undo', exact: true }).click()
      await page.waitForFunction((y) => document.querySelector('.react-flow__node[data-id="svc-orders"]').getBoundingClientRect().y === y, before.y)
      // Deselect the dragged block on an open spot of the pane so the inspector tab returns to Diagram settings below.
      const clearSpot = await page.evaluate(() => {
        const pane = document.querySelector('.react-flow__pane')
        const rect = pane.getBoundingClientRect()
        for (let y = rect.top + 80; y < rect.bottom - 80; y += 40) {
          for (let x = rect.left + 80; x < rect.right - 80; x += 40) {
            if (document.elementFromPoint(x, y) === pane) return { x, y }
          }
        }
        return null
      })
      assert(clearSpot, 'no open spot on the canvas to clear the selection')
      await page.mouse.click(clearSpot.x, clearSpot.y)
    })
    await step(`${tag}: Show in Flows opens the Flows tab on the scenario whose step travels the connection`, async () => {
      await panel(page).getByRole('button', { name: 'Show in Flows' }).click()
      await page.locator('#tab-flows[aria-selected="true"]').waitFor()
      await page.locator('section.flows__editor[aria-label="Scenario Build a statement"]').waitFor()
    })
    await step(`${tag}: with a preview shown, the unbound decision offers no check; Edit the drawing brings the check back`, async () => {
      await editDrawing(person)
      await explore(person)
      await paste({ patchVersion: 1, operations: PATCH.operations.filter((op) => op.op === 'add' && (op.target === 'block' || op.value.id === 'e-publish')) })
      await page.locator('.react-flow__node[data-id="q-payments"] .block--preview-added').waitFor()
      // Wait for attachment because Chromium treats masked SVG <g> wrappers with zero height or pointer-events: none as hidden.
      await page.locator('.edge--preview-added').waitFor({ state: 'attached' })
      assert((await page.locator('.edge--preview-added path.react-flow__edge-path').evaluate((path) => path.getTotalLength())) > 0, 'the ghost connection line has zero length')
      assert.match(await page.locator('footer.statusbar').innerText(), LOCKED, 'the preview did not lock the drawing')
      await settings.click()
      await page.locator('.decisions__one').filter({ hasText: 'Statements may lag by a day' }).waitFor()
      assert.equal(await check.count(), 0, 'the decision offers its check while a preview is shown')
      await editDrawing(person)
      await check.waitFor()
      assert.equal(await drawing(page), CLEAN, 'the pasted preview changed the drawing')
    })
    await step(`${tag}: the page said nothing wrong`, () => assert.deepEqual(person.problems, [], 'the page said nothing wrong'))
  } finally {
    await person.context.close()
  }
}

/** The whole walk: the bundled route in its four passes, the link route at both sizes, and the warning route. */
export async function checkReroutePreview(browser) {
  await promisify(execFile)(process.execPath, ['scripts/build-cli.mjs'])
  const example = JSON.parse(await readFile(new URL('../docs/examples/reporting-reroute.json', import.meta.url), 'utf8'))
  const vite = await createServer({ server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' })
  try {
    await vite.listen()
    const url = vite.resolvedUrls.local[0]
    // The first page load compiles the whole app on demand; that is nobody's wait to sit in.
    const warm = await browser.newPage()
    await warm.goto(`${url}${EXAMPLE}`, { waitUntil: 'load' })
    await warm.close()
    if (process.env.SMOKE_SHOTS) await mkdir(process.env.SMOKE_SHOTS, { recursive: true })
    for (const [name, route] of [
      ['bundled, laptop', () => bundled(browser, url)],
      ['bundled, phone', () => bundled(browser, url, { phone: true })],
      ['bundled, keyboard alone', () => withKeys(browser, url)],
      ['bundled, reduced motion', () => bundled(browser, url, { reducedMotion: 'reduce' })],
      ['bundled, network off', () => bundled(browser, url, { offline: true })],
      ['link, laptop', () => agentRoute(browser, example, false)],
      ['link, phone', () => agentRoute(browser, example, true)],
      ['warning route, laptop', () => warningRoute(browser, url)],
    ]) {
      const started = performance.now()
      console.log(name)
      await route()
      console.log(`${name}: ${((performance.now() - started) / 1000).toFixed(1)} s`)
    }
  } finally {
    await vite.close()
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const BROWSER = process.env.SMOKE_BROWSER ?? 'webkit'
  const engine = { chromium, webkit }[BROWSER]
  assert(engine, `SMOKE_BROWSER names no engine this smoke speaks: "${BROWSER}" (speak chromium or webkit)`)
  const browser = await engine.launch()
  try {
    await checkReroutePreview(browser)
  } finally {
    await browser.close()
  }
}
