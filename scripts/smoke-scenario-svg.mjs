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
import { readFileSync } from 'node:fs'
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
  { scenarioSvgOf },
  { timelineOf, PLAYER_HOLD_FLOOR_MS, EXPORT_MAX_MS, TRAVEL_CURVES, dotProgressAt },
  { routesOf },
  { scenarioModel },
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
  await page.close()
  console.log(`${LABEL}: all the checks held — the file plays in an <img>, the dots sit on the shared timeline inline (worst strict read ${worst.units.toFixed(3)} units), and reduced motion freezes the inline file.`)
} finally {
  await browser.close()
  await putDown()
}
