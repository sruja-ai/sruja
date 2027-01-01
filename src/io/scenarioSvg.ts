import { briefSvg } from './briefSvg.ts'
import { pointAlongRoute } from '../canvas/edgeCurves.ts'
import { routesOf } from '../canvas/routing.ts'
import { callOf } from '../model/connections.ts'
import { stepsOf } from '../model/flows.ts'
import { rectOf, kindOf } from '../model/groups.ts'
import { TRAVEL_MS } from '../model/playback.ts'
import type { Travel } from '../model/playback.ts'
import { briefTimeline, TRAVEL_CURVES, dotProgressAt, timelineOf, EXPORT_MAX_MS, PLAYER_HOLD_FLOOR_MS } from '../model/scenarioTimeline.ts'
import type { ScenarioTimeline, TimelineStep } from '../model/scenarioTimeline.ts'
import type { Flow, Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { drawnBoxOf } from './drawnBox.ts'
import { svgNumber } from './exportSvgBlocks.ts'
import { LINE_DASH, attribute, svgLayers } from './exportSvgPicture.ts'
import { reversedPath } from './reversedPath.ts'
import type { SvgPart } from './exportSvgPicture.ts'
import type { ExportColours } from './exports.ts'
import { briefCaption, BAND, captionBand, stillCaption, wrappedLines } from './scenarioCaption.ts'
import { DANGER, styleElement, scopeOf, hiddenStep } from './scenarioSvgStyle.ts'
import type { Keys, Reset, Writer } from './scenarioSvgStyle.ts'

/*
 * A scenario as one SVG file that plays by itself: the diagram drawn once through the static
 * exporter, and every step of it written as SMIL on one clock — the dimming of what the step
 * leaves out of its light, the dot on its run, the marks of the presenter, and a caption band
 * under the picture. Everything here is string work on the model, so a test holds the file to
 * what a browser will show.
 */

/** How the file is coloured: the colours it is drawn in, or the viewer's own appearance. */
export type ScenarioLook = 'light' | 'dark' | 'auto'

/** What an export asks of the emitter: the look, the size, and the timing it shares with the player. */
export type ScenarioSvgOptions = { look: ScenarioLook; scale: number; legend?: boolean; floorMs: number; maxMs: number }

/** The timing of every file, re-said here for the saver and the sheet, which take them from the dynamic import that fetches this module. */
export { EXPORT_MAX_MS, PLAYER_HOLD_FLOOR_MS } from '../model/scenarioTimeline.ts'

/** How a step's picture is dimmed and shown, as the canvas dims and shows it. */
const DIM = { block: 0.22, link: 0.15, down: 0.72 }

/** How far above its words the clock and the break hang, and how far below them the word again sits. */
const MARK = { lift: 22, drop: 24 }

/** The prefix of every id in a scenario's file: `s` and the first eight hex digits of an FNV-1a hash of the diagram and scenario, so two files on one page do not collide and the prefix is a name XML takes (a letter first). */
export function scenarioIdPrefix(homeId: string, flowId: string): string {
  let hash = 0x811c9dc5
  const text = `${homeId}:${flowId}`
  for (let at = 0; at < text.length; at += 1) hash = Math.imul(hash ^ text.charCodeAt(at), 0x01000193)
  return `s${(hash >>> 0).toString(16).padStart(8, '0')}`
}

/** The one writer of animation: it returns the `<animate>` markup and records what rests where, so the reduced-motion block freezes exactly what moves. */
function animator(records: Reset[], dur: string): Writer {
  return (selector, property, values, keyTimes, calcMode, resting, target = '') => {
    records.push({ selector, property, resting })
    const aimed = target === '' ? '' : ` href="${target}"`
    return `<animate attributeName="${property}" calcMode="${calcMode}" values="${values}" keyTimes="${keyTimes}" dur="${dur}" repeatCount="indefinite"${aimed}/>`
  }
}

/** A moment of the clip as the share of it that keyTimes reads, rounded far below the length of a millisecond. */
const keyTime = (at: number, totalMs: number) => String(Math.round((at / totalMs) * 1e6) / 1e6)

/**
 * The key frames of a property that turns at breakpoints and holds its resting value between
 * them: two breakpoints at one instant leave the later of their values, the first sits at the
 * start of the clip, and the last value holds to its end.
 */
function stepped(breaks: readonly (readonly [at: number, value: string])[], resting: string, totalMs: number): { values: string; keyTimes: string } {
  const held = new Map<number, string>(breaks)
  const opened = held.has(0) ? held : new Map<number, string>([[0, resting], ...held])
  if (!opened.has(totalMs)) opened.set(totalMs, breaks.at(-1)![1])
  return { values: [...opened.values()].join(';'), keyTimes: [...opened.keys()].map((at) => keyTime(at, totalMs)).join(';') }
}

/**
 * The key frames of a dot's motion laid on the whole clip: outside the step's window the key
 * points hold at the start of the run; each run lays its curve's own points out on the clock, so
 * a stop and a turn-back keep the shape the shared table holds; at each boundary of a repeating
 * run whose ends differ, two key times stand together with key points at the curve's end then
 * its start, so the run begins again in no time; a run the step's end cuts stops at the fraction
 * it reached; a run that stops, such as a timeout's, holds there. A dot going back is laid on
 * the line walked the other way, so its boundaries drop from one to nothing like every other
 * run's.
 */
function motionKeys(step: TimelineStep, travel: Travel, totalMs: number): { keyPoints: string; keyTimes: string } {
  const kind = travel.back ? 'call' : travel.kind
  const curve = TRAVEL_CURVES[kind]
  const from = step.startMs
  const to = from + step.holdMs
  const marks: [number, number][] = from > 0 ? [[0, 0], [from, 0]] : [[0, 0]]
  // The run's key frames up to a share `cut` of it, its first point left out: a mark with its value already stands where the run begins.
  const lay = (start: number, cut: number) => {
    for (const [at, fraction] of curve.points) if (at > 0 && at < cut) marks.push([start + at * TRAVEL_MS, fraction])
  }
  if (curve.freeze) {
    const cut = Math.min(1, step.holdMs / TRAVEL_MS)
    lay(from, cut)
    marks.push([from + cut * TRAVEL_MS, dotProgressAt({ kind, back: false }, cut * TRAVEL_MS)])
  } else {
    const full = Math.floor(step.holdMs / TRAVEL_MS)
    const rest = step.holdMs - full * TRAVEL_MS
    const start = curve.points[0]![1]
    const end = curve.points.at(-1)![1]
    for (let run = 1; run <= full; run += 1) {
      const at = from + (run - 1) * TRAVEL_MS
      lay(at, 1)
      marks.push([at + TRAVEL_MS, end])
      // Where the run ends somewhere else than it began, the next run starts there in no time; where it ends at its own start, that point is the reset.
      if (end !== start) marks.push([at + TRAVEL_MS, start])
    }
    if (rest > 0) {
      const at = from + full * TRAVEL_MS
      lay(at, rest / TRAVEL_MS)
      marks.push([to, dotProgressAt({ kind, back: false }, rest)])
    }
  }
  const held = marks.at(-1)!
  if (held[0] < totalMs) marks.push([totalMs, held[1]])
  return {
    keyPoints: marks.map(([, fraction]) => `${Math.round(fraction * 10000) / 10000}`).join(';'),
    keyTimes: marks.map(([at]) => keyTime(at, totalMs)).join(';'),
  }
}

/** What accumulates for one element before its animation is written: when it turns to what, and what it rests at. The selector it is written under and the target it is aimed at are known where the element is handed over, with the name the file made up for it. */
type Turns = { property: string; calcMode: 'discrete' | 'linear'; resting: string; breaks: [number, string][] }

/** The one turn of an element to one property, made when its first breakpoint arrives and kept for the rest. */
function turnIn(map: Map<string, Turns[]>, key: string, property: string, resting: string, calcMode: 'discrete' | 'linear' = 'discrete'): Turns {
  const list = map.get(key) ?? []
  map.set(key, list)
  const found = list.find((own) => own.property === property)
  if (found !== undefined) return found
  const made: Turns = { property, calcMode, resting, breaks: [] }
  list.push(made)
  return made
}

/** The `<svg>` tag and the colour behind everything, over the picture and the band both. The root carries the file's own class, so its rules reach this file alone. */
function rootOf(layers: { left: number; top: number; width: number; total: number }, band: number, scale: number, colours: ExportColours, label: string, scope: string): { open: string; background: string } {
  const height = layers.total + band
  const open = `<svg xmlns="http://www.w3.org/2000/svg" class="${scope}" viewBox="${svgNumber(layers.left)} ${svgNumber(layers.top)} ${svgNumber(layers.width)} ${svgNumber(height)}" width="${svgNumber(layers.width * scale)}" height="${svgNumber(height * scale)}" font-family="${attribute(colours.font)}" role="img" aria-label="${attribute(label)}">`
  const background = `<rect class="background" x="${svgNumber(layers.left)}" y="${svgNumber(layers.top)}" width="${svgNumber(layers.width)}" height="${svgNumber(height)}" fill="${colours.canvas}"/>`
  return { open, background }
}

/**
 * A scenario as one animated SVG file: the picture drawn once, every step on one clock, and the
 * generated reduced-motion block freezing whatever the file animates. The still of the same
 * scenario is `scenarioStillSvgOf`.
 */
export function scenarioSvgOf(model: Model, homeId: string, packs: readonly PackManifest[], flow: Flow, options: ScenarioSvgOptions, colours: ExportColours, dark: ExportColours | null): string {
  if (flow.brief) {
    const timeline = briefTimeline(model, flow)
    if (timeline.totalMs > Math.min(options.maxMs, EXPORT_MAX_MS)) throw new RangeError('Shorten the brief before exporting.')
    return briefSvg(model, flow, timeline, scopeOf(scenarioIdPrefix(homeId, flow.id)), options.scale, colours, dark, (step, path) => {
      const travel = step.frame.travelling[0]!
      const { keyPoints, keyTimes } = motionKeys(step, travel, timeline.totalMs)
      return `<animateMotion path="${path}" keyPoints="${keyPoints}" keyTimes="${keyTimes}" calcMode="linear" dur="${timeline.totalMs / 1000}s" repeatCount="indefinite"/>`
    }, false, options.look === 'dark')
  }
  const timeline = timelineOf(model, homeId, flow, { floorMs: options.floorMs, maxMs: options.maxMs, finalHoldMs: 0 })
  const prefix = scenarioIdPrefix(homeId, flow.id)
  const scope = scopeOf(prefix)
  const totalMs = timeline.totalMs
  const dur = `${totalMs / 1000}s`
  const records: Reset[] = []
  const write = animator(records, dur)
  const keys: Keys = (breaks, resting) => stepped(breaks, resting, totalMs)
  const routes = routesOf(model, undefined, packs)
  const look = options.look === 'auto' ? 'light' : options.look
  const danger = DANGER[look]

  const blocks = new Map<string, Turns[]>()
  const links = new Map<string, Turns[]>()
  const words = new Map<string, Turns[]>()
  /** The windows of the clip in which a connection's dot is on the line, and the ways it walks them. */
  const travels = new Map<string, { from: number; to: number; back: boolean }[]>()

  for (const step of timeline.steps) {
    const from = step.startMs
    const to = from + step.holdMs
    // What the step leaves out of its light dims, on the group the static exporter wraps it in. A
    // block shown out of action fades the way the canvas fades it, and greys with a filter of its own.
    if (!step.frame.whole) {
      for (const id of step.spot.dimmedBlocks) turnIn(blocks, id, 'opacity', '1').breaks.push([from, `${DIM.block}`], [to, '1'])
      for (const id of step.spot.dimmedLinks) {
        turnIn(links, id, 'opacity', '1').breaks.push([from, `${DIM.link}`], [to, '1'])
        turnIn(words, id, 'opacity', '1').breaks.push([from, `${DIM.link}`], [to, '1'])
      }
    }
    for (const id of step.frame.down) {
      turnIn(blocks, id, 'opacity', '1').breaks.push([from, `${DIM.down}`], [to, '1'])
      turnIn(blocks, id, 'filter', 'none').breaks.push([from, `url(#${prefix}grey)`], [to, 'none'])
    }
    for (const travel of step.frame.travelling) {
      if (!routes.has(travel.edge)) continue
      const own = travels.get(travel.edge) ?? []
      own.push({ from, to, back: travel.back })
      travels.set(travel.edge, own)
    }
  }

  // The animates of one part are written where the exporter hands the part over, with the name the
  // file made up for its group: so no id of the diagram is ever written into a selector, and what
  // the reader typed stands only in escaped attributes.
  const writeTurns = (list: readonly Turns[], selector: string, target = ''): string =>
    list
      .map((turn) => {
        const { values, keyTimes } = stepped(turn.breaks, turn.resting, totalMs)
        return write(selector, turn.property, values, keyTimes, turn.calcMode, turn.resting, target)
      })
      .join('')
  // One turn of an element to one property, written at once from its breakpoints and its resting value.
  const turn = (selector: string, property: string, marks: [number, string][], resting: string, target = ''): string => {
    const { values, keyTimes } = keys(marks, resting)
    return write(selector, property, values, keyTimes, 'discrete', resting, target)
  }
  // The line drawn over a travelled connection while the dot is on it: the line again, in the accent
  // colour and a unit wider, with an arrow of its own. The drawn line keeps its own stroke, which the
  // dark rules of an auto look reach and the reduced-motion block never has to name; only its arrow
  // stands down while the dot walks the other way, and the whole overlay stands down under the rule.
  const travelFor = (part: SvgPart): string => {
    if (part.kind !== 'link') return ''
    const windows = travels.get(part.id)
    if (windows === undefined || windows.length === 0) return ''
    const route = routes.get(part.id)
    if (route === undefined) return ''
    const back = windows.filter((own) => own.back)
    const said = callOf(model.edges.find((own) => own.id === part.id)!)
    const dash = LINE_DASH[said === 'sync' ? 'waits' : said === 'async' ? 'sends' : 'unspecified']
    const shown = turn('.anim-travel', 'opacity', windows.flatMap((own) => [[own.from, '1'], [own.to, '0']]), '0')
    // The accent arrow moves to the start of the line for a window the dot walks the other way, as the drawn line's arrow did.
    const overArrows =
      back.length === 0
        ? ''
        : turn('.anim-travel-line', 'marker-end', back.flatMap((own) => [[own.from, 'none'], [own.to, `url(#${prefix}arrowA)`]]), `url(#${prefix}arrowA)`)
          + turn('.anim-travel-line', 'marker-start', back.flatMap((own) => [[own.from, `url(#${prefix}arrowA)`], [own.to, 'none']]), 'none')
    // The drawn line's own arrow stands down for such a window, and is aimed at by the id the file made up for it.
    const ownArrow =
      back.length === 0
        ? ''
        : turn(`path[id="${part.pathId}"]`, 'marker-end', back.flatMap((own) => [[own.from, 'none'], [own.to, `url(#${prefix}arrow)`]]), `url(#${prefix}arrow)`, `#${part.pathId}`)
    const line = `<path class="anim-travel-line" d="${route.d}" fill="none" stroke="${colours.accent}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"${dash} marker-end="url(#${prefix}arrowA)">${overArrows}</path>`
    return `<g class="anim-travel" opacity="0">${shown}${ownArrow}${line}</g>`
  }
  const decorate = (part: SvgPart): string => {
    if (part.kind !== 'link') return writeTurns(blocks.get(part.id) ?? [], `[id="${part.name}"]`)
    return [writeTurns(links.get(part.id) ?? [], `[id="${part.name}"]`), travelFor(part)].join('')
  }
  const decorateWords = (part: SvgPart): string => writeTurns(words.get(part.id) ?? [], `[id="${part.name}"]`)

  const layers = svgLayers(model, packs, { look, scale: options.scale, legend: options.legend, idPrefix: prefix }, colours, undefined, { decorate, decorateWords })

  const nameOf = (id: string) => model.nodes.find((own) => own.id === id)?.name ?? id

  // What one step lays over the picture: the outline of what it lights, the cross of what is out of
  // action, and the marks of how its dot travels. A step that changes nothing lays nothing.
  const overlays: string[] = []
  for (const step of timeline.steps) {
    const shown: string[] = []
    const from = step.startMs
    const to = from + step.holdMs
    for (const id of step.frame.lit) {
      // The outline is the box that was drawn: a block drawn taller than it was stored stands in its whole height.
      const node = model.nodes.find((own) => own.id === id)
      const box = node !== undefined && kindOf(node) === 'block' ? drawnBoxOf(model, node, packs) : rectOf(model, id)
      shown.push(`<rect class="anim-outline" x="${svgNumber(box.x - 3)}" y="${svgNumber(box.y - 3)}" width="${svgNumber(box.w + 6)}" height="${svgNumber(box.h + 6)}" rx="10" fill="none" stroke="${colours.accent}" stroke-width="2"/>`)
    }
    for (const id of step.frame.down) {
      const box = rectOf(model, id)
      shown.push(`<g class="anim-cross" transform="translate(${svgNumber(box.x + box.w - 1)} ${svgNumber(box.y + 1)})"><circle r="10" fill="${danger.cross}"/><text text-anchor="middle" dominant-baseline="central" font-size="11" font-weight="700" fill="${danger.onCross}">✕</text></g>`)
    }
    for (const travel of step.frame.travelling) {
      const route = routes.get(travel.edge)
      if (route === undefined) continue
      // The marks hang beside the words on the connection, as the presenter hangs them, or from the middle of the line where it has no words.
      const at = route.label !== null ? { x: route.label.x + route.label.w / 2, y: route.label.y + route.label.h / 2 } : pointAlongRoute(route, 0.5)
      const hang = `transform="translate(${svgNumber(at.x)} ${svgNumber(at.y - MARK.lift)})"`
      if (travel.kind === 'timeout') {
        const fill = stepped([[from, '0 60'], [Math.min(from + TRAVEL_MS, to), '15 45']], '0 60', totalMs)
        shown.push(
          `<g class="anim-clock" ${hang}><circle r="9" fill="${colours.panel}" stroke="${colours.accent}" stroke-width="1.5"/><path d="M0 -5L0 0L4 0" fill="none" stroke="${colours.accent}" stroke-width="1.5" stroke-linecap="round"/><path class="anim-clock-fill" d="M0 -9A9 9 0 0 1 9 0" fill="none" stroke="${colours.accent}" stroke-width="2.5" stroke-linecap="round">${write('.anim-clock-fill', 'stroke-dasharray', fill.values, fill.keyTimes, 'linear', '0 60')}</path></g>`,
        )
      } else if (travel.kind === 'breaker') {
        shown.push(`<g class="anim-break" ${hang} stroke="${danger.warn}" stroke-width="2" stroke-linecap="round"><path d="M-6 3L6 -3"/><path d="M-6 8L6 2"/></g>`)
      } else if (travel.kind === 'retry') {
        shown.push(`<g class="anim-again" transform="translate(${svgNumber(at.x)} ${svgNumber(at.y + MARK.drop)})"><text text-anchor="middle" font-size="10" font-weight="600" fill="${colours.accent}" stroke="${colours.panel}" stroke-width="3" paint-order="stroke">again</text></g>`)
      }
    }
    if (shown.length === 0) continue
    overlays.push(`<g class="anim-step" data-step="${step.index}">${hiddenStep(write, keys, '.anim-step', step)}${shown.join('')}</g>`)
  }

  // One dot per run a step sends, hidden outside its own step's window.
  const dots: string[] = []
  for (const step of timeline.steps) {
    for (const travel of step.frame.travelling) {
      const route = routes.get(travel.edge)
      if (route === undefined) continue
      const { keyPoints, keyTimes } = motionKeys(step, travel, totalMs)
      const d = travel.back ? reversedPath(route.d) : route.d
      const circle = travel.back
        ? `<circle r="5" fill="${colours.panel}" stroke="${colours.accent}" stroke-width="2.5">`
        : `<circle r="5" fill="${colours.accent}" stroke="${colours.panel}" stroke-width="1.5">`
      dots.push(`<g class="anim-dot">${hiddenStep(write, keys, '.anim-dot', step)}${circle}<animateMotion path="${d}" keyPoints="${keyPoints}" keyTimes="${keyTimes}" calcMode="linear" dur="${dur}" repeatCount="indefinite"/></circle></g>`)
    }
  }

  // The band under the picture: a header line and the words of the step for every kept step,
  // wrapped to the room the picture leaves, and sized so nothing is cut and the frame does not
  // change size between steps.
  const top = layers.top + layers.total
  const inset = layers.left + BAND.pad
  const room = layers.width - 2 * BAND.pad
  const stepsInFlow = stepsOf(model, flow).length
  const said = timeline.steps.map((step) => {
    const travel = step.frame.travelling[0]
    const edge = travel === undefined ? undefined : model.edges.find((own) => own.id === travel.edge)
    const route = edge === undefined ? undefined : (travel!.back ? [nameOf(edge.to), nameOf(edge.from)] : [nameOf(edge.from), nameOf(edge.to)]).join(' → ')
    return {
      step,
      header: `${step.index + 1} / ${stepsInFlow} · ${route ?? step.frame.actor ?? flow.name}`,
      // What the step says: its caption, or the words on the connection it travels, or that nothing was written.
      words: step.frame.caption.trim() || (edge?.label?.trim() || 'No caption written yet for this step'),
    }
  })
  const stillLines = wrappedLines(`${flow.name} · ${stepsInFlow} steps`, 11, room)
  const { band, captions } = captionBand(said, stillLines, { top, inset, room }, colours, write, keys)
  const root = rootOf(layers, band, options.scale, colours, flow.name, scope)
  const filter = `<defs><filter id="${prefix}grey"><feColorMatrix type="saturate" values="0"/></filter></defs>`
  // The same still caption the dedicated still carries: hidden while the file plays, and the one
  // line left standing where a viewer's reduced-motion setting is honoured in the page.
  const still = stillCaption({ top, inset }, stillLines, colours)

  return [root.open, styleElement(records, { colours, dark, scope, prefix }), layers.defs, filter, root.background, layers.body, overlays.join('\n'), dots.join('\n'), captions.join('\n'), layers.legend, still, '</svg>']
    .filter(Boolean)
    .join('\n')
  + '\n'
}

/**
 * The same scenario as a still: the whole picture as it is, with nothing dimmed and nothing
 * moving, and one line under it naming the scenario. The line is shown only where the
 * reduced-motion rule is honoured, which is where this still stands in for the animation.
 */
export function scenarioStillSvgOf(model: Model, homeId: string, packs: readonly PackManifest[], flow: Flow, options: { look: ScenarioLook; scale: number; legend?: boolean }, colours: ExportColours, dark: ExportColours | null): string {
  if (flow.brief) return briefSvg(model, flow, briefTimeline(model, flow), scopeOf(scenarioIdPrefix(homeId, flow.id)), options.scale, colours, dark, () => '', true, options.look === 'dark')
  const prefix = scenarioIdPrefix(homeId, flow.id)
  const scope = scopeOf(prefix)
  const look = options.look === 'auto' ? 'light' : options.look
  // The still carries the wrappers the dark rules read — a block's words, a group's label — with
  // nothing hung on them, so under an auto look it turns dark with the viewer's own appearance.
  const layers = svgLayers(model, packs, { look, scale: options.scale, legend: options.legend, idPrefix: prefix }, colours, undefined, { decorate: () => '', decorateWords: () => '' })
  const stillLines = wrappedLines(`${flow.name} · ${stepsOf(model, flow).length} steps`, 11, layers.width - 2 * BAND.pad)
  const band = BAND.header + stillLines.length * BAND.line + BAND.foot
  const root = rootOf(layers, band, options.scale, colours, flow.name, scope)
  const still = stillCaption({ top: layers.top + layers.total, inset: layers.left + BAND.pad }, stillLines, colours)
  return [root.open, styleElement([], { colours, dark, scope, prefix, still: true }), layers.defs, root.background, layers.body, layers.legend, still, '</svg>']
    .filter(Boolean)
    .join('\n')
  + '\n'
}

/** What the timeline of the chosen scenario says worth telling, before anything is saved: the kept steps a part of which plays in another diagram, and a scenario the minute of the file trims. */
function warningsOf(timeline: ScenarioTimeline): string[] {
  // The copy says steps, so the count is of steps: the kept ones that carry a part another diagram plays.
  const away = timeline.steps.filter((step) => step.elsewhere > 0).length
  const said: string[] = []
  if (away > 0) {
    said.push(
      away === 1
        ? '1 step happens in another diagram and is shown as words.'
        : `${away} steps happen in another diagram and are shown as words.`,
    )
  }
  if (timeline.trimmed) said.push(`Long scenario: the file shows the first ${timeline.trimmed.kept} of ${timeline.trimmed.total} steps (60 s).`)
  return said
}

/**
 * What the export sheet shows of the chosen scenario before anything is saved: the file itself —
 * the animation, or the still where the reader has asked for less motion — and what its timeline
 * says worth telling. The sheet reads it through the dynamic import that fetches this module, so
 * the timeline and the timing of the file never sit in a startup chunk.
 */
export function scenarioPreviewOf(model: Model, homeId: string, packs: readonly PackManifest[], flow: Flow, options: { look: ScenarioLook; scale: number; legend?: boolean }, colours: ExportColours, dark: ExportColours | null, reduced: boolean): { svg: string; warnings: string[] } {
  if (flow.brief) {
    const timeline = briefTimeline(model, flow)
    if (timeline.totalMs > EXPORT_MAX_MS) return { svg: '', warnings: [`${(timeline.totalMs - EXPORT_MAX_MS) / 1000} s over the 60 s limit. Edit scenes in Flows before downloading.`] }
    const warnings = [`${timeline.totalMs / 1000} s · ${timeline.steps.length} scenes · loops`]
    if (timeline.steps.some((step) => briefCaption(step, colours.ink).long)) warnings.push('Long text expands the frame. Check readability on phones.')
    if (flow.steps.some((step) => step.scene?.missingFocus)) warnings.push('Missing focus. Reconnect in Flows.')
    const svg = reduced ? scenarioStillSvgOf(model, homeId, packs, flow, options, colours, dark)
      : scenarioSvgOf(model, homeId, packs, flow, { ...options, floorMs: PLAYER_HOLD_FLOOR_MS, maxMs: EXPORT_MAX_MS }, colours, dark)
    return { svg, warnings }
  }
  const timeline = timelineOf(model, homeId, flow, { floorMs: PLAYER_HOLD_FLOOR_MS, maxMs: EXPORT_MAX_MS, finalHoldMs: 0 })
  const svg = reduced
    ? scenarioStillSvgOf(model, homeId, packs, flow, options, colours, dark)
    : scenarioSvgOf(model, homeId, packs, flow, { ...options, floorMs: PLAYER_HOLD_FLOOR_MS, maxMs: EXPORT_MAX_MS }, colours, dark)
  return { svg, warnings: warningsOf(timeline) }
}
