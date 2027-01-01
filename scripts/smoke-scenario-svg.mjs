/*
 * A smoke of the scenario's Animated SVG export in the browser `SMOKE_BROWSER` names (WebKit when it
 * names nothing): the file the emitter writes is fed to a page as an `<img src="data:image/svg+xml,…">`
 * and inlined into another one, and the smoke holds what a viewer sees against the shared timeline of
 * `src/model/scenarioTimeline.ts`. Nothing is served or built: the `.ts` sources are imported here, the
 * file is generated in this process, and `page.setContent` hands it to the browser.
 *
 * What is checked:
 * - The file plays in an `<img>`: a screenshot about 0.3 s after the image decodes and one about 6 s
 *   later differ. (The brief's second instant, 2.5 s, lands inside the fixture's first step — an intro
 *   that holds 4.8 s with nothing moving — so that pair is one picture by construction; 6 s sits inside
 *   the first travelling step. The brief's pair was measured byte-identical in Chromium.)
 * - The dot is where the shared timeline says. The file is inlined, paused with `pauseAnimations()`,
 *   and driven with `setCurrentTime()` — whose argument, like `getCurrentTime()`, is in SECONDS — and
 *   the dot's rendered centre is held to `pointAlongRoute(route, dotProgressAt(travel, t − step.startMs))`
 *   within 0.5 units at the start, middle and end of each travel's first run, for `gateway->orders`
 *   (the smooth default), `orders->db` (curved) and `orders->queue` (straight), and around the run
 *   boundary at `startMs + 1600 − 1, + 1600, + 1600 + 1` for the steps whose hold is 3 s. (The brief
 *   names "the message step whose hold is 3 s"; in the fixture as built the steps that hold exactly
 *   3 s are the response, the timeout and the retry, and they are the ones checked here.)
 *
 *   How the dot is read: `getScreenCTM()` of the dot itself leaves out the `animateMotion` transform
 *   (probed in Chromium, WebKit and Firefox), so the circle's `getBoundingClientRect()` centre is
 *   mapped into SVG user units through the inverse of the root's own screen CTM. After each
 *   `setCurrentTime` the run settles for two animation frames before reading, as Chromium samples a
 *   paused document a frame behind the seek.
 *
 *   The instant `startMs + 1600` itself is where a repeating run hands back to its start and the file
 *   carries two key times standing together. SVG leaves the value at a duplicated key time undefined,
 *   and an engine renders one or the other boundary there depending on which frame the read lands on
 *   (both were seen), while `dotProgressAt` reads the reset. The ±1 ms neighbours pin the jump to
 *   those 0.5 units; at the instant itself the smoke accepts either run boundary and says which one
 *   the engine picked. If an engine ever places the dot outside both, that is a defect worth
 *   stopping for.
 * - Reduced motion freezes the file where it is inlined: in a `reducedMotion: 'reduce'` context,
 *   screenshots taken at instants where the live file changes a connection's colour, greys a block
 *   and moves the dot are identical, and every dot's computed `display` is `none`.
 *
 * Run `SMOKE_BROWSER=chromium|firefox|webkit node scripts/smoke-scenario-svg.mjs` (WebKit when the
 * variable is unset). The browsers are the ones Playwright keeps:
 * `npx playwright install chromium webkit firefox`. Firefox on a Mac of the newest round needs
 * `CFFIXED_USER_HOME` pointed at a directory of its own to start (`scripts/smoke-webkit.mjs`
 * documents the same workaround).
 *
 * The smoke imports `scenarioModel()` from `src/testing/scenarioFixture.ts`, whose chain reaches
 * `src/testing/fixtures.ts` — a Vitest file whose top level calls Vite's `import.meta.glob` for a
 * fixture the smoke never opens. Node has no such API, so a module hook rewrites that one line to
 * `undefined` before the import, and no source file is touched.
 */
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { mkdtemp, rm } from 'node:fs/promises'
import { readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { chromium, firefox, webkit } from 'playwright'

const ENGINES = { chromium, firefox, webkit }
const LABELS = { chromium: 'Chromium', firefox: 'Firefox', webkit: 'WebKit' }
const BROWSER = process.env.SMOKE_BROWSER ?? 'webkit'
const engine = ENGINES[BROWSER]
assert(engine, `SMOKE_BROWSER names no engine this smoke speaks: "${BROWSER}" (speak chromium, firefox or webkit)`)
const LABEL = LABELS[BROWSER]

// execFile in its callback shape keeps no promise; this one holds the door until the rules are cleared.
const run = promisify(execFile)

registerHooks({
  load(url, context, next) {
    if (url.endsWith('src/testing/fixtures.ts')) {
      const source = readFileSync(new URL(url), 'utf8').replace(
        /const trapText = import\.meta\.glob\([^\n]*\)\['\.\/trap\.json'\]/,
        'const trapText = undefined',
      )
      return { format: 'module-typescript', source, shortCircuit: true }
    }
    return next(url, context)
  },
})

const [
  { scenarioSvgOf, scenarioStillSvgOf, scenarioIdPrefix },
  { timelineOf, PLAYER_HOLD_FLOOR_MS, EXPORT_MAX_MS, TRAVEL_CURVES, dotProgressAt },
  { routesOf },
  { scenarioModel, hostileScenarioModel },
  { core },
  { pointAlongRoute },
] = await Promise.all([
  import('../src/io/scenarioSvg.ts'),
  import('../src/model/scenarioTimeline.ts'),
  import('../src/canvas/routing.ts'),
  import('../src/testing/scenarioFixture.ts'),
  import('../src/packs/core/manifest.ts'),
  import('../src/canvas/edgeCurves.ts'),
])

// The colours of `src/io/exports.test.ts`, which does not export them.
const colours = {
  canvas: '#f5f6f8', panel: '#ffffff', ink: '#15181e', inkSoft: '#667085', linkWords: '#3b4252',
  line: '#d2d7e0', link: '#9aa3b2', accent: '#4f6bed', accentSoft: '#edf1fe', font: 'sans-serif',
  groups: { region: '#0d8096', zone: '#2f9e6e', cluster: '#117a8b', project: '#4f6bed', network: '#7a5af8', team: '#d98e04', generic: '#64748b' },
}
// The dark counterparts, as `coloursOf('dark')` reads them from the design tokens.
const darkColours = {
  canvas: '#0f1218', panel: '#161a22', ink: '#e8eaf0', inkSoft: '#8a91a0', linkWords: '#9098a7',
  line: '#2a2f39', link: '#6a7383', accent: '#7d95f4', accentSoft: 'rgba(125, 149, 244, 0.16)', font: 'sans-serif',
  groups: { region: '#4fc3d9', zone: '#4cc08c', cluster: '#56c8d8', project: '#8fa4f6', network: '#a48ffb', team: '#ecb24a', generic: '#8792a6' },
}
const rgb = (hex) => {
  const number = Number.parseInt(hex.slice(1), 16)
  return `rgb(${(number >> 16) & 255}, ${(number >> 8) & 255}, ${number & 255})`
}

const { model, homeId, flow } = scenarioModel()
const file = scenarioSvgOf(
  model, homeId, [core], flow,
  { look: 'light', scale: 1, floorMs: PLAYER_HOLD_FLOOR_MS, maxMs: EXPORT_MAX_MS },
  colours, null,
)
const dataUrl = `data:image/svg+xml;base64,${Buffer.from(file, 'utf8').toString('base64')}`

// The travels the emitter wrote one dot for, in the file's own order, with their routes.
const timeline = timelineOf(model, homeId, flow, { floorMs: PLAYER_HOLD_FLOOR_MS, maxMs: EXPORT_MAX_MS, finalHoldMs: 0 })
const routes = routesOf(model, undefined, [core])
const dots = []
for (const step of timeline.steps) {
  for (const travel of step.frame.travelling) {
    const route = routes.get(travel.edge)
    if (route === undefined) continue
    dots.push({ index: dots.length, step, travel, route })
  }
}

/** Whether a run boundary the smoke lands on exactly carries two key times with different values there (the ambiguous one). */
function boundaryIsAmbiguous(travel, elapsed) {
  const curve = travel.back ? TRAVEL_CURVES.back : TRAVEL_CURVES[travel.kind]
  if (curve.freeze || elapsed <= 0) return false
  return curve.points[0][1] !== curve.points.at(-1)[1] && elapsed % 1600 === 0
}

/** Launches the run's engine; Firefox on a Mac of the newest round needs its own CoreFoundation home to start. */
async function launchBrowser() {
  if (engine !== firefox || process.platform !== 'darwin' || process.env.CFFIXED_USER_HOME !== undefined) {
    return { browser: await engine.launch(), putDown: async () => {} }
  }
  const home = await mkdtemp(join(tmpdir(), 'smoke-scenario-firefox-home-'))
  const browser = await engine.launch({ env: { ...process.env, CFFIXED_USER_HOME: home } })
  return {
    browser,
    putDown: async () => {
      // Firefox writes the home with a "deny delete" rule; the rules are cleared before the tree goes.
      try {
        await run('chmod', ['-R', '-N', home])
        await rm(home, { recursive: true, force: true })
      } catch {
        await new Promise((settled) => setTimeout(settled, 250))
        await run('chmod', ['-R', '-N', home])
        await rm(home, { recursive: true, force: true })
      }
    },
  }
}

const { browser, putDown } = await launchBrowser()
try {
  // --- The file as an <img>: the picture moves of its own accord.
  {
    const page = await browser.newPage({ viewport: { width: 1000, height: 700 } })
    await page.setContent(`<!doctype html><html><body style="margin:0"><img id="clip" src="${dataUrl}"></body></html>`)
    const img = page.locator('img#clip')
    await img.evaluate((el) => el.decode())
    const begun = Date.now()
    const shotAt = async (ms) => {
      const rest = ms - (Date.now() - begun)
      if (rest > 0) await page.waitForTimeout(rest)
      return img.screenshot()
    }
    const early = await shotAt(300)
    const late = await shotAt(6000)
    assert(!early.equals(late), `${LABEL}: the <img> screenshots at 0.3 s and 6.0 s are identical (${early.length} and ${late.length} bytes) — the file does not play as an image`)
    console.log(`${LABEL}: the file plays in an <img> — the screenshots at 0.3 s and 6.0 s differ (${early.length} → ${late.length} bytes).`)
    await page.close()
  }

  // --- The file inlined: the dot against the shared timeline.
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } })
  await page.setContent(`<!doctype html><html><body style="margin:0">${file}</body></html>`)
  await page.evaluate(() => document.querySelector('svg').pauseAnimations())

  /** Seeks the paused clock (seconds!) to `t`, lets the render settle, and reads the dot's centre in user units. */
  const readDotAt = async (t, index) => {
    const read = await page.evaluate(([ms, k]) => {
      const svg = document.querySelector('svg')
      svg.pauseAnimations()
      svg.setCurrentTime(ms / 1000)
      return new Promise((done) => {
        requestAnimationFrame(() => requestAnimationFrame(() => {
          const circle = document.querySelectorAll('.anim-dot')[k].querySelector('circle')
          const box = circle.getBoundingClientRect()
          const point = svg.createSVGPoint()
          point.x = box.left + box.width / 2
          point.y = box.top + box.height / 2
          const there = point.matrixTransform(svg.getScreenCTM().inverse())
          done({ clock: svg.getCurrentTime() * 1000, x: there.x, y: there.y })
        }))
      })
    }, [t, index])
    assert(Math.abs(read.clock - t) < 0.5, `${LABEL}: the seek to ${t} ms landed the clock at ${read.clock.toFixed(2)} ms`)
    return { x: read.x, y: read.y }
  }

  const worst = { units: 0 }
  const hold = async (what, t, index, expected, also) => {
    const got = await readDotAt(t, index)
    const away = Math.hypot(got.x - expected.x, got.y - expected.y)
    if (also === undefined) {
      assert(away <= 0.5, `${LABEL}: ${what} at ${t} ms: the dot stands at (${got.x.toFixed(2)}, ${got.y.toFixed(2)}), ${away.toFixed(2)} units from the timeline's (${expected.x.toFixed(2)}, ${expected.y.toFixed(2)})`)
      if (away > worst.units) worst.units = away
      return
    }
    // The duplicated key time's own instant: SVG leaves its value open, so either run boundary holds.
    const other = Math.hypot(got.x - also.x, got.y - also.y)
    assert(
      Math.min(away, other) <= 0.5,
      `${LABEL}: ${what} at ${t} ms: the dot stands at (${got.x.toFixed(2)}, ${got.y.toFixed(2)}) — ${away.toFixed(2)} units from the reset (${expected.x.toFixed(2)}, ${expected.y.toFixed(2)}) and ${other.toFixed(2)} from the outgoing point (${also.x.toFixed(2)}, ${also.y.toFixed(2)})`,
    )
    console.log(`${LABEL}: ${what} at ${t} ms: within 0.5 — the engine renders the ${away <= 0.5 ? 'reset' : 'outgoing'} value at the instant (${Math.min(away, other).toFixed(2)} units off it).`)
  }

  const place = (dot, elapsed) => pointAlongRoute(dot.route, dotProgressAt({ kind: dot.travel.kind, back: dot.travel.back }, elapsed))
  const named = { 'gateway->orders': 'smooth', 'orders->db': 'curved', 'orders->queue': 'straight' }
  const stepOf = (elapsed) => (elapsed === 0 ? 'start' : elapsed === 800 ? 'middle' : 'end')

  // The start, middle and end of each travel's first run, for the three named connections.
  const byConnection = new Map()
  for (const dot of dots) {
    if (!(dot.travel.edge in named)) continue
    for (const elapsed of [0, 800, 1600]) {
      const t = dot.step.startMs + elapsed
      const say = `the ${named[dot.travel.edge]} ${dot.travel.kind}${dot.travel.back ? ' (back)' : ''} dot's first run`
      if (boundaryIsAmbiguous(dot.travel, elapsed)) {
        await hold(`${say} end`, t, dot.index, place(dot, elapsed - 1), place(dot, elapsed))
      } else {
        await hold(`${say} ${stepOf(elapsed)}`, t, dot.index, place(dot, elapsed))
      }
    }
    byConnection.set(dot.travel.edge, [...(byConnection.get(dot.travel.edge) ?? []), `${dot.travel.kind}${dot.travel.back ? ' back' : ''}`])
  }
  for (const [edge, kinds] of byConnection) {
    console.log(`${LABEL}: the ${edge} (${named[edge]}) dots — ${kinds.join(' and ')} — sit on the shared timeline at the start, middle and end of each first run.`)
  }

  // The run boundary at startMs + 1600 − 1, + 1600, + 1600 + 1 for the steps whose hold is 3 s.
  const held3s = dots.filter((dot) => dot.step.holdMs === 3000)
  assert(held3s.length > 0, `${LABEL}: no travel's step holds 3 s — the fixture's timeline has changed`)
  for (const dot of held3s) {
    const say = `the ${named[dot.travel.edge]} ${dot.travel.kind}${dot.travel.back ? ' (back)' : ''} dot of the ${dot.step.holdMs / 1000} s step`
    const at = dot.step.startMs + 1600
    const before = await readDotAt(at - 1, dot.index)
    const want = place(dot, 1599)
    const off = Math.hypot(before.x - want.x, before.y - want.y)
    assert(off <= 0.5, `${LABEL}: ${say} at ${at - 1} ms: the dot stands at (${before.x.toFixed(2)}, ${before.y.toFixed(2)}), ${off.toFixed(2)} units from the timeline's (${want.x.toFixed(2)}, ${want.y.toFixed(2)})`)
    const after = await readDotAt(at + 1, dot.index)
    const reset = place(dot, 1601)
    const back = Math.hypot(after.x - reset.x, after.y - reset.y)
    assert(back <= 0.5, `${LABEL}: ${say} at ${at + 1} ms: the dot stands at (${after.x.toFixed(2)}, ${after.y.toFixed(2)}), ${back.toFixed(2)} units from the reset (${reset.x.toFixed(2)}, ${reset.y.toFixed(2)})`)
    await hold(`${say} at the boundary itself`, at, dot.index, place(dot, 1600), place(dot, 1599))
    console.log(`${LABEL}: ${say} hands back between ${at - 1} and ${at + 1} ms (both neighbours within 0.5 — ${off.toFixed(2)} and ${back.toFixed(2)} units off them).`)
  }

  // --- The file inlined under reduced motion: nothing moves, and no dot is rendered.
  const still = await browser.newContext({ reducedMotion: 'reduce' })
  const calm = await still.newPage({ viewport: { width: 1000, height: 700 } })
  await calm.setContent(`<!doctype html><html><body style="margin:0">${file}</body></html>`)
  // Instants where the live file would change a connection's colour, grey a block, and move the dot.
  const shots = []
  for (const at of [5000, 21600, 6000]) {
    await calm.evaluate((ms) => {
      const svg = document.querySelector('svg')
      svg.pauseAnimations()
      svg.setCurrentTime(ms / 1000)
      return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
    }, at)
    shots.push(await calm.screenshot())
  }
  assert(shots[0].equals(shots[1]) && shots[1].equals(shots[2]), `${LABEL}: under reduced motion the screenshots at 5000, 21600 and 6000 ms differ (${shots.map((one) => one.length).join(', ')} bytes) — the freeze does not hold`)
  console.log(`${LABEL}: under reduced motion the screenshots at the colour, grey and dot instants are identical (${shots[0].length} bytes each).`)
  const hidden = await calm.evaluate(() => [...document.querySelectorAll('.anim-dot')].map((dot) => getComputedStyle(dot).display))
  assert(hidden.every((one) => one === 'none'), `${LABEL}: under reduced motion the dots are not display: none but ${[...new Set(hidden)].join(', ')}`)
  console.log(`${LABEL}: under reduced motion every dot's computed display is none (${hidden.length} dots).`)
  await still.close()

  // --- The file a reader named: it parses as XML, and the script in its id does not run when the file is opened.
  const hostile = hostileScenarioModel()
  const hostileFile = scenarioSvgOf(
    hostile.model, hostile.homeId, [core], hostile.flow,
    { look: 'light', scale: 1, floorMs: PLAYER_HOLD_FLOOR_MS, maxMs: EXPORT_MAX_MS },
    colours, null,
  )
  {
    const inspector = await browser.newPage({ viewport: { width: 400, height: 300 } })
    await inspector.setContent('<!doctype html><html><body></body></html>')
    const parsed = await inspector.evaluate((markup) => {
      const doc = new DOMParser().parseFromString(markup, 'image/svg+xml')
      return { bad: doc.querySelector('parsererror') !== null, blocks: doc.querySelectorAll('[data-block]').length }
    }, hostileFile)
    assert(!parsed.bad, `${LABEL}: the hostile file raises a parsererror as image/svg+xml (${parsed.blocks} blocks read from ${hostileFile.length} bytes)`)
    assert(parsed.blocks === 4, `${LABEL}: the hostile file parses but reads ${parsed.blocks} blocks instead of 4`)
    const opened = await browser.newPage({ viewport: { width: 400, height: 300 } })
    await opened.goto(`data:image/svg+xml;base64,${Buffer.from(hostileFile, 'utf8').toString('base64')}`)
    const pwned = await opened.evaluate(() => window.pwned)
    assert(pwned === undefined, `${LABEL}: the script inside the hostile id ran when the file was opened (window.pwned = ${JSON.stringify(pwned)})`)
    console.log(`${LABEL}: the hostile file parses as image/svg+xml with no parsererror (4 blocks read), and the script in its id does not run when the file is opened.`)
    await inspector.close()
    await opened.close()
  }

  // --- An Auto file beside a Light file under a dark appearance: each keeps its own look.
  {
    const other = { ...flow, id: 'beside', name: 'Light beside it' }
    const autoScope = `s${scenarioIdPrefix(homeId, flow.id)}`
    const lightScope = `s${scenarioIdPrefix(homeId, other.id)}`
    const autoFile = scenarioSvgOf(
      model, homeId, [core], flow,
      { look: 'auto', scale: 1, floorMs: PLAYER_HOLD_FLOOR_MS, maxMs: EXPORT_MAX_MS },
      colours, darkColours,
    )
    const lightFile = scenarioSvgOf(
      model, homeId, [core], other,
      { look: 'light', scale: 1, floorMs: PLAYER_HOLD_FLOOR_MS, maxMs: EXPORT_MAX_MS },
      colours, null,
    )
    const darkTime = await browser.newContext({ colorScheme: 'dark', viewport: { width: 1200, height: 800 } })
    const beside = await darkTime.newPage()
    await beside.setContent(`<!doctype html><html><body style="margin:0">${autoFile}${lightFile}</body></html>`)
    const read = await beside.evaluate(([auto, light, travelled]) => {
      const fillOf = (scope) => getComputedStyle(document.querySelector(`svg.${scope} .background`)).fill
      const strokeOf = (scope, id) => getComputedStyle(document.querySelector(`svg.${scope} path[id="${id}"]`)).stroke
      return { autoBg: fillOf(auto), lightBg: fillOf(light), travelled: strokeOf(auto, travelled) }
    }, [autoScope, lightScope, `${scenarioIdPrefix(homeId, flow.id)}e1`])
    assert.equal(read.lightBg, rgb(colours.canvas), `${LABEL}: under a dark appearance the Light file's background reads ${read.lightBg}, not the light canvas it was drawn in (${rgb(colours.canvas)})`)
    assert.notEqual(read.travelled, rgb(colours.link), `${LABEL}: under a dark appearance the Auto file's travelled connection rests in the light link colour (${read.travelled}; light link ${rgb(colours.link)})`)
    console.log(`${LABEL}: under a dark appearance the Light file's background stays ${read.lightBg} and the Auto file's travelled connection reads ${read.travelled}, not the light link ${rgb(colours.link)}.`)
    await darkTime.close()
  }

  // --- Under reduced motion the inlined animation shows the still caption, and the still shows it in an <img>.
  {
    const stillFile = scenarioStillSvgOf(model, homeId, [core], flow, { look: 'light', scale: 1 }, colours, null)
    const calm2 = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1000, height: 700 } })
    const quiet = await calm2.newPage()
    await quiet.setContent(`<!doctype html><html><body style="margin:0">${file}</body></html>`)
    const caption = await quiet.evaluate(() => {
      const line = document.querySelector('.anim-still')
      return { shown: getComputedStyle(line).display, words: line.textContent }
    })
    assert(caption.shown === 'inline', `${LABEL}: under reduced motion the inlined file's still caption computes to display: ${caption.shown}`)
    assert(caption.words.includes('Place an order · 11 steps'), `${LABEL}: under reduced motion the still caption reads "${caption.words}"`)
    console.log(`${LABEL}: under reduced motion the inlined file shows its still caption ("${caption.words}", display ${caption.shown}).`)
    // The still as an image: the caption is drawn, held against the same picture with the line taken out.
    const bare = stillFile.replace(/<g class="anim-still">[\s\S]*?<\/g>/, '')
    const shots = []
    for (const [name, markup] of [['with', stillFile], ['without', bare]]) {
      const at = await browser.newPage({ viewport: { width: 1000, height: 700 } })
      await at.setContent(`<!doctype html><html><body style="margin:0"><img id="still" src="data:image/svg+xml;base64,${Buffer.from(markup, 'utf8').toString('base64')}"></body></html>`)
      await at.evaluate(() => document.querySelector('img#still').decode())
      shots.push({ name, shot: await at.locator('img#still').screenshot() })
      await at.close()
    }
    assert(!shots[0].shot.equals(shots[1].shot), `${LABEL}: the still in an <img> draws the same pixels with and without its caption (${shots[0].shot.length} and ${shots[1].shot.length} bytes) — the caption is not shown`)
    console.log(`${LABEL}: the still in an <img> draws its caption (${shots[0].shot.length} bytes with it, ${shots[1].shot.length} without).`)
    await calm2.close()
  }

  // --- An Auto still in a dark viewer: the words of the blocks turn with it, in an <img> and inlined.
  {
    const stillAuto = scenarioStillSvgOf(model, homeId, [core], flow, { look: 'auto', scale: 1 }, colours, darkColours)
    const darkView = await browser.newContext({ colorScheme: 'dark', viewport: { width: 1000, height: 700 } })

    // Inlined, the sheet's rules are the page's rules: the block words and the ground read the dark colours.
    const inline = await darkView.newPage()
    await inline.setContent(`<!doctype html><html><body style="margin:0">${stillAuto}</body></html>`)
    const read = await inline.evaluate(() => {
      const words = document.querySelector('[data-block] text')
      return {
        words: words ? getComputedStyle(words).fill : '(no block words found)',
        ground: getComputedStyle(document.querySelector('.background')).fill,
        wrappers: document.querySelectorAll('[data-block]').length,
      }
    })
    assert(read.wrappers > 0, `${LABEL}: the auto still carries no block wrappers for the dark rules to reach`)
    assert.equal(read.words, rgb(darkColours.ink), `${LABEL}: under a dark appearance the inlined auto still's block words read ${read.words}, not the dark ink ${rgb(darkColours.ink)}`)
    assert.equal(read.ground, rgb(darkColours.canvas), `${LABEL}: under a dark appearance the inlined auto still's ground reads ${read.ground}, not the dark canvas ${rgb(darkColours.canvas)}`)
    console.log(`${LABEL}: under a dark appearance the inlined auto still reads block words ${read.words} on ${read.ground} (${read.wrappers} block wrappers).`)
    await inline.close()

    // As an <img> the file paints by its own rules alone; the shot is the evidence, and it is held
    // against the same still with its dark block taken out, so a shot that ignores the sheet cannot pass.
    const withoutDark = stillAuto.replace(/@media \(prefers-color-scheme: dark\) \{[\s\S]*?\n\}/, '')
    assert(withoutDark !== stillAuto, `${LABEL}: the auto still's dark block could not be taken out for the comparison`)
    const shots = []
    for (const [name, markup] of [['still', stillAuto], ['bare', withoutDark]]) {
      const at = await darkView.newPage({ viewport: { width: 1000, height: 700 } })
      await at.setContent(`<!doctype html><html><body style="margin:0"><img id="still" src="data:image/svg+xml;base64,${Buffer.from(markup, 'utf8').toString('base64')}"></body></html>`)
      await at.evaluate(() => document.querySelector('img#still').decode())
      shots.push({ name, shot: await at.locator('img#still').screenshot() })
      await at.close()
    }
    assert(!shots[0].shot.equals(shots[1].shot), `${LABEL}: the auto still in an <img> paints the same pixels with and without its dark block (${shots[0].shot.length} and ${shots[1].shot.length} bytes) — an image ignores the dark rules here`)
    console.log(`${LABEL}: the auto still in an <img> paints its dark rules (${shots[0].shot.length} bytes with them, ${shots[1].shot.length} without).`)
    if (BROWSER === 'webkit') writeFileSync(new URL('../docs/superpowers/scenario-svg-still-auto-dark-webkit.png', import.meta.url), shots[0].shot)
    await darkView.close()
  }

  // --- The timeout's clock: at the end of its run the arc is painted to its end on the path's own length.
  {
    const timeout = dots.find((dot) => dot.travel.kind === 'timeout' && !dot.travel.back)
    assert(timeout, `${LABEL}: the fixture's timeline has no timeout travel for the clock to follow`)
    const at = await browser.newPage({ viewport: { width: 1000, height: 700 } })
    await at.setContent(`<!doctype html><html><body style="margin:0">${file}</body></html>`)
    const readClock = async (ms) =>
      at.evaluate(([t]) => {
        const svg = document.querySelector('svg')
        svg.pauseAnimations()
        svg.setCurrentTime(t / 1000)
        return new Promise((done) => {
          requestAnimationFrame(() => requestAnimationFrame(() => {
            const fill = document.querySelector('.anim-clock-fill')
            done({
              dash: (fill && getComputedStyle(fill).strokeDasharray || '').match(/[\d.]+/g)?.map(Number) ?? [],
              normalised: fill ? fill.getAttribute('pathLength') : '(no clock)',
            })
          }))
        })
      }, [ms])
    const begun = await readClock(timeout.step.startMs)
    assert(begun.dash.length === 2 && Math.abs(begun.dash[0]) < 0.01 && Math.abs(begun.dash[1] - 60) < 0.01, `${LABEL}: at ${timeout.step.startMs} ms the clock reads ${JSON.stringify(begun.dash)}, not an unpainted 0 60`)
    assert.equal(begun.normalised, null, `${LABEL}: the clock arc carries pathLength="${begun.normalised}" — the presenter's dash pattern is read on a normalised length`)
    const end = Math.min(timeout.step.startMs + 1600, timeout.step.startMs + timeout.step.holdMs)
    const done = await readClock(end)
    assert(done.dash.length === 2 && Math.abs(done.dash[0] - 15) < 0.01 && Math.abs(done.dash[1] - 45) < 0.01, `${LABEL}: at ${end} ms the clock reads ${JSON.stringify(done.dash)}, not a painted 15 45 on its own length`)
    assert.equal(done.normalised, null, `${LABEL}: the clock arc carries pathLength="${done.normalised}" — the presenter's dash pattern is read on a normalised length`)
    console.log(`${LABEL}: the timeout's clock goes from ${JSON.stringify(begun.dash)} to ${JSON.stringify(done.dash)} at ${end} ms on a path with no pathLength.`)
    if (BROWSER === 'chromium') {
      const shot = await at.locator('g.anim-clock').screenshot()
      writeFileSync(new URL('../docs/superpowers/scenario-svg-clock-full-chromium.png', import.meta.url), shot)
    }
    await at.close()
  }

  // The checked-in brief is the actual download from the editor, including its scale and auto colours.
  {
    const example = JSON.parse(readFileSync(new URL('../docs/examples/share-brief.json', import.meta.url), 'utf8'))
    const svg = readFileSync(new URL('../docs/examples/share-brief.svg', import.meta.url), 'utf8')
    const brief = example.flows.find((flow) => flow.brief)
    const timeline = timelineOf(example, 'home', brief, { floorMs: PLAYER_HOLD_FLOOR_MS, maxMs: EXPORT_MAX_MS, finalHoldMs: 0 })
    assert(!timeline.trimmed && timeline.totalMs >= 30000)
    assert.doesNotMatch(svg, /<script|<foreignObject|\bhref=|@import|url\(/i)
    const url = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64')
    for (const width of [390, 1440]) {
      const shots = []
      for (const colorScheme of ['light', 'dark']) {
        const at = await browser.newPage({ viewport: { width, height: 1400 }, colorScheme, offline: true })
        const requests = []
        at.on('request', (request) => requests.push(request.url()))
        await at.setContent(`<!doctype html><style>body{margin:0}img,svg{width:100%;height:auto}</style><img src="${url}">`)
        await at.evaluate(() => document.images[0].decode())
        await at.waitForTimeout(410)
        shots.push(await at.locator('img').screenshot())
        await at.setContent(`<!doctype html><style>body{margin:0}svg{width:100%;height:auto}</style>${svg}`)
        for (const [index, step] of [...timeline.steps, timeline.steps[0]].entries()) {
          const time = index === timeline.steps.length ? timeline.totalMs : step.startMs
          const frame = await at.evaluate(async (ms) => {
            const root = document.querySelector('svg')
            root.pauseAnimations()
            root.setCurrentTime((ms + 500) / 1000)
            await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
            const box = root.getBoundingClientRect()
            const active = [...root.querySelectorAll('.scene')].filter((group) => Number(getComputedStyle(group).opacity) > 0.9)
            const text = [...active[0].querySelectorAll('text')]
            return {
              indices: active.map((group) => Number(group.dataset.step)),
              text: text.map((line) => line.textContent).join(' '),
              clipped: text.some((line) => {
                const rect = line.getBoundingClientRect()
                return rect.x < 0 || rect.y < 0 || rect.right > box.right || rect.bottom > box.bottom
              }),
            }
          }, time)
          assert.deepEqual(frame.indices, [step.index])
          assert(!frame.clipped && frame.text.includes(step.frame.caption), JSON.stringify(frame))
          for (const id of step.frame.lit) assert(frame.text.includes(example.nodes.find((node) => node.id === id).name))
        }
        await at.emulateMedia({ reducedMotion: 'reduce' })
        assert.equal(await at.locator('.scene:visible').count(), 1)
        assert.match(await at.locator('.scene:visible').textContent(), /No sign-in needed/)
        assert.deepEqual(requests, [])
        await at.close()
      }
      assert(!shots[0].equals(shots[1]), `${LABEL} brief should follow image appearance at ${width}px`)
    }
    console.log(`${LABEL} offline brief at 390 and 1440 px, both themes, every scene and loop, reduced motion`)
  }
  await page.close()
  console.log(`${LABEL}: all the checks held — the file plays in an <img>, the dots sit on the shared timeline inline (worst strict read ${worst.units.toFixed(3)} units), and reduced motion freezes the inline file.`)
} finally {
  await browser.close()
  await putDown()
}
