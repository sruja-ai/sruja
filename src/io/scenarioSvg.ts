import { pointAlongRoute } from '../canvas/edgeCurves.ts'
import { routesOf } from '../canvas/routing.ts'
import { stepsOf } from '../model/flows.ts'
import { rectOf } from '../model/groups.ts'
import { TRAVEL_MS } from '../model/playback.ts'
import type { Travel } from '../model/playback.ts'
import { TRAVEL_CURVES, dotProgressAt, timelineOf } from '../model/scenarioTimeline.ts'
import type { TimelineStep } from '../model/scenarioTimeline.ts'
import { wrapText } from '../model/text.ts'
import type { Flow, Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { escapeSvgText, svgNumber } from './exportSvgBlocks.ts'
import { attribute, svgLayers } from './exportSvgPicture.ts'
import type { SvgPart } from './exportSvgPicture.ts'
import type { ExportColours } from './exports.ts'
import { styleElement } from './scenarioSvgStyle.ts'
import type { Reset } from './scenarioSvgStyle.ts'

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

/** The band under the picture: how far its words sit in, the header line, a line of caption, and the air under them. */
const BAND = { pad: 48, header: 16, line: 15, foot: 12, words: 12 }

/** How a step's picture is dimmed and shown, as the canvas dims and shows it. */
const DIM = { block: 0.22, link: 0.15, down: 0.72 }

/** How far above its words the clock and the break hang, and how far below them the word again sits. */
const MARK = { lift: 22, drop: 24 }

/** The colours of the cross and of the break, for each look. */
const DANGER: Record<'light' | 'dark', { cross: string; onCross: string; warn: string }> = {
  light: { cross: '#c8324a', onCross: '#ffffff', warn: '#9a5700' },
  dark: { cross: '#f78a9b', onCross: '#0f1218', warn: '#e3a548' },
}

/** The id every id of the file carries, from the diagram and the scenario: the first eight digits of an FNV-1a hash of the two. */
export function scenarioIdPrefix(homeId: string, flowId: string): string {
  let hash = 0x811c9dc5
  const text = `${homeId}:${flowId}`
  for (let at = 0; at < text.length; at += 1) hash = Math.imul(hash ^ text.charCodeAt(at), 0x01000193)
  return (hash >>> 0).toString(16).padStart(8, '0')
}

type Writer = (selector: string, property: string, values: string, keyTimes: string, calcMode: 'discrete' | 'linear', resting: string, target?: string) => string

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

/**
 * The same line walked the other way, for a dot that goes back along it. The router writes only
 * the four commands the reader of a route accepts, and each is turned round by swapping its
 * control points with its ends.
 */
function reversedPath(d: string): string {
  const commands: { letter: string; numbers: number[] }[] = []
  for (const [, letter, rest] of d.matchAll(/([MLQC])([^MLQC]+)/g)) commands.push({ letter: letter!, numbers: rest!.trim().split(/[\s,]+/).map(Number) })
  if (commands.length < 2) return d
  const endOf = (index: number): [number, number] => {
    const own = commands[index]!
    return own.letter === 'C' || own.letter === 'Q' ? [own.numbers.at(-2)!, own.numbers.at(-1)!] : [own.numbers[0]!, own.numbers[1]!]
  }
  const parts: string[] = []
  const [lastX, lastY] = endOf(commands.length - 1)
  parts.push(`M${lastX} ${lastY}`)
  for (let at = commands.length - 1; at >= 1; at -= 1) {
    const own = commands[at]!
    const [x, y] = endOf(at - 1)
    const numbers = own.numbers
    if (own.letter === 'C') parts.push(`C${numbers[2]} ${numbers[3]} ${numbers[0]} ${numbers[1]} ${x} ${y}`)
    else if (own.letter === 'Q') parts.push(`Q${numbers[0]} ${numbers[1]} ${x} ${y}`)
    else parts.push(`L${x} ${y}`)
  }
  return parts.join('')
}

/** An id for inside a selector or a style rule: a quote would end either. */
const cssId = (id: string) => id.replaceAll('\\', '\\\\').replaceAll('"', '\\"')

/** What accumulates for one element before its animation is written: where its reduced-motion reset attaches, and when it turns to what. */
type Turns = { selector: string; property: string; calcMode: 'discrete' | 'linear'; resting: string; target: string; breaks: [number, string][] }

/** The one turn of an element to one property, made when its first breakpoint arrives and kept for the rest. */
function turnIn(map: Map<string, Turns[]>, key: string, property: string, make: () => Turns): Turns {
  const list = map.get(key) ?? []
  map.set(key, list)
  const found = list.find((own) => own.property === property)
  if (found !== undefined) return found
  const made = make()
  list.push(made)
  return made
}

/** The `<svg>` tag and the colour behind everything, over the picture and the band both. */
function rootOf(layers: { left: number; top: number; width: number; total: number }, band: number, scale: number, colours: ExportColours, label: string): { open: string; background: string } {
  const height = layers.total + band
  const open = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${svgNumber(layers.left)} ${svgNumber(layers.top)} ${svgNumber(layers.width)} ${svgNumber(height)}" width="${svgNumber(layers.width * scale)}" height="${svgNumber(height * scale)}" font-family="${attribute(colours.font)}" role="img" aria-label="${attribute(label)}">`
  const background = `<rect class="background" x="${svgNumber(layers.left)}" y="${svgNumber(layers.top)}" width="${svgNumber(layers.width)}" height="${svgNumber(height)}" fill="${colours.canvas}"/>`
  return { open, background }
}

/**
 * A scenario as one animated SVG file: the picture drawn once, every step on one clock, and the
 * generated reduced-motion block freezing whatever the file animates. The still of the same
 * scenario is `scenarioStillSvgOf`.
 */
export function scenarioSvgOf(model: Model, homeId: string, packs: readonly PackManifest[], flow: Flow, options: ScenarioSvgOptions, colours: ExportColours, dark: ExportColours | null): string {
  const timeline = timelineOf(model, homeId, flow, { floorMs: options.floorMs, maxMs: options.maxMs, finalHoldMs: 0 })
  const prefix = scenarioIdPrefix(homeId, flow.id)
  const totalMs = timeline.totalMs
  const dur = `${totalMs / 1000}s`
  const records: Reset[] = []
  const write = animator(records, dur)
  const routes = routesOf(model, undefined, packs)
  const look = options.look === 'auto' ? 'light' : options.look
  const danger = DANGER[look]

  const blocks = new Map<string, Turns[]>()
  const links = new Map<string, Turns[]>()
  const words = new Map<string, Turns[]>()
  const paths = new Map<string, Turns[]>()

  for (const step of timeline.steps) {
    const from = step.startMs
    const to = from + step.holdMs
    // What the step leaves out of its light dims, on the group the static exporter wraps it in. A
    // block shown out of action fades the way the canvas fades it, and greys with a filter of its own.
    if (!step.frame.whole) {
      for (const id of step.spot.dimmedBlocks) {
        turnIn(blocks, id, 'opacity', () => ({ selector: `[data-block="${cssId(id)}"]`, property: 'opacity', calcMode: 'discrete', resting: '1', target: '', breaks: [] })).breaks.push([from, `${DIM.block}`], [to, '1'])
      }
      for (const id of step.spot.dimmedLinks) {
        turnIn(links, id, 'opacity', () => ({ selector: `[data-link="${cssId(id)}"]`, property: 'opacity', calcMode: 'discrete', resting: '1', target: '', breaks: [] })).breaks.push([from, `${DIM.link}`], [to, '1'])
        turnIn(words, id, 'opacity', () => ({ selector: `[data-link-words="${cssId(id)}"]`, property: 'opacity', calcMode: 'discrete', resting: '1', target: '', breaks: [] })).breaks.push([from, `${DIM.link}`], [to, '1'])
      }
    }
    for (const id of step.frame.down) {
      turnIn(blocks, id, 'opacity', () => ({ selector: `[data-block="${cssId(id)}"]`, property: 'opacity', calcMode: 'discrete', resting: '1', target: '', breaks: [] })).breaks.push([from, `${DIM.down}`], [to, '1'])
      turnIn(blocks, id, 'filter', () => ({ selector: `[data-block="${cssId(id)}"]`, property: 'filter', calcMode: 'discrete', resting: 'none', target: '', breaks: [] })).breaks.push([from, `url(#${prefix}grey)`], [to, 'none'])
    }
    // A travelled connection is drawn in the accent colour and a unit wider while the dot is on it,
    // and its arrow stands at its start while the dot walks the line the other way. The line's own
    // path is aimed at by id, since a group's colour never reaches a child that carries its own.
    // The reduced-motion rule names the id as an attribute, for a prefix that can begin with a digit.
    for (const travel of step.frame.travelling) {
      if (!routes.has(travel.edge)) continue
      const at = `#${prefix}e${model.edges.findIndex((own) => own.id === travel.edge)}`
      const selector = `path[id="${at.slice(1)}"]`
      turnIn(paths, travel.edge, 'stroke', () => ({ selector, property: 'stroke', calcMode: 'discrete', resting: colours.link, target: at, breaks: [] })).breaks.push([from, colours.accent], [to, colours.link])
      turnIn(paths, travel.edge, 'stroke-width', () => ({ selector, property: 'stroke-width', calcMode: 'discrete', resting: '1.5', target: at, breaks: [] })).breaks.push([from, '2.5'], [to, '1.5'])
      if (travel.back) {
        turnIn(paths, travel.edge, 'marker-end', () => ({ selector, property: 'marker-end', calcMode: 'discrete', resting: `url(#${prefix}arrow)`, target: at, breaks: [] })).breaks.push([from, 'none'], [to, `url(#${prefix}arrow)`])
        turnIn(paths, travel.edge, 'marker-start', () => ({ selector, property: 'marker-start', calcMode: 'discrete', resting: 'none', target: at, breaks: [] })).breaks.push([from, `url(#${prefix}arrow)`], [to, 'none'])
      }
    }
  }

  const written = (map: Map<string, Turns[]>) =>
    new Map(
      [...map].map(([key, list]) => [
        key,
        list
          .map((turn) => {
            const { values, keyTimes } = stepped(turn.breaks, turn.resting, totalMs)
            return write(turn.selector, turn.property, values, keyTimes, turn.calcMode, turn.resting, turn.target)
          })
          .join(''),
      ]),
    )
  const blockMarkup = written(blocks)
  const linkMarkup = written(links)
  const pathMarkup = written(paths)
  const wordsMarkup = written(words)
  const decorate = (part: SvgPart): string =>
    part.kind === 'link' ? `${linkMarkup.get(part.id) ?? ''}${pathMarkup.get(part.id) ?? ''}` : (blockMarkup.get(part.id) ?? '')
  const decorateWords = (id: string): string => wordsMarkup.get(id) ?? ''

  const layers = svgLayers(model, packs, { look, scale: options.scale, legend: options.legend, idPrefix: prefix }, colours, undefined, { decorate, decorateWords })

  const nameOf = (id: string) => model.nodes.find((own) => own.id === id)?.name ?? id
  const hidden = (selector: string, step: TimelineStep) => {
    const { values, keyTimes } = stepped([[step.startMs, '1'], [step.startMs + step.holdMs, '0']], '0', totalMs)
    return write(selector, 'opacity', values, keyTimes, 'discrete', '1')
  }

  // What one step lays over the picture: the outline of what it lights, the cross of what is out of
  // action, and the marks of how its dot travels. A step that changes nothing lays nothing.
  const overlays: string[] = []
  for (const step of timeline.steps) {
    const shown: string[] = []
    const from = step.startMs
    const to = from + step.holdMs
    for (const id of step.frame.lit) {
      const box = rectOf(model, id)
      shown.push(`<rect x="${svgNumber(box.x - 3)}" y="${svgNumber(box.y - 3)}" width="${svgNumber(box.w + 6)}" height="${svgNumber(box.h + 6)}" rx="10" fill="none" stroke="${colours.accent}" stroke-width="2"/>`)
    }
    for (const id of step.frame.down) {
      const box = rectOf(model, id)
      shown.push(`<g transform="translate(${svgNumber(box.x + box.w - 1)} ${svgNumber(box.y + 1)})"><circle r="10" fill="${danger.cross}"/><text text-anchor="middle" dominant-baseline="central" font-size="11" font-weight="700" fill="${danger.onCross}">✕</text></g>`)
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
          `<g class="anim-clock" ${hang}><circle r="9" fill="${colours.panel}" stroke="${colours.accent}" stroke-width="1.5"/><path d="M0 -5L0 0L4 0" fill="none" stroke="${colours.accent}" stroke-width="1.5" stroke-linecap="round"/><path class="anim-clock-fill" d="M0 -9A9 9 0 0 1 9 0" pathLength="60" fill="none" stroke="${colours.accent}" stroke-width="2.5" stroke-linecap="round">${write('.anim-clock-fill', 'stroke-dasharray', fill.values, fill.keyTimes, 'linear', '0 60')}</path></g>`,
        )
      } else if (travel.kind === 'breaker') {
        shown.push(`<g class="anim-break" ${hang} stroke="${danger.warn}" stroke-width="2" stroke-linecap="round"><path d="M-6 3L6 -3"/><path d="M-6 8L6 2"/></g>`)
      } else if (travel.kind === 'retry') {
        shown.push(`<g class="anim-again" transform="translate(${svgNumber(at.x)} ${svgNumber(at.y + MARK.drop)})"><text text-anchor="middle" font-size="10" font-weight="600" fill="${colours.accent}" stroke="${colours.panel}" stroke-width="3" paint-order="stroke">again</text></g>`)
      }
    }
    if (shown.length === 0) continue
    overlays.push(`<g class="anim-step" data-step="${step.index}">${hidden('.anim-step', step)}${shown.join('')}</g>`)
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
      dots.push(`<g class="anim-dot">${hidden('.anim-dot', step)}${circle}<animateMotion path="${d}" keyPoints="${keyPoints}" keyTimes="${keyTimes}" calcMode="linear" dur="${dur}" repeatCount="indefinite"/></circle></g>`)
    }
  }

  // The band under the picture: a header line and the words of the step, wrapped to the width of the
  // picture. The band is as tall as the header and the most lines any kept step's caption takes, so
  // nothing of any step is cut and the frame does not change size between steps.
  const top = layers.top + layers.total
  const inset = layers.left + BAND.pad
  const room = layers.width - 2 * BAND.pad
  const stepsInFlow = stepsOf(model, flow).length
  const captions: string[] = []
  let mostLines = 0
  for (const step of timeline.steps) {
    const travel = step.frame.travelling[0]
    const edge = travel === undefined ? undefined : model.edges.find((own) => own.id === travel.edge)
    const route = edge === undefined ? undefined : (travel!.back ? [nameOf(edge.to), nameOf(edge.from)] : [nameOf(edge.from), nameOf(edge.to)]).join(' → ')
    const words = step.frame.caption !== '' ? step.frame.caption : (edge?.label?.trim() ?? 'No caption written yet for this step')
    const lines = words.split('\n').flatMap((line) => wrapText(line, BAND.words, room))
    mostLines = Math.max(mostLines, lines.length)
    const tspans = lines.map((line, at) => `<tspan x="${svgNumber(inset)}" y="${svgNumber(top + BAND.header + BAND.line * at + 11)}">${escapeSvgText(line)}</tspan>`).join('')
    captions.push(
      `<g class="anim-caption">${hidden('.anim-caption', step)}<text x="${svgNumber(inset)}" y="${svgNumber(top + 12)}" font-size="11" font-weight="700" fill="${colours.inkSoft}">${escapeSvgText(`${step.index + 1} / ${stepsInFlow} · ${route ?? step.frame.actor ?? flow.name}`)}</text><text x="${svgNumber(inset)}" font-size="${BAND.words}" fill="${colours.ink}">${tspans}</text></g>`,
    )
  }
  const band = BAND.header + mostLines * BAND.line + BAND.foot
  const root = rootOf(layers, band, options.scale, colours, flow.name)
  const filter = `<defs><filter id="${prefix}grey"><feColorMatrix type="saturate" values="0"/></filter></defs>`

  return [root.open, styleElement(records, colours, dark, options.look === 'auto'), layers.defs, filter, root.background, layers.body, overlays.join('\n'), dots.join('\n'), captions.join('\n'), layers.legend, '</svg>']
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
  const prefix = scenarioIdPrefix(homeId, flow.id)
  const look = options.look === 'auto' ? 'light' : options.look
  const layers = svgLayers(model, packs, { look, scale: options.scale, legend: options.legend, idPrefix: prefix }, colours)
  const band = BAND.header + BAND.line + BAND.foot
  const root = rootOf(layers, band, options.scale, colours, flow.name)
  const still = `<g class="anim-still"><text x="${svgNumber(layers.left + BAND.pad)}" y="${svgNumber(layers.top + layers.total + 12)}" font-size="11" font-weight="700" fill="${colours.inkSoft}">${escapeSvgText(`${flow.name} · ${stepsOf(model, flow).length} steps`)}</text></g>`
  return [root.open, styleElement([], colours, dark, options.look === 'auto'), layers.defs, root.background, layers.body, layers.legend, still, '</svg>']
    .filter(Boolean)
    .join('\n')
  + '\n'
}
