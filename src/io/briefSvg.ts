import { rectOf } from '../model/groups.ts'
import { isNote } from '../model/notes.ts'
import { outlineOf } from '../model/briefOutline.ts'
import type { Flow, Model } from '../model/types.ts'
import { EXPORT_MAX_MS } from '../model/scenarioTimeline.ts'
import type { ScenarioTimeline, TimelineStep } from '../model/scenarioTimeline.ts'
import { attribute } from './exportSvgPicture.ts'
import { escapeSvgText } from './exportSvgBlocks.ts'
import type { ExportColours } from './exports.ts'
import { briefCaption, wrappedLines } from './scenarioCaption.ts'
import { DANGER } from './scenarioSvgStyle.ts'

const glyphs: Record<string, string> = {
  user: 'M12 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10M3 22v-2a6 6 0 0 1 6-6h6a6 6 0 0 1 6 6v2',
  client: 'M2 3h20v18H2zM2 9h20M6 6h1M10 6h1',
  service: 'M2 3h20v7H2zM2 14h20v7H2zM6 6.5h2M6 17.5h2',
  fileStore: 'M2 5h8l3 3h9v13H2z',
}

function palette(c: ExportColours, dark: boolean) {
  return `--paper:${c.canvas};--card:${c.panel};--ink:${c.ink};--line:${c.line};--accent:${c.accent};--soft:${c.accentSoft};--warning:${DANGER[dark ? 'dark' : 'light'].warn}`
}

type Motion = (step: TimelineStep, path: string) => string

/** Crop to the active blocks. Preserve the dominant axis and direction while allowing room for readable names. */
function focus(model: Model, step: TimelineStep, motion: Motion) {
  const { lit, down, travelling } = step.frame
  const blocks = model.nodes.filter((node) => (lit.has(node.id) || down.has(node.id)) && !isNote(node))
    .map((node) => ({ node, box: rectOf(model, node.id) }))
  const [a, b] = blocks
  if (!a) return { height: 0, picture: '' }
  const horizontal = blocks.length === 2 && b && Math.abs(b.box.x - a.box.x) > Math.abs(b.box.y - a.box.y)
  blocks.sort((l, r) => horizontal ? l.box.x - r.box.x : l.box.y - r.box.y || l.box.x - r.box.x)
  const travel = travelling[0]
  const edge = model.edges.find((own) => own.id === travel?.edge)
  // Keep the travelled pair adjacent above extra highlights, preserving their spatial order.
  const endpoints = edge ? blocks.filter(({ node }) => node.id === edge.from || node.id === edge.to) : []
  const ordered = endpoints.length === 2 && blocks.length > 2
    ? [...endpoints, ...blocks.filter((block) => !endpoints.includes(block))]
    : blocks
  const width = horizontal ? 270 : 508
  const labels = ordered.map(({ node }) => wrappedLines(node.name, 26, width - 84))
  const height = 44 + Math.max(1, ...labels.map((lines) => lines.length)) * 32
  const gap = 72
  const cards = ordered.map(({ node }, index) => {
    const x = horizontal ? 40 + index * 370 : 106
    const y = horizontal ? 0 : index * (height + gap)
    const lines = labels[index]!
    const path = Object.hasOwn(glyphs, node.type) ? glyphs[node.type] : 'M3 3h18v18H3z'
    const color = down.has(node.id) ? 'var(--warning)' : 'var(--accent)'
    return `<g transform="translate(${x} ${y})">
<rect width="${width}" height="${height}" rx="16" fill="var(--card)" stroke="${color}" stroke-width="3"/>
<path transform="translate(20 ${height / 2 - 15}) scale(1.25)" d="${path}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>
${lines.map((line, at) => `<text x="66" y="${height / 2 + 9 + (at - (lines.length - 1) / 2) * 32}" font-size="26" font-weight="600" fill="var(--ink)">${escapeSvgText(line)}</text>`).join('')}</g>`
  })
  if (edge && travel && endpoints.length === 2) {
    const reverse = ordered[0]!.node.id !== (travel.back ? edge.to : edge.from)
    const length = horizontal ? 96 : gap - 4
    const origin = horizontal ? `312 ${height / 2}` : `360 ${height + 2}`
    cards.push(`<g transform="translate(${origin}) rotate(${horizontal ? 0 : 90})${reverse ? ` translate(${length} 0) scale(-1 1)` : ''}">
<path d="M0 0H${length - 4}m-12 -11 12 11-12 11" stroke="var(--accent)" stroke-width="4" fill="none"/>
<circle r="9" fill="var(--accent)" stroke="var(--paper)" stroke-width="3">${motion(step, `M0 0H${length - 4}`)}</circle></g>`)
  }
  return { picture: cards.join(''), height: horizontal ? height : blocks.length * (height + gap) - gap }
}

export function briefSvg(model: Model, flow: Flow, timeline: ScenarioTimeline, scope: string, scale: number, colours: ExportColours, dark: ExportColours | null, motion: Motion, still: boolean, darkLook: boolean) {
  const { steps, totalMs } = timeline
  const frames = steps.map((step) => ({ step, caption: briefCaption(step, 'var(--ink)'), focus: focus(model, step, motion) }))
  const top = Math.max(...frames.map((frame) => frame.caption.height))
  const room = Math.max(140, ...frames.map((frame) => frame.focus.height))
  const height = top + room + 54
  const body = frames.map(({ step, caption, focus }, index) => {
    const scene = step.frame.step!.scene!
    const color = scene.purpose === 'Trade-off' ? 'var(--warning)' : 'var(--accent)'
    const start = step.startMs
    const end = start + step.holdMs
    const times = [...new Set([0, start, start + 220, end - 220, end, totalMs])]
    const opacity = times.map((time) => time > start && time < end ? 1 : 0)
    const animation = `<animate attributeName="opacity" values="${opacity.join(';')}" keyTimes="${times.map((time) => time / totalMs).join(';')}" dur="${totalMs / 1000}s" repeatCount="indefinite"/>`
    const progress = 640 / steps.length
    const y = focus.height ? 0 : (top + room - caption.height) / 2
    return `<g class="scene" data-step="${index}" opacity="${index === 0 ? 1 : 0}">
${still ? '' : animation}
<text x="40" y="58" font-size="23" font-weight="700" fill="${color}">${index + 1} / ${steps.length}　${scene.purpose.toUpperCase()}</text>
<g transform="translate(0 ${y})">${caption.text}</g>
<g transform="translate(0 ${top + (room - focus.height) / 2})">${focus.picture}</g>
<rect x="40" y="${height - 24}" width="${progress * (index + 1)}" height="6" rx="3" fill="${color}"/></g>`
  })
  const freeze = `.${scope} .scene{display:none} .${scope} .scene:last-of-type{display:inline;opacity:1!important} .${scope} circle{display:none}`
  return `<svg xmlns="http://www.w3.org/2000/svg" class="${scope}" width="${720 * scale}" height="${height * scale}" viewBox="0 0 720 ${height}" role="img" aria-label="${attribute(flow.name)}" font-family="system-ui,sans-serif">
<desc>${escapeSvgText(outlineOf(model, flow))}</desc>
<style>.${scope}{${palette(colours, darkLook)}}
${dark ? `@media(prefers-color-scheme:dark){.${scope}{${palette(dark, true)}}}` : ''}
${still ? freeze : `@media(prefers-reduced-motion:reduce){${freeze}}`}</style>
<rect width="100%" height="100%" fill="var(--paper)"/>
<rect x="40" y="${height - 24}" width="640" height="6" rx="3" fill="var(--line)"/>
${body.join('\n')}
</svg>
`
}

export function briefWarnings(flow: Flow, timeline: ScenarioTimeline): string[] {
  if (timeline.totalMs > EXPORT_MAX_MS) {
    return [`${(timeline.totalMs - EXPORT_MAX_MS) / 1000} s over the 60 s limit. Edit scenes in Flows before downloading.`]
  }
  const warnings = [`${timeline.totalMs / 1000} s · ${timeline.steps.length} scenes · loops`]
  if (timeline.steps.some((step) => briefCaption(step, 'var(--ink)').long)) warnings.push('Long text expands the frame. Check readability on phones.')
  if (flow.steps.some((step) => step.scene?.missingFocus)) warnings.push('Missing focus. Reconnect in Flows.')
  return warnings
}
