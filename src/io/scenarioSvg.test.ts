import { describe, expect, it } from 'vitest'
import { pointAlongRoute } from '../canvas/edgeCurves.ts'
import { routesOf } from '../canvas/routing.ts'
import { TRAVEL_MS } from '../model/playback.ts'
import { timelineOf } from '../model/scenarioTimeline.ts'
import { wrapText } from '../model/text.ts'
import type { Flow } from '../model/types.ts'
import { core } from '../packs/core/manifest.ts'
import { drawnBoxOf } from './drawnBox.ts'
import { hostileScenarioModel, scenarioModel } from '../testing/scenarioFixture.ts'
import { illFormedTags } from '../testing/svgTags.ts'
import type { ExportColours } from './exports.ts'
import { attribute, svgLayers } from './exportSvgPicture.ts'
import { scenarioIdPrefix, scenarioPreviewOf, scenarioStillSvgOf, scenarioSvgOf } from './scenarioSvg.ts'
import type { ScenarioSvgOptions } from './scenarioSvg.ts'
import { DANGER } from './scenarioSvgStyle.ts'

const packs = [core]
const colours: ExportColours = {
  canvas: '#f5f6f8',
  panel: '#ffffff',
  ink: '#15181e',
  inkSoft: '#667085',
  linkWords: '#3b4252',
  line: '#d2d7e0',
  link: '#9aa3b2',
  accent: '#4f6bed',
  accentSoft: '#edf1fe',
  font: 'sans-serif',
  groups: { region: '#0d8096', zone: '#2f9e6e', cluster: '#117a8b', project: '#4f6bed', network: '#7a5af8', team: '#d98e04', generic: '#64748b' },
}
const dark: ExportColours = {
  canvas: '#0f1218',
  panel: '#161a22',
  ink: '#e8eaf0',
  inkSoft: '#8a91a0',
  linkWords: '#9098a7',
  line: '#2a2f39',
  link: '#6a7383',
  accent: '#7d95f4',
  accentSoft: 'rgba(125, 149, 244, 0.16)',
  font: 'sans-serif',
  groups: { region: '#4fc3d9', zone: '#4cc08c', cluster: '#56c8d8', project: '#8fa4f6', network: '#a48ffb', team: '#ecb24a', generic: '#8792a6' },
}

const options: ScenarioSvgOptions = { look: 'light', scale: 1, floorMs: 3000, maxMs: 60000 }
const { model, homeId, flow } = scenarioModel()
const prefix = scenarioIdPrefix(homeId, flow.id)
const svg = scenarioSvgOf(model, homeId, packs, flow, options, colours, null)
const timeline = timelineOf(model, homeId, flow, { floorMs: 3000, maxMs: 60000, finalHoldMs: 0 })

const count = (text: string, part: string) => text.split(part).length - 1

/** The class the file's own root carries, and a selector named under it, so its rules reach the file alone. */
const scope = `s${prefix}`
const at = (selector: string) => selector.split(',').map((one) => `.${scope} ${one.trim()}`).join(', ')

/** The markup between two landmarks, read as a reader would scan for them. */
const between = (markup: string, from: string, to: string): string => {
  const start = markup.indexOf(from)
  return markup.slice(start, markup.indexOf(to, start))
}

/** The tags of one name, each ending at the first > outside quotes; a name is not read inside a longer one. */
const tagsOf = (markup: string, name: string): string[] => {
  const tags: string[] = []
  let at = markup.indexOf(`<${name}`)
  while (at !== -1) {
    if (/[A-Za-z]/.test(markup[at + name.length + 1] ?? '')) {
      at = markup.indexOf(`<${name}`, at + 1)
      continue
    }
    let quoted = false
    let end = at
    for (; end < markup.length; end += 1) {
      if (markup[end] === '"') quoted = !quoted
      if (markup[end] === '>' && !quoted) break
    }
    tags.push(markup.slice(at, end + 1))
    at = markup.indexOf(`<${name}`, end)
  }
  return tags
}

const attrOf = (tag: string, name: string): string => new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1] ?? ''

/** The value an element's key frames hold at one instant of the clip. */
const valueAt = (tag: string, ms: number, totalMs: number): string => {
  const times = attrOf(tag, 'keyTimes').split(';').map(Number)
  const values = attrOf(tag, 'values').split(';')
  let held = values[0] ?? ''
  for (const [at, time] of times.entries()) if (time * totalMs <= ms) held = values[at] ?? held
  return held
}

const middleOf = (at: number) => timeline.steps[at]!.startMs + timeline.steps[at]!.holdMs / 2

/** The overlay group of one step of the flow, up to where the next overlay begins or the dots do. */
const stepSectionOf = (file: string, index: number) => {
  const start = file.indexOf(`<g class="anim-step" data-step="${index}">`)
  if (start === -1) return ''
  const next = file.indexOf('<g class="anim-step"', start + 1)
  const dots = file.indexOf('<g class="anim-dot">', start + 1)
  return file.slice(start, next === -1 ? dots : Math.min(next, dots))
}

const stepSection = (index: number) => stepSectionOf(svg, index)

/** The caption group of one step of the flow, the groups standing in the order the steps play. */
const captionGroup = (index: number) => svg.split('<g class="anim-caption">')[index + 1]!

/** The dot groups, each carrying its own hide animate and its own motion. */
const dotGroups = svg.split('<g class="anim-dot">').slice(1)

/** The outline a lit block is drawn with, its drawn box grown by three units. */
const outlineOf = (id: string) => {
  const node = model.nodes.find((own) => own.id === id)!
  const box = drawnBoxOf(model, node, packs)
  return `<rect class="anim-outline" x="${box.x - 3}" y="${box.y - 3}" width="${box.w + 6}" height="${box.h + 6}" rx="10" fill="none" stroke="${colours.accent}" stroke-width="2"/>`
}

describe('the animated file', () => {
  it('is well formed and draws the diagram once', () => {
    expect(illFormedTags(svg)).toEqual([])
    expect(count(svg, 'class="block"')).toBe(4)
  })

  it('runs every animation on the clip clock, with key times that rise and only motion resets that drop', () => {
    const dur = `${timeline.totalMs / 1000}s`
    const tags = [...tagsOf(svg, 'animate'), ...tagsOf(svg, 'animateMotion')]
    expect(tags.length).toBeGreaterThan(0)
    for (const tag of tags) {
      expect(attrOf(tag, 'dur')).toBe(dur)
      const times = attrOf(tag, 'keyTimes').split(';').map(Number)
      expect(times[0]).toBe(0)
      expect(times.at(-1)).toBe(1)
      for (let at = 1; at < times.length; at += 1) {
        expect(times[at]).toBeGreaterThanOrEqual(times[at - 1]!)
        expect(times[at]).toBeLessThanOrEqual(1)
        if (times[at] === times[at - 1]) {
          expect(tag.startsWith('<animateMotion')).toBe(true)
          const points = attrOf(tag, 'keyPoints').split(';')
          expect(points[at - 1]).toBe('1')
          expect(points[at]).toBe('0')
        }
      }
    }
    for (const tag of tagsOf(svg, 'animateMotion')) {
      expect(attrOf(tag, 'keyPoints').split(';')).toHaveLength(attrOf(tag, 'keyTimes').split(';').length)
      expect(attrOf(tag, 'calcMode')).toBe('linear')
    }
  })

  it('keeps a quote in the flow\u2019s name from breaking the file, in the animation and in the still', () => {
    const named: Flow = { ...flow, name: 'Fix "checkout"' }
    const file = scenarioSvgOf(model, homeId, packs, named, options, colours, null)
    expect(illFormedTags(file)).toEqual([])
    expect(file).toContain('aria-label="Fix &quot;checkout&quot;"')
    const still = scenarioStillSvgOf(model, homeId, packs, named, { look: 'light', scale: 1 }, colours, null)
    expect(illFormedTags(still)).toEqual([])
  })
})

describe('the shape of a dot\u2019s run', () => {
  /** A motion's key frames as their times in milliseconds and their points along the line. */
  const framesOf = (tag: string) => {
    const times = attrOf(tag, 'keyTimes').split(';').map(Number)
    const points = attrOf(tag, 'keyPoints').split(';').map(Number)
    return times.map((time, at) => [time * timeline.totalMs, points[at]!] as const)
  }
  /** The motion of the dot that runs during one step of the flow. */
  const motionOf = (at: number) => {
    const group = dotGroups.filter((own) => valueAt(tagsOf(own, 'animate')[0]!, middleOf(at), timeline.totalMs) === '1')
    return tagsOf(group[0]!, 'animateMotion')[0]!
  }

  it('lays the breaker\u2019s pause and snap-back on the clock, and its boundary carries no reset pair', () => {
    const frames = framesOf(motionOf(5))
    const from = timeline.steps[5]!.startMs
    const at = (ms: number) => frames.find(([time]) => Math.abs(time - ms) < 0.1)
    expect(at(from + 0.45 * TRAVEL_MS)?.[1]).toBeCloseTo(0.62, 6)
    expect(at(from + 0.55 * TRAVEL_MS)?.[1]).toBeCloseTo(0.62, 6)
    expect(at(from + TRAVEL_MS)?.[1]).toBe(0)
    // The breaker's run ends where it began, so the boundary is its own last point and nothing stands twice there.
    expect(frames.filter(([time]) => Math.abs(time - (from + TRAVEL_MS)) < 0.1)).toHaveLength(1)
  })

  it('keeps the retry\u2019s out, back a little, and out again, with its reset pair at the boundary', () => {
    const frames = framesOf(motionOf(4))
    const from = timeline.steps[4]!.startMs
    const at = (ms: number) => frames.find(([time]) => Math.abs(time - ms) < 0.1)
    expect(at(from + 0.55 * TRAVEL_MS)?.[1]).toBe(1)
    expect(at(from + 0.7 * TRAVEL_MS)?.[1]).toBeCloseTo(0.85, 6)
    expect(at(from + TRAVEL_MS)?.[1]).toBe(1)
    const boundary = frames.filter(([time]) => Math.abs(time - (from + TRAVEL_MS)) < 0.1).map((frame) => frame[1])
    expect(boundary).toEqual([1, 0])
  })

  it('runs a reply back along a curved connection\u2019s own line', () => {
    // Orders API sits below the gateway here, so the curved line is a cubic with real breadth and its reversal can be told from it.
    const curved = {
      ...model,
      layout: { ...model.layout, orders: { x: 320, y: 200, w: 200, h: 64 } },
      edges: model.edges.map((own) => (own.id === 'gateway->orders' ? { ...own, line: 'curved' as const } : own)),
    }
    const file = scenarioSvgOf(curved, homeId, packs, flow, options, colours, null)
    const route = routesOf(curved, undefined, packs).get('gateway->orders')!
    expect(route.d).toContain('C')
    const motion = tagsOf(file, 'animateMotion').map((tag) => attrOf(tag, 'path')).find((path) => path !== route.d)!
    for (const share of [0.1, 0.3, 0.5, 0.7, 0.9]) {
      const walked = pointAlongRoute({ d: motion, points: route.points }, share)
      const back = pointAlongRoute(route, 1 - share)
      expect(walked.x).toBeCloseTo(back.x, 4)
      expect(walked.y).toBeCloseTo(back.y, 4)
    }
  })
})

describe('what a step does to the picture', () => {
  it('dims the blocks a step leaves out of its light, at the opacity the canvas dims them', () => {
    const dim = tagsOf(between(svg, '<g data-block="gateway"', '<g data-block="orders"'), 'animate').find((tag) => attrOf(tag, 'attributeName') === 'opacity')
    expect(dim).toBeDefined()
    expect(attrOf(dim!, 'calcMode')).toBe('discrete')
    expect(valueAt(dim!, middleOf(3), timeline.totalMs)).toBe('0.22')
    expect(valueAt(dim!, middleOf(1), timeline.totalMs)).toBe('1')
  })

  it('draws the travelled connection as an accent overlay, and animates no stroke on the line itself', () => {
    expect(svg).not.toContain('attributeName="stroke"')
    expect(svg).not.toContain('attributeName="stroke-width"')
    const link = between(svg, '<g data-link="orders-&gt;db"', '<g data-block="gateway"')
    const overlay = link.slice(link.indexOf('<g class="anim-travel"'))
    const route = routesOf(model, undefined, packs).get('orders->db')!
    expect(overlay).toContain(`<path class="anim-travel-line" d="${route.d}" fill="none" stroke="${colours.accent}" stroke-width="2.5"`)
    expect(overlay).toContain(`marker-end="url(#${prefix}arrowA)"`)
    const shown = tagsOf(overlay, 'animate').find((tag) => attrOf(tag, 'attributeName') === 'opacity')
    expect(valueAt(shown!, middleOf(3), timeline.totalMs)).toBe('1')
    expect(valueAt(shown!, middleOf(0), timeline.totalMs)).toBe('0')
  })

  it('moves the arrow of a connection to its start while its dot goes back', () => {
    const link = between(svg, '<g data-link="gateway-&gt;orders"', '<g data-link="orders-&gt;db"')
    // The drawn line's own arrow stands down while the dot walks the other way, and comes back after.
    const drawn = tagsOf(link, 'animate').find((tag) => attrOf(tag, 'attributeName') === 'marker-end' && attrOf(tag, 'href') === `#${prefix}e0`)
    const overlay = tagsOf(link, 'animate').filter((tag) => attrOf(tag, 'href') === '')
    const start = overlay.find((tag) => attrOf(tag, 'attributeName') === 'marker-start')
    const end = overlay.find((tag) => attrOf(tag, 'attributeName') === 'marker-end')
    expect(valueAt(drawn!, middleOf(2), timeline.totalMs)).toBe('none')
    expect(valueAt(drawn!, middleOf(1), timeline.totalMs)).toBe(`url(#${prefix}arrow)`)
    expect(valueAt(start!, middleOf(2), timeline.totalMs)).toBe(`url(#${prefix}arrowA)`)
    expect(valueAt(end!, middleOf(2), timeline.totalMs)).toBe('none')
    expect(dotGroups.some((group) => group.includes(`fill="${colours.panel}" stroke="${colours.accent}" stroke-width="2.5"`))).toBe(true)
  })

  it('hangs the marks of the presenter beside the words: a filling clock, the break, and the word again', () => {
    const clock = tagsOf(stepSection(3), 'animate').find((tag) => attrOf(tag, 'attributeName') === 'stroke-dasharray')
    expect(stepSection(3)).toContain('anim-clock-fill')
    expect(attrOf(clock!, 'values')).toBe('0 60;0 60;15 45;15 45')
    // The presenter's path is the reference: its dash pattern is read on the arc's own length, with nothing normalising it.
    expect(stepSection(3)).not.toContain('pathLength')
    expect(stepSection(3)).toContain('d="M0 -9A9 9 0 0 1 9 0"')
    expect(stepSection(4)).toContain('>again</text>')
    expect(stepSection(5)).toContain('d="M-6 3L6 -3"')
    expect(stepSection(1)).not.toContain('anim-clock')
  })

  it('greys a block out of action with a cross, and outlines the blocks a step lights', () => {
    const db = between(svg, '<g data-block="db"', '<g data-block="queue"')
    const filter = tagsOf(db, 'animate').find((tag) => attrOf(tag, 'attributeName') === 'filter')
    expect(filter).toBeDefined()
    expect(valueAt(filter!, middleOf(6), timeline.totalMs)).toBe(`url(#${prefix}grey)`)
    expect(valueAt(filter!, middleOf(3), timeline.totalMs)).toBe('none')
    expect(stepSection(6)).toContain('✕')
    expect(stepSection(3)).toContain(outlineOf('orders'))
    expect(stepSection(3)).toContain(outlineOf('db'))
    expect(stepSection(1)).toContain(outlineOf('gateway'))
    expect(stepSection(0)).toBe('')
  })
})

describe('the caption band', () => {
  it('reads the counter and the route above the words, for every kept step', () => {
    expect(count(svg, 'class="anim-caption"')).toBe(timeline.steps.length)
    const group = captionGroup(1)
    expect(group).toContain('2 / 11')
    expect(group).toContain('Gateway → Orders API')
    expect(group).toContain('The gateway asks Orders API to place the order.')
    const header = tagsOf(group, 'text')[0]!
    // The words of the step are the tspans that carry where they sit; the header's first line inherits its own.
    const words = tagsOf(group, 'tspan').find((tspan) => attrOf(tspan, 'y') !== '')!
    expect(Number(attrOf(header, 'y'))).toBeLessThan(Number(attrOf(words, 'y')))
  })

  it('grows the band for the step whose lines take the most room, wrapped at the room the picture leaves', () => {
    const layers = svgLayers(model, packs, { look: 'light', scale: 1 }, colours)
    const box = /viewBox="([^"]*)"/
      .exec(svg)![1]!
      .split(' ')
      .map(Number)
    const band = box[3]! - layers.total
    const room = box[2]! - 96
    const lines = (text: string) =>
      text
        .split('\n')
        .flatMap((line) => wrapText(line, 12, room)).length
    // Every step carries its header line above its words.
    const most = Math.max(...timeline.steps.map((step) => lines(step.frame.caption))) + 1
    expect(most).toBeGreaterThan(2)
    expect(band).toBe(16 + most * 15 + 12)
    expect(count(captionGroup(6), '<tspan')).toBe(wrapText(timeline.steps[6]!.frame.caption, 12, room).length + 1)
  })

  it('wraps an over-long route, and the fullest step stays inside the band', () => {
    const bad = hostileScenarioModel()
    const file = scenarioSvgOf(bad.model, bad.homeId, packs, bad.flow, options, colours, null)
    const layers = svgLayers(bad.model, packs, { look: 'light', scale: 1 }, colours)
    const box = /viewBox="([^"]*)"/
      .exec(file)![1]!
      .split(' ')
      .map(Number)
    const band = box[3]! - layers.total
    const groups = file.split('<g class="anim-caption">').slice(1).map((group) => group.slice(0, group.indexOf('</g>') + 4))
    const lines = groups.map((group) => count(group, '<tspan'))
    const fullest = groups[lines.indexOf(Math.max(...lines))]!
    // The long route is not left on one line to run past the edge of the picture.
    expect(fullest).toContain('dy="15"')
    const baselines = [...fullest.matchAll(/y="([^"]*)"/g)].map((match) => Number(match[1]))
    expect(Math.max(...baselines)).toBeLessThan(layers.top + layers.total + band)
    expect(band).toBe(16 + Math.max(...lines) * 15 + 12)
  })

  it('says so when a step has nothing to say, and does not let an empty label win', () => {
    const bad = hostileScenarioModel()
    const file = scenarioSvgOf(bad.model, bad.homeId, packs, bad.flow, options, colours, null)
    expect(file).toContain('No caption written yet for this step')
    expect(file).toContain('>writes</tspan>')
  })
})

describe('the box a block is drawn with', () => {
  it('outlines the height a block was drawn at, not the height it was stored at', () => {
    const bad = hostileScenarioModel()
    const file = scenarioSvgOf(bad.model, bad.homeId, packs, bad.flow, options, colours, null)
    const tall = bad.model.nodes.find((own) => own.name.startsWith('Payment Gateway'))!
    const drawn = drawnBoxOf(bad.model, tall, packs)
    expect(drawn.h).toBeGreaterThan(bad.model.layout[tall.id]!.h)
    const steps = timelineOf(bad.model, bad.homeId, bad.flow, { floorMs: 3000, maxMs: 60000, finalHoldMs: 0 }).steps
    const lit = steps.findIndex((step) => step.frame.lit.has(tall.id))
    const section = stepSectionOf(file, lit)
    const outlines = [...section.matchAll(/<rect class="anim-outline" x="([^"]*)" y="([^"]*)" width="([^"]*)" height="([^"]*)"/g)]
    const outline = outlines.find((own) => Number(own[1]) === drawn.x - 3)
    expect(Number(outline![4])).toBe(drawn.h + 6)
  })
})

describe('what the sheet shows of a scenario before anything is saved', () => {
  it('returns the file itself, moving or still, with what its timeline says worth telling', () => {
    const moving = scenarioPreviewOf(model, homeId, packs, flow, { look: 'light', scale: 1 }, colours, null, false)
    expect(moving.svg).toContain('<animateMotion')
    expect(moving.warnings).toContain('2 steps happen in another diagram and are shown as words.')
    const still = scenarioPreviewOf(model, homeId, packs, flow, { look: 'light', scale: 1 }, colours, null, true)
    expect(still.svg).not.toContain('<animate')
    expect(still.warnings).toEqual(moving.warnings)
  })

  it('counts the kept steps a part of which plays in another diagram, not the parts themselves', () => {
    // One step, and the parallel part it carries, both play in another diagram: two parts, one step.
    const away: Flow = {
      id: 'away',
      name: 'One step away',
      steps: [{
        id: 'a1',
        type: 'message',
        edge: 'gateway->orders',
        diagram: 'other',
        caption: 'The order is taken elsewhere.',
        parallel: [{ id: 'a2', type: 'note', diagram: 'other', caption: 'Their runbook follows along.' }],
      }],
    }
    const { warnings } = scenarioPreviewOf(model, homeId, packs, away, { look: 'light', scale: 1 }, colours, null, false)
    expect(warnings).toContain('1 step happens in another diagram and is shown as words.')
    expect(warnings).not.toContain('2 steps happen in another diagram and are shown as words.')
  })
})

describe('the reduced-motion block', () => {
  const style = between(svg, '<style>', '</style>')
  const reduce = style.slice(style.indexOf('@media (prefers-reduced-motion: reduce)'))

  it('carries the scope on the root of the file, in the animation and in the still', () => {
    expect(svg).toContain(`class="${scope}"`)
    const still = scenarioStillSvgOf(model, homeId, packs, flow, { look: 'light', scale: 1 }, colours, null)
    expect(still).toContain(`class="${scope}"`)
  })

  it('begins every selector of the sheet with the file\u2019s own root', () => {
    for (const file of [svg, scenarioStillSvgOf(model, homeId, packs, flow, { look: 'auto', scale: 1 }, colours, dark)]) {
      const sheet = file.slice(file.indexOf('<style>') + '<style>'.length, file.indexOf('</style>'))
      for (const line of sheet.split('\n')) {
        if (!line.includes('{') || line.trim().startsWith('@media')) continue
        for (const selector of line.trim().slice(0, line.trim().lastIndexOf('{')).split(',')) {
          expect(selector.trim().startsWith(`.${scope} `), selector).toBe(true)
        }
      }
    }
  })

  it('has a reset for everything the file animates, and freezes the groups that move', () => {
    const reset = new Set([...reduce.matchAll(/([a-z-]+): [^;}\n]*!important/g)].map((match) => match[1]!))
    const moved = new Set(tagsOf(svg, 'animate').map((tag) => attrOf(tag, 'attributeName')))
    expect([...moved].sort()).toEqual([...reset].sort())
    expect(style).not.toContain(':has(')
    expect(reduce).toContain(`${at('.anim-step')}, ${at('.anim-dot')}, ${at('.anim-caption')}, ${at('.anim-clock-fill')} { display: none; }`)
    expect(reduce).toContain(`${at('.anim-still')} { display: inline; }`)
    expect(style).toContain(`${at('.anim-still')} { display: none; }`)
    // The reset names the group by the id the file made up for it, never by the id of the diagram.
    const dbGroup = /<g data-block="db" id="([^"]*)"/.exec(svg)![1]!
    expect(reduce).toContain(`[id="${dbGroup}"] { filter: none !important; }`)
    // A travelled connection is an overlay that stands down under the rule, and no light colour is named.
    expect(reduce).toContain(`${at('.anim-travel')} { opacity: 0 !important; }`)
    expect(reduce).not.toContain(colours.link)
  })

  it('carries the still caption in the animated file, hidden until reduced motion asks for it', () => {
    expect(svg).toContain('class="anim-still"')
    expect(svg).toContain('Place an order · 11 steps')
    expect(style).toContain(`.${scope} .anim-still { display: none; }`)
    expect(reduce).toContain(`.${scope} .anim-still { display: inline; }`)
  })

  it('keeps the still caption hidden until reduced motion asks for it', () => {
    const before = style.slice(0, style.indexOf('@media (prefers-reduced-motion: reduce)'))
    expect(before).toContain(`.${scope} .anim-still { display: none; }`)
    expect(before).not.toContain('.anim-step')
    expect(before).not.toContain('.anim-dot')
    expect(before).not.toContain('.anim-caption')
  })
})

describe('the looks', () => {
  it('writes the dark rules of an auto look for everything the picture draws, and none for light', () => {
    const auto = scenarioSvgOf(model, homeId, packs, flow, { ...options, look: 'auto', legend: true }, colours, dark)
    expect(auto).toContain('@media (prefers-color-scheme: dark)')
    const block = auto.slice(auto.indexOf('@media (prefers-color-scheme: dark)'))
    // The dark rules are plain, so an animated value still wins over them.
    expect(block).not.toContain('!important')
    expect(block).toContain(`${at('.background')} { fill: ${dark.canvas}; }`)
    expect(block).toContain(`${at('.block')} { fill: ${dark.panel}; stroke: ${dark.line}; }`)
    expect(block).toContain(`${at('.link')} { stroke: ${dark.link}; }`)
    // The words of blocks and notes, and of a group's own label, and the words on connections, in the dark ink of each.
    expect(block).toContain(`${at(`[data-block] text[fill="${colours.ink}"], [data-group] text[fill="${colours.ink}"]`)} { fill: ${dark.ink}; }`)
    expect(block).toContain(`${at(`[data-block] text[fill="${colours.inkSoft}"], [data-group] text[fill="${colours.inkSoft}"]`)} { fill: ${dark.inkSoft}; }`)
    expect(block).toContain(`${at(`.link-words[fill="${colours.linkWords}"]`)} { fill: ${dark.linkWords}; }`)
    expect(block).toContain(`${at(`.link-words[fill="${colours.inkSoft}"]`)} { fill: ${dark.inkSoft}; }`)
    // The outline of a group and the words on it, in each kind's own dark colour.
    for (const kind of ['region', 'generic'] as const) {
      expect(block).toContain(`${at(`.group[fill="${colours.groups[kind]}"], .group[stroke="${colours.groups[kind]}"]`)} { fill: ${dark.groups[kind]}; stroke: ${dark.groups[kind]}; }`)
      expect(block).toContain(`${at(`[data-block] text[fill="${colours.groups[kind]}"], [data-group] text[fill="${colours.groups[kind]}"]`)} { fill: ${dark.groups[kind]}; }`)
    }
    expect(block).toContain(`${at('.legend text')} { fill: ${dark.ink}; }`)
    // The title's soft ink must out-rank the rule for the key's words, so its selector carries the key's own class.
    expect(block).toContain(`${at('.legend .legend-title')} { fill: ${dark.inkSoft}; }`)
    expect(block).toContain(`${at('.legend-line path')} { stroke: ${dark.link}; }`)
    // The caption band and the still line are the emitter's own words, and they turn dark with the rest.
    expect(block).toContain(`${at(`.anim-caption text[fill="${colours.ink}"]`)} { fill: ${dark.ink}; }`)
    expect(block).toContain(`${at(`.anim-caption text[fill="${colours.inkSoft}"]`)} { fill: ${dark.inkSoft}; }`)
    expect(block).toContain(`${at('.anim-still text')} { fill: ${dark.inkSoft}; }`)
    // The parts of the animation, each in its dark counterpart: the line over a travelled
    // connection, both arrows, the outlines, the cross, the break and the word again, the dots,
    // and the disc of the clock.
    expect(block).toContain(`${at('.anim-travel-line')} { stroke: ${dark.accent}; }`)
    expect(block).toContain(`${at(`[id="${prefix}arrow"] path`)} { fill: ${dark.link}; stroke: ${dark.link}; }`)
    expect(block).toContain(`${at(`[id="${prefix}arrowA"] path`)} { fill: ${dark.accent}; stroke: ${dark.accent}; }`)
    expect(block).toContain(`${at('.anim-outline')} { stroke: ${dark.accent}; }`)
    expect(block).toContain(`${at('.anim-cross circle')} { fill: ${DANGER.dark.cross}; }`)
    expect(block).toContain(`${at('.anim-cross text')} { fill: ${DANGER.dark.onCross}; }`)
    expect(block).toContain(`${at('.anim-break')} { stroke: ${DANGER.dark.warn}; }`)
    expect(block).toContain(`${at('.anim-again text')} { fill: ${dark.accent}; stroke: ${dark.canvas}; }`)
    expect(block).toContain(`${at(`.anim-dot circle[fill="${colours.accent}"]`)} { fill: ${dark.accent}; stroke: ${dark.panel}; }`)
    expect(block).toContain(`${at(`.anim-dot circle[fill="${colours.panel}"]`)} { fill: ${dark.panel}; stroke: ${dark.accent}; }`)
    expect(block).toContain(`${at('.anim-clock circle')} { fill: ${dark.panel}; stroke: ${dark.accent}; }`)
    expect(block).toContain(`${at('.anim-clock path')} { stroke: ${dark.accent}; }`)
    expect(svg).not.toContain('@media (prefers-color-scheme: dark)')
  })

  it('carries the wrappers the dark rules read on the still of an auto look, so its words turn dark too', () => {
    const still = scenarioStillSvgOf(model, homeId, packs, flow, { look: 'auto', scale: 1 }, colours, dark)
    expect(still).toContain('data-block=')
    const block = still.slice(still.indexOf('@media (prefers-color-scheme: dark)'))
    expect(block).toContain(`${at(`[data-block] text[fill="${colours.ink}"], [data-group] text[fill="${colours.ink}"]`)} { fill: ${dark.ink}; }`)
    expect(block).toContain(`${at(`[data-block] text[fill="${colours.groups.generic}"], [data-group] text[fill="${colours.groups.generic}"]`)} { fill: ${dark.groups.generic}; }`)
  })

  it('bakes the dark colours of the band\u2019s words for a dark look', () => {
    const baked = scenarioSvgOf(model, homeId, packs, flow, { ...options, look: 'dark' }, dark, null)
    const group = baked.split('<g class="anim-caption">')[1]!
    expect(group).toContain(`fill="${dark.inkSoft}"`)
    expect(group).toContain(`fill="${dark.ink}"`)
    expect(group).not.toContain(`fill="${colours.ink}"`)
    const still = scenarioStillSvgOf(model, homeId, packs, flow, { look: 'dark', scale: 1 }, dark, null)
    expect(still).toContain(`fill="${dark.inkSoft}"`)
  })
})

describe('the ids', () => {
  it('carries the scenario prefix on every id, and two scenarios of one diagram share none', () => {
    // A letter first, so the prefix is a name XML takes: the exporter turns away one that starts any other way.
    expect(prefix).toMatch(/^s[0-9a-f]{8}$/)
    for (const match of svg.matchAll(/\sid="([^"]*)"/g)) expect(match[1]!.startsWith(prefix)).toBe(true)
    const second: Flow = { id: 'second', name: 'Second', steps: [{ id: 'b1', type: 'intro', caption: 'One.' }, { id: 'b2', type: 'conclusion', caption: 'Two.' }] }
    const other = scenarioSvgOf(model, homeId, packs, second, options, colours, null)
    // An id stands once in each file's markup; the style names an id again where it resets one, and that is a reference, not a second element.
    const ids = [...`${svg}${other}`.matchAll(/\sid="([^"]*)"/g)].map((match) => match[1]!)
    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe('ids a reader typed, kept out of the file\u2019s style', () => {
  const bad = hostileScenarioModel()
  const badPrefix = scenarioIdPrefix(bad.homeId, bad.flow.id)
  const badFile = scenarioSvgOf(bad.model, bad.homeId, packs, bad.flow, options, colours, null)
  const badStill = scenarioStillSvgOf(bad.model, bad.homeId, packs, bad.flow, { look: 'auto', scale: 1 }, colours, dark)
  const typed = [...bad.model.nodes.map((own) => own.id), ...bad.model.edges.map((own) => own.id)]
  const sheetOf = (file: string) => file.slice(file.indexOf('<style>') + '<style>'.length, file.indexOf('</style>'))

  it('names no id of the diagram in the generated rules, of the animation or of the still', () => {
    for (const sheet of [sheetOf(badFile), sheetOf(badStill)]) {
      expect(sheet).not.toContain('&')
      expect(sheet).not.toContain('<')
      for (const id of typed) expect(sheet).not.toContain(id)
    }
    expect(illFormedTags(badFile)).toEqual([])
    expect(illFormedTags(badStill)).toEqual([])
  })

  it('carries the ids of the diagram only through attribute(), where every mark-up sign is escaped', () => {
    for (const id of bad.model.nodes.map((own) => own.id)) expect(badFile).toContain(`data-block="${attribute(id)}"`)
    expect(badFile).toContain(`data-link="${attribute('e<2')}"`)
    expect(badFile).toContain(`data-link-words="${attribute('e<2')}"`)
    // Every id the file writes is one the file made up, so a quote in a reader's id is never read as one.
    for (const match of badFile.matchAll(/\sid="([^"]*)"/g)) expect(match[1]!.startsWith(badPrefix)).toBe(true)
    expect(badFile).not.toContain('<script')
  })
})

describe('steps that play in another diagram', () => {
  it('plays the local part of a remote parent, and reads both captions', () => {
    const group = captionGroup(8)
    expect(group).toContain('Another team walks their own runbook.')
    expect(group).toContain('The queue keeps taking orders here.')
    const here = dotGroups.filter((group2) => valueAt(tagsOf(group2, 'animate')[0]!, middleOf(8), timeline.totalMs) === '1')
    expect(here.length).toBeGreaterThan(0)
    const motion = tagsOf(here[0]!, 'animateMotion')[0]!
    expect(attrOf(motion, 'path')).toBe(routesOf(model, undefined, packs).get('orders->queue')!.d)
  })

  it('shows the whole diagram for a step whose parts all play elsewhere, and reads its caption', () => {
    const step = timeline.steps[9]!
    expect(step.frame.whole).toBe(true)
    const window = middleOf(9)
    for (const tag of tagsOf(svg, 'animate')) {
      const values = attrOf(tag, 'values')
      if (attrOf(tag, 'attributeName') !== 'opacity' || !(values.includes('0.22') || values.includes('0.15'))) continue
      expect(valueAt(tag, window, timeline.totalMs)).toBe('1')
    }
    expect(captionGroup(9)).toContain('Their runbook says to wait the breaker out.')
  })

  it('carries the timeline\u2019s count of what was kept and of what plays elsewhere', () => {
    expect(timeline.trimmed).toBeNull()
    expect(timeline.elsewhere).toBe(2)
    expect(timeline.steps).toHaveLength(11)
  })
})

describe('the still', () => {
  it('draws the picture with nothing moving and nothing dimmed, and its caption in the open', () => {
    const still = scenarioStillSvgOf(model, homeId, packs, flow, { look: 'light', scale: 1 }, colours, null)
    expect(illFormedTags(still)).toEqual([])
    expect(still).not.toContain('<animate')
    expect(still).not.toContain('animateMotion')
    expect(still).toContain('class="anim-still"')
    expect(still).toContain('Place an order · 11 steps')
    // The still stands where the animation would, under the rule, so its caption is never hidden away.
    expect(still).not.toContain('display: none')
    expect(still).not.toContain('@media (prefers-reduced-motion: reduce)')
    expect(still).not.toContain(' opacity="0.')
  })
})

describe('a step that names what is no longer in the diagram', () => {
  it('renders as its caption, and throws nothing', () => {
    const ghost: Flow = { ...flow, steps: [...flow.steps, { id: 'ghost', type: 'message', edge: 'gone->nowhere', caption: 'A step whose connection is gone.' }] }
    const file = scenarioSvgOf(model, homeId, packs, ghost, options, colours, null)
    expect(illFormedTags(file)).toEqual([])
    expect(file).toContain('A step whose connection is gone.')
  })

  it('renders a flow of only an intro and a conclusion with two captions and no dot', () => {
    const tiny: Flow = { id: 'tiny', name: 'Tiny', steps: [{ id: 't1', type: 'intro', caption: 'Before.' }, { id: 't2', type: 'conclusion', caption: 'After.' }] }
    const file = scenarioSvgOf(model, homeId, packs, tiny, options, colours, null)
    expect(count(file, 'class="anim-caption"')).toBe(2)
    expect(file).not.toContain('<animateMotion')
    expect(file).not.toContain('class="anim-step"')
  })
})

it('exports a whole brief or nothing, escaping prose and excluding unselected data', () => {
  const { model, homeId } = scenarioModel()
  const flow: Flow = { id: 'brief', name: 'A "title"', brief: true, steps: [
    { id: 'a', type: 'message', edge: 'gateway->orders', nodes: ['db'], caption: '<script> & '.repeat(20), scene: { purpose: 'Implementation', heading: '<Encrypt>', durationMs: 54000 } },
    { id: 'b', type: 'note', caption: 'Final outcome', scene: { purpose: 'Outcome', heading: 'Close', durationMs: 6000 } },
  ] }
  const options = { look: 'auto', scale: 2, floorMs: 3000, maxMs: 60000 } as const
  model.nodes[0]!.notes = 'Private notes'
  const preview = (reduce = false) => scenarioPreviewOf(model, homeId, packs, flow, options, colours, dark, reduce)
  const svg = scenarioSvgOf(model, homeId, packs, flow, options, colours, dark)
  expect(preview().svg).toBe(svg)
  expect(preview().warnings.join(' ')).toContain('Long text')
  expect(svg).toContain('&lt;script&gt; &amp;')
  expect(svg).toContain('&lt;Encrypt&gt;')
  expect(svg.match(/<animateMotion/g)).toHaveLength(1)
  expect(svg).toContain('Orders DB')
  expect(svg).toContain('Final outcome')
  expect(svg).toContain('dur="60s"')
  expect(svg).not.toMatch(/<script|Private notes|href=/)
  expect(preview(true).svg).not.toContain('<animate')
  flow.steps[1]!.scene!.durationMs = 6100
  expect(preview().svg).toBe('')
  expect(preview().warnings[0]).toContain('0.1 s over')
  expect(() => scenarioSvgOf(model, homeId, packs, flow, options, colours, dark)).toThrow(/Shorten/)
})
