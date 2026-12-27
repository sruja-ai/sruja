import { describe, expect, it } from 'vitest'
import { updateBlock } from '../model/blockOps.ts'
import { defineBlockType } from '../model/ops.ts'
import { legendOf } from '../model/legend.ts'
import { parseModel } from '../model/validate.ts'
import { core } from '../packs/core/manifest.ts'
import { packsOfModel } from '../packs/appRegistry.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { LINE_MEANING, OPENS_MEANING } from '../model/legend.ts'
import { textWidth } from '../model/text.ts'
import type { ExportColours } from './exports.ts'
import { mermaidOf, svgOf } from './exports.ts'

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

/** A tag that is well formed: a name, then attributes that are each a name and a value in double quotes. */
const WELL_FORMED_TAG = /^<(?:[a-z][\w:-]*(?:\s+[\w:-]+="[^"]*")*\s*\/?|\/[a-z][\w:-]*\s*|!--[\s\S]*--|\?[\s\S]*\?)>$/i

/**
 * The tags of a markup that are not well formed. A picture that is not well formed does not open in a viewer, and
 * looking for words in it, as the other tests do, would not notice.
 */
function illFormedTags(markup: string): string[] {
  const bad: string[] = []
  for (let at = markup.indexOf('<'); at !== -1; at = markup.indexOf('<', at + 1)) {
    // A tag ends at the first > that is outside quotes.
    let quoted = false
    let end = at
    for (; end < markup.length; end++) {
      if (markup[end] === '"') quoted = !quoted
      if (markup[end] === '>' && !quoted) break
    }
    const tag = markup.slice(at, end + 1)
    if (!WELL_FORMED_TAG.test(tag)) bad.push(tag.slice(0, 60))
    at = end
  }
  return bad
}

const note = (id: string, name: string) => ({ ...node(id, 'note'), name })

// Three blocks in a row, each 200 by 64, at x = 0, 240 and 480.
const shop = model(
  [node('svc1', 'service'), node('db1', 'database'), node('ext1', 'externalSystem')],
  [edge('svc1', 'db1', { call: 'async' }, 'to-db'), edge('db1', 'ext1', {}, 'to-ext')],
)

describe('mermaidOf', () => {
  it('writes each block once, in a shape that says what kind it is', () => {
    const text = mermaidOf(shop, packs)

    expect(text.startsWith('flowchart LR\n')).toBe(true)
    expect(text).toContain('svc1["svc1"]')
    expect(text).toContain('db1[("db1")]')
    expect(text).toContain('ext1(["ext1"])')
    expect(text.match(/svc1\[/g)).toHaveLength(1)
  })

  it('writes each connection, dotted when the call is asynchronous, with its label in quotes', () => {
    const text = mermaidOf(shop, packs)

    expect(text).toContain('svc1 -.-> db1')
    expect(text).toContain('db1 --> ext1')
    expect(mermaidOf(model([node('a', 'service'), node('b', 'database')], [{ ...edge('a', 'b'), label: 'order lines' }]), packs)).toContain('a -->|"order lines"| b')
  })

  it('reads a connection that says nothing as a synchronous call', () => {
    expect(mermaidOf(model([node('a', 'service'), node('b', 'database')], [edge('a', 'b')]), packs)).toContain('a --> b')
  })

  it('keeps a quote, a pipe or an angle bracket in a name or a label from breaking the text', () => {
    const awkward = model([node('a', 'service'), { ...node('b', 'database'), name: 'Orders "main" <primary>' }], [{ ...edge('a', 'b'), label: 'x | y' }])

    const text = mermaidOf(awkward, packs)

    expect(text).toContain('b[("Orders #quot;main#quot; #lt;primary#gt;")]')
    expect(text).toContain('a -->|"x #124; y"| b')
  })

  it('gives another name to an id that Mermaid could not read, and keeps the ends of a connection agreed', () => {
    const odd = model([node('zone a', 'service'), node('end', 'database'), node('2fast', 'cache')], [edge('zone a', 'end'), edge('end', '2fast')])

    const text = mermaidOf(odd, packs)

    expect(text).toContain('n0["zone a"]')
    expect(text).toContain('n1[("end")]')
    expect(text).toContain('n2["2fast"]')
    expect(text).toContain('n0 --> n1')
    expect(text).toContain('n1 --> n2')
  })

  it('puts the blocks of a group inside a subgraph, and a group inside its group', () => {
    const grouped = model([
      node('lake', 'group'),
      node('zone-raw', 'group'),
      node('svc1', 'service'),
      node('db1', 'database'),
    ])
    grouped.nodes[1] = { ...grouped.nodes[1]!, parent: 'lake' }
    grouped.nodes[2] = { ...grouped.nodes[2]!, parent: 'zone-raw' }
    grouped.nodes[3] = { ...grouped.nodes[3]!, parent: 'lake' }

    const text = mermaidOf(grouped, packs)

    expect(text).toContain('subgraph lake["lake"]')
    expect(text).toContain('  subgraph zone-raw["zone-raw"]')
    expect(text).toContain('      svc1["svc1"]\n    end')
    expect(text).toContain('  db1[("db1")]')
    expect(text).toContain('    db1[("db1")]\n  end')
  })

  it('dots each connection whose interaction is unspecified, named by its place among the connections written', () => {
    const undecided = model(
      [node('a', 'service'), node('b', 'database'), node('c', 'queue'), node('d', 'cache')],
      [edge('a', 'b', { call: 'async' }), edge('a', 'c', { interaction: 'unspecified' }), edge('a', 'd'), edge('b', 'c', { interaction: 'unspecified' })],
    )

    const text = mermaidOf(undecided, packs)

    // Every arrow and its words are as before: a connection that says nothing of what it does keeps the arrow of a call.
    expect(text).toContain('a -.-> b')
    expect(text).toContain('a -->|"unspecified"| c')
    expect(text).toContain('a --> d')
    expect(text).toContain('b -->|"unspecified"| c')
    // One statement, after every connection, naming the second and the fourth, with the dot the picture draws.
    expect(text).toMatch(/\n {2}linkStyle 1,3 stroke-dasharray: 1 5\n$/)
    expect(text.match(/^ {2}linkStyle .*$/gm)).toHaveLength(1)
  })

  it('dots a connection whose interaction is unspecified under a label someone wrote, and keeps the label', () => {
    const written = model([node('a', 'service'), node('b', 'database')], [{ ...edge('a', 'b', { interaction: 'unspecified' }), label: 'order lines' }])

    const text = mermaidOf(written, packs)

    expect(text).toContain('a -->|"order lines"| b')
    expect(text.match(/^ {2}linkStyle .*$/gm)).toEqual(['  linkStyle 0 stroke-dasharray: 1 5'])
  })

  it('numbers a connection by its place among the ones written, so a connection left out takes no number', () => {
    // The first two connections are left out, both with an unspecified interaction: one is drawn to a note, and one to a block that is not in the diagram.
    const left = model(
      [note('n', 'Who owns this?'), node('svc', 'service'), node('db', 'database'), node('ext', 'externalSystem')],
      [
        edge('svc', 'n', { interaction: 'unspecified' }, 'to-note'),
        edge('svc', 'gone', { interaction: 'unspecified' }, 'to-gone'),
        edge('svc', 'db', {}, 'to-db'),
        edge('db', 'ext', { interaction: 'unspecified' }, 'to-ext'),
      ],
    )

    const text = mermaidOf(left, packs)

    // The connection lines of the text, in the order Mermaid numbers them.
    expect(text.split('\n').filter((line) => line.includes('-->') || line.includes('-.->'))).toEqual(['  svc --> db', '  db -->|"unspecified"| ext'])
    // The last connection is the second one written, and would be the fourth if those left out were counted.
    expect(text.match(/^ {2}linkStyle .*$/gm)).toEqual(['  linkStyle 1 stroke-dasharray: 1 5'])
  })

  it('writes no style when every connection says what it does', () => {
    expect(mermaidOf(shop, packs)).not.toContain('linkStyle')
    expect(mermaidOf(model(), packs)).not.toContain('linkStyle')
  })
})

describe('svgOf', () => {
  const count = (svg: string, part: string) => svg.split(part).length - 1

  it('draws a box with the name for every block, and a line with an arrowhead for every connection', () => {
    const svg = svgOf(shop, packs, { look: 'light', scale: 1 }, colours)

    expect(count(svg, '<rect class="block"')).toBe(3)
    expect(count(svg, '<path class="link"')).toBe(2)
    expect(svg).toContain('marker-end="url(#arrow)"')
    expect(count(svg, '>svc1<')).toBe(1)
    expect(count(svg, '>db1<')).toBe(1)
  })

  it('shows what kind of block it is: the icon, a line under the name, a dashed edge for an outside system', () => {
    const svg = svgOf(shop, packs, { look: 'light', scale: 1 }, colours)

    expect(count(svg, '<svg')).toBeGreaterThan(3)
    expect(svg).toContain('1 instance (default)')
    expect(svg).toContain('stateless (default)')
    expect(count(svg, 'stroke-dasharray="5 4"')).toBe(1)
  })

  it('writes a connection with its label and its style, and dotted when the call is asynchronous', () => {
    const styled = model([node('a', 'service'), node('b', 'database')], [{ ...edge('a', 'b', { call: 'async' }), label: 'orders', line: 'curved' }])
    const svg = svgOf(styled, packs, { look: 'light', scale: 1 }, colours)

    expect(svg).toContain('>orders<')
    expect(svg).toContain(' stroke-dasharray="5 5"')
    expect(svg).toMatch(/<path class="link" d="M200 32C/)
  })

  it('draws the words on a connection over its line, with the line cut away under them', () => {
    const svg = svgOf(model([node('a', 'service'), node('b', 'database')], [{ ...edge('a', 'b'), label: 'orders' }]), packs, { look: 'light', scale: 1 }, colours)

    // The lines are drawn under a mask that is black where the words are, and the words are drawn after all the lines.
    expect(svg).toContain('<g mask="url(#link-words)">')
    expect(svg).toContain('fill="white"')
    expect(count(svg, 'fill="black"')).toBe(1)
    expect(svg.indexOf('>orders<')).toBeGreaterThan(svg.lastIndexOf('class="link"'))
    expect(svg).toMatch(/<text class="link-words" [^>]*font-size="11.5" font-weight="500" fill="#3b4252">orders<\/text>/)
  })

  it('puts on the line what a connection says it does, when it has no label of its own', () => {
    // Two blocks with 200 between them, so that the words have room on one line.
    const said = model([node('a', 'service'), node('b', 'database')], [edge('a', 'b', { interaction: 'reads', protocol: 'sql' })])
    said.layout.b!.x = 400

    expect(mermaidOf(said, packs)).toContain('a -->|"SQL · reads"| b')
    // Lighter than a label someone wrote, so that the two can be told apart.
    expect(svgOf(said, packs, { look: 'light', scale: 1 }, colours)).toMatch(/<text class="link-words" [^>]*font-weight="400" fill="#667085">SQL · reads<\/text>/)
    // Dotted when what it does is send, take or stream, which do not wait, and solid for a use.
    expect(mermaidOf(model([node('a', 'service'), node('b', 'queue')], [edge('a', 'b', { interaction: 'takes' })]), packs)).toContain('a -.->|"takes"| b')
    const streamed = model([node('app', 'client'), node('player', 'service'), node('person', 'user')], [edge('app', 'player', { interaction: 'stream', protocol: 'udp' }), edge('person', 'app', { interaction: 'uses' })])
    expect(mermaidOf(streamed, packs)).toContain('app -.->|"UDP · streams"| player')
    expect(mermaidOf(streamed, packs)).toContain('person -->|"uses"| app')
  })

  it('sets the words on more lines where the line has not the room for them on one, and says the whole of them where they are shortened', () => {
    // Two blocks with 80 between them, and words 131 wide.
    const narrow = model([node('a', 'service'), node('b', 'service')], [edge('a', 'b', { interaction: 'stream', protocol: 'websocket' })])
    narrow.layout.b!.x = 280
    const svg = svgOf(narrow, packs, { look: 'light', scale: 1 }, colours)

    // One text, with a line in each span, the first lifted by half of what the lines add, and the rest a line apart.
    expect(svg).toMatch(/<text class="link-words" [^>]*><tspan x="240" dy="-9">WebSocket<\/tspan><tspan x="240" dy="18">streams<\/tspan><\/text>/)
    expect(svg).not.toContain('<title>')

    // Words that do not all fit, because something stands over the blocks and under them, end with an ellipsis; and the whole of
    // them is in the picture, to be read while they are hovered.
    const long = model([node('a', 'service'), node('b', 'service'), node('over', 'service'), node('under', 'service')], [{ ...edge('a', 'b'), label: 'This is a long label someone wrote' }])
    Object.assign(long.layout, { b: { x: 280, y: 0, w: 200, h: 64 }, over: { x: 100, y: -200, w: 300, h: 183 }, under: { x: 100, y: 97, w: 300, h: 100 } })
    const cut = svgOf(long, packs, { look: 'light', scale: 1 }, colours)

    expect(cut).toContain('<title>This is a long label someone wrote</title>')
    expect(cut).toMatch(/…<\/tspan>/)
  })

  it('leaves the mask out when no connection has words', () => {
    const svg = svgOf(shop, packs, { look: 'light', scale: 1 }, colours)

    expect(svg).not.toContain('<mask')
    expect(svg).not.toContain(' mask="')
  })

  it('frames the blocks with a margin, and scales the whole picture', () => {
    const svg = svgOf(shop, packs, { look: 'light', scale: 1 }, colours)

    // The blocks run from 0 to 680 across and 0 to 64 down; 48 is added on every side.
    expect(svg).toContain('viewBox="-48 -48 776 160"')
    expect(svg).toContain('width="776" height="160"')
    expect(svgOf(shop, packs, { look: 'light', scale: 2 }, colours)).toContain('width="1552" height="320"')
  })

  it('paints the canvas colour behind everything, unless the picture is to be transparent', () => {
    expect(svgOf(shop, packs, { look: 'dark', scale: 1 }, colours)).toContain('<rect class="background" x="-48" y="-48" width="776" height="160" fill="#f5f6f8"/>')
    expect(svgOf(shop, packs, { look: 'transparent', scale: 1 }, colours)).not.toContain('class="background"')
  })

  it('paints the background under the key too, so that the key stands on the picture and not on whatever the picture is laid on', () => {
    const withKey = svgOf(shop, packs, { look: 'dark', scale: 1, legend: true }, colours)
    const tall = Number(/<svg [^>]*height="([\d.]+)"/.exec(withKey)?.[1])

    // The key made the picture taller than the drawing. The background is as tall as the picture, where it used to stop where the drawing ends.
    expect(tall).toBeGreaterThan(160)
    expect(withKey).toContain(`<rect class="background" x="-48" y="-48" width="776" height="${tall}" fill="#f5f6f8"/>`)
  })

  it('makes a picture narrower than the words of its key as wide as them, with the drawing kept in the middle, so that its edge cuts none of them', () => {
    const n = (value: number) => String(Math.round(value * 100) / 100)
    // The start of the picture's frame: how far left it begins and how wide it is. Its height is left out.
    const frame = (left: number, width: number) => `viewBox="${n(left)} -48 ${n(width)} `
    // The frame of a picture 296 wide, grown for a key that needs `need` units across: by whole units, an even number of them, half on each side.
    const grown = (need: number) => {
      const spare = Math.max(0, Math.ceil(need) - 200)
      const added = spare + (spare % 2)
      return frame(-48 - added / 2, 296 + added)
    }

    // Two blocks one under the other: the picture is 296 wide, and what a line means is a sentence wider than the 200 between its margins.
    const tower = model([node('svc', 'service'), node('db', 'database')], [edge('svc', 'db', {}, 'to-db')])
    tower.layout.svc = { x: 0, y: 0, w: 200, h: 64 }
    tower.layout.db = { x: 0, y: 140, w: 200, h: 64 }

    expect(svgOf(tower, packs, { look: 'light', scale: 1 }, colours)).toContain(frame(-48, 296))
    // The sentence after the sample of a line.
    expect(svgOf(tower, packs, { look: 'light', scale: 1, legend: true }, colours)).toContain(grown(44 + textWidth(LINE_MEANING.waits, 12)))

    // The name of a kind of block is in the key too. One that no pack defines is named from its id, which can be long.
    const strange = model([node('x', 'patientRecordStoreRunByAnotherHospital')])
    strange.layout.x = { x: 0, y: 0, w: 200, h: 64 }

    expect(svgOf(strange, packs, { look: 'light', scale: 1, legend: true }, colours)).toContain(grown(26 + textWidth('Patient Record Store Run By Another Hospital', 12)))


    // A drawing with the room already is framed as it was.
    expect(svgOf(shop, packs, { look: 'light', scale: 1, legend: true }, colours)).toContain(frame(-48, 776))
  })

  it('draws a group behind the blocks inside it', () => {
    const grouped = model([node('lake', 'group'), node('svc1', 'service')])
    grouped.nodes[1] = { ...grouped.nodes[1]!, parent: 'lake' }
    grouped.layout.lake = { x: -20, y: -20, w: 260, h: 104 }

    const svg = svgOf(grouped, packs, { look: 'light', scale: 1 }, colours)

    expect(svg).toContain('<rect class="group" x="-20" y="-20" width="260" height="104"')
    // The group comes first, so the block is drawn over it.
    expect(svg.indexOf('class="group"')).toBeLessThan(svg.indexOf('class="block"'))
  })

  it('says what kind of group it is after its name, in the room the name leaves for it, as the canvas does', () => {
    const zoned = model([{ ...node('raw', 'group'), name: 'Raw zone', props: { kind: 'zone' } }])
    zoned.layout.raw = { x: -20, y: -20, w: 260, h: 104 }

    const svg = svgOf(zoned, packs, { look: 'light', scale: 1 }, colours)

    // With no key under the picture, the word can only be the group's own, and it follows the name.
    expect(svg.indexOf('>Raw zone</text>')).toBeLessThan(svg.indexOf('>ZONE</text>'))
  })

  it('says REGION of a region, and draws its edge as a whole line, as on the canvas', () => {
    const region = model([{ ...node('eu', 'group'), name: 'EU', props: { kind: 'region' } }])
    region.layout.eu = { x: -20, y: -20, w: 260, h: 104 }

    const svg = svgOf(region, packs, { look: 'light', scale: 1 }, colours)

    expect(svg).toContain('>REGION</text>')
    expect(svg).not.toContain('stroke-dasharray')
  })

  it('breaks a name onto lines as the canvas does, as far as the block has room for, and escapes what would be read as markup', () => {
    const two = model([
      { ...node('a', 'service', { instances: 1, stateless: true }), name: 'A name that goes on and on and on and on and on' },
      { ...node('b', 'database'), name: 'Orders <primary>' },
    ])
    two.layout.a = { x: 0, y: 0, w: 140, h: 100 }
    two.layout.b = { x: 240, y: 0, w: 200, h: 52 }

    const svg = svgOf(two, packs, { look: 'light', scale: 1 }, colours)

    // The narrow block has room for three lines of its name and two of its summary, with a line between. That is taller
    // than it was made, so it is drawn as tall as its words need, as it would be shown on the canvas.
    expect(svg).toContain('<rect class="block" x="0" y="0" width="140" height="114"')
    expect(svg).toContain('<tspan x="54" y="24.5">A name</tspan><tspan x="54" y="41.5">that goes</tspan><tspan x="54" y="58.5">on and on…</tspan>')
    expect(svg).toContain('>1 instance</tspan><tspan x="54" y="90.5">stateless</tspan>')
    expect(svg).toContain('>Orders &lt;primary&gt;</tspan>')
  })

  it('keeps a quote in a font name from ending the attribute that holds it', () => {
    const quoted: ExportColours = { ...colours, font: 'system-ui, "Segoe UI", sans-serif' }

    const svg = svgOf(shop, packs, { look: 'light', scale: 1 }, quoted)

    expect(svg).toContain('font-family="system-ui, &quot;Segoe UI&quot;, sans-serif">')
    // Every attribute in the picture is closed properly, so nothing after it is read as markup.
    expect(svg.match(/"/g)).toHaveLength((svg.match(/="/g) ?? []).length * 2)
  })

  it('marks what opens another diagram, as the canvas does: a block on its bottom corner, a group on its top one', () => {
    const linked = model([{ ...node('a', 'service'), opens: 'the-detail' }, node('b', 'database'), { ...node('zone', 'group'), opens: 'the-detail' }])
    linked.nodes[1] = { ...linked.nodes[1]!, parent: 'zone' }
    linked.layout.zone = { x: 220, y: -20, w: 240, h: 104 }

    const svg = svgOf(linked, packs, { look: 'light', scale: 1 }, colours)

    // Only the two that open another diagram are marked.
    expect(count(svg, 'class="opens"')).toBe(2)
    // A disc of radius 10 with its centre just inside the corner: the block's is at the bottom right, half outside it.
    expect(svg).toContain('<g class="opens" transform="translate(199 79)"><circle r="10" fill="#edf1fe" stroke="#f5f6f8" stroke-width="2"/>')
    expect(svg).toContain('<g class="opens" transform="translate(459 -19)"><circle r="10" fill="#edf1fe" stroke="#f5f6f8" stroke-width="2"/>')
    // In the disc, the stacked squares the canvas draws.
    expect(count(svg, 'stroke="#4f6bed" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"')).toBe(2)
    // The mark of a group is drawn over the blocks inside it, so that one near the corner cannot hide it.
    expect(svg.indexOf('class="opens" transform="translate(459')).toBeGreaterThan(svg.lastIndexOf('<rect class="block"'))
  })

  it('draws no ring around the mark in a picture with nothing painted behind it', () => {
    const linked = model([{ ...node('a', 'service'), opens: 'the-detail' }])

    // A ring in the canvas colour would show as a solid disc around the mark.
    expect(svgOf(linked, packs, { look: 'transparent', scale: 1 }, colours)).toContain('<circle r="10" fill="#edf1fe" stroke="none" stroke-width="2"/>')
  })

  it('puts the key to the picture under it when it is asked for, with only what is in the diagram', () => {
    const plain = svgOf(shop, packs, { look: 'light', scale: 1 }, colours)
    const withKey = svgOf(shop, packs, { look: 'light', scale: 1, legend: true }, colours)
    const tall = (svg: string) => Number(/<svg [^>]*height="([\d.]+)"/.exec(svg)?.[1])

    expect(plain).not.toContain('class="legend"')
    // The kinds of block in it, each once, with how it is drawn; not one that is not in it.
    expect(withKey.match(/>Service</g)).toHaveLength(1)
    expect(withKey).toContain('>Database<')
    expect(withKey).toContain('>External system<')
    expect(withKey).not.toContain('>Cache<')
    // One line waits and one does not: both are in the key.
    expect(withKey).toContain(LINE_MEANING.waits)
    expect(withKey).toContain(LINE_MEANING.sends)
    // Nothing opens another diagram, and there are no groups, so neither is in the key.
    expect(withKey).not.toContain(OPENS_MEANING)
    expect(withKey).not.toContain('GROUPS')
    // The key is counted in the picture's height.
    expect(tall(withKey)).toBeGreaterThan(tall(plain) ?? 0)
  })

  it('leaves a note out of Mermaid, and any connection drawn to it in a file', () => {
    const text = mermaidOf(model([note('n', 'Who owns this?'), node('svc', 'service'), node('db', 'database')], [edge('svc', 'n', {}, 'to-note'), edge('svc', 'db', {}, 'to-db')]), packs)

    expect(text).not.toContain('Who owns this?')
    expect(text).not.toContain('to-note')
    expect(text).not.toMatch(/svc.* n\b/)
    expect(text).toContain('svc --> db')
  })

  it('draws a note in the picture, with every line of its words where the canvas puts them', () => {
    const picture = svgOf(model([note('n', 'Who owns this?\n\nAsk on Tuesday.')]), packs, { look: 'light', scale: 1 }, colours)

    expect(picture).toContain('class="note" x="0" y="0" width="200" height="75" rx="8" fill="#D4A72C" fill-opacity="0.16"')
    // The words start in the room left round them, and each line is one line further down. A blank line keeps its place.
    expect(picture).toContain(
      '<tspan x="12" y="20.5" dominant-baseline="central">Who owns this?</tspan><tspan x="12" y="37.5" dominant-baseline="central"></tspan><tspan x="12" y="54.5" dominant-baseline="central">Ask on Tuesday.</tspan>',
    )
    expect(illFormedTags(picture)).toEqual([])
  })

  it('is well formed through the whole picture, with a group of each kind, a mark, every kind of line and the key', () => {
    const groups = (['region', 'zone', 'project', 'network', 'team', 'generic'] as const).map((kind) => ({ ...node(kind, 'group'), props: { kind } }))
    const everything = model(
      [...groups, { ...node('a', 'service'), opens: 'the-detail' }, node('b', 'database'), node('c', 'mainframe')],
      [edge('a', 'b', {}, 'waits'), edge('a', 'c', { call: 'async' }, 'sends')],
    )

    const picture = svgOf(everything, packs, { look: 'light', scale: 1, legend: true }, colours)

    expect(illFormedTags(picture)).toEqual([])
    // What is between the tags is text, in which an angle bracket is written out: with what the
    // attributes quote and the tags themselves set aside, what remains of the picture holds neither.
    const between = picture
      .split(/"[^"]*"/)
      .join('""')
      .split(/<[^>]*>/)
      .join('')
    expect(between).not.toMatch(/[<>]/)
    // The check notices a tag that is not well formed, as this one is not.
    expect(illFormedTags('<path d="M1 2" stroke-linecap="round""/>')).toHaveLength(1)
  })

  it('sets the key out so that no entry is written over the one beside it', () => {
    const both = model([node('a', 'service'), node('b', 'database'), node('c', 'mainframe')], [edge('a', 'b', {}, 'waits'), edge('a', 'c', { call: 'async' }, 'sends')])
    // A picture with room for the two sentences side by side.
    const wide = { ...both, layout: { ...both.layout, c: { x: 1400, y: 0, w: 200, h: 64 } } }
    const picture = svgOf(wide, packs, { look: 'light', scale: 1, legend: true }, colours)

    // Where the meaning of each kind of line starts, and how wide its words are.
    const entries = [...picture.matchAll(/<text x="([\d.]+)" y="([\d.]+)" dominant-baseline="central" font-size="12"[^>]*>(Waits for an answer[^<]*|Does not wait[^<]*)<\/text>/g)].map(([, x, y, words]) => ({
      x: Number(x),
      y: Number(y),
      width: textWidth(words!, 12),
    }))
    expect(entries).toHaveLength(2)
    expect(entries[1]!.y).toBe(entries[0]!.y)
    expect(entries[1]!.x).toBeGreaterThanOrEqual(entries[0]!.x + entries[0]!.width)
  })

  it('puts the second kind of line under the first where the room has not two of the sentences', () => {
    const both = model([node('a', 'service'), node('b', 'database'), node('c', 'mainframe')], [edge('a', 'b', {}, 'waits'), edge('a', 'c', { call: 'async' }, 'sends')])
    const picture = svgOf(both, packs, { look: 'light', scale: 1, legend: true }, colours)

    const rows = [...picture.matchAll(/<text x="([\d.]+)" y="([\d.]+)" dominant-baseline="central" font-size="12"[^>]*>(Waits for an answer[^<]*|Does not wait[^<]*)<\/text>/g)].map(([, x, y]) => [Number(x), Number(y)])
    expect(rows).toHaveLength(2)
    expect(rows[1]![0]).toBe(rows[0]![0])
    expect((rows[1]![1] ?? 0) - (rows[0]![1] ?? 0)).toBeGreaterThan(12)
  })

  it('writes the title of each part of the key above its first row, not over it', () => {
    const both = model([node('a', 'service'), node('b', 'database'), node('c', 'mainframe')], [edge('a', 'b', {}, 'waits'), edge('a', 'c', { call: 'async' }, 'sends')])
    const picture = svgOf(both, packs, { look: 'light', scale: 1, legend: true }, colours)

    // Where a title's line ends, and where the first thing under it has its middle.
    const baseline = (title: string) => Number(picture.match(new RegExp(`class="legend-title" x="[\\d.]+" y="([\\d.]+)"[^>]*>${title}<`))?.[1])
    const centre = (words: string) => Number(picture.match(new RegExp(`y="([\\d.]+)" dominant-baseline="central" font-size="12"[^>]*>${words}<`))?.[1])

    // What comes first under a title sits in the middle of a row of its own, below the title's line.
    expect(centre('Service') - baseline('BLOCKS')).toBeGreaterThan(11)
    expect(centre(LINE_MEANING.waits) - baseline('LINES')).toBeGreaterThan(11)
  })

  it('draws no key for a diagram with nothing to draw', () => {
    expect(svgOf(model(), packs, { look: 'light', scale: 1, legend: true }, colours)).not.toContain('class="legend"')
  })

  it('is still a picture when there is nothing to draw', () => {
    const svg = svgOf(model(), packs, { look: 'light', scale: 1 }, colours)

    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox=')).toBe(true)
    expect(svg).toContain('width="640" height="400"')
    expect(svg.trim().endsWith('</svg>')).toBe(true)
  })
})

describe('the kinds of group in the picture', () => {
  it('say CLUSTER of a cluster, and draw its edge as a whole line, as on the canvas', () => {
    const cluster = model([{ ...node('prod', 'group'), name: 'Prod cluster', props: { kind: 'cluster' } }])
    cluster.layout.prod = { x: -20, y: -20, w: 260, h: 104 }

    const svg = svgOf(cluster, packs, { look: 'light', scale: 1 }, { ...colours, groups: { ...colours.groups, cluster: '#0d8096' } })

    expect(svg).toContain('>CLUSTER</text>')
    expect(svg).not.toContain('stroke-dasharray')
  })

  it('leaves block About metadata out of exported SVG and Mermaid pictures', () => {
    const withAbout = model([
      {
        ...node('svc1', 'service'),
        name: 'Payments API',
        about: {
          owner: 'SecretPaymentsTeam',
          repository: 'https://github.com/org/payments-secret',
          runbook: 'https://wiki.example.com/payments-runbook',
        },
      },
    ])
    const svg = svgOf(withAbout, packs, { look: 'light', scale: 1 }, colours)
    const mmd = mermaidOf(withAbout, packs)

    expect(svg).toContain('Payments API')
    expect(svg).not.toContain('SecretPaymentsTeam')
    expect(svg).not.toContain('payments-secret')
    expect(svg).not.toContain('payments-runbook')
    expect(mmd).not.toContain('SecretPaymentsTeam')
    expect(mmd).not.toContain('payments-runbook')
  })
})

it('exports a card override beside a cylinder of the same kind and restores the default after reopening', async () => {
  const custom = { type: 'ledger', label: 'Ledger', colour: '#0e9f8a', category: 'Data', extends: 'database' }
  const base = defineBlockType(model([node('one', 'ledger'), node('two', 'ledger')]), custom, 'cylinder').model
  const parse = async (drawing: typeof base) => {
    const parsed = await parseModel(JSON.parse(JSON.stringify(drawing)), packs)
    if (!parsed.ok) throw new Error(parsed.errors.join())
    return parsed.model
  }
  const exported = (drawing: typeof base) => svgOf(drawing, packs, { look: 'light', scale: 1 }, colours)
  const mixed = await parse(updateBlock(base, 'one', { outline: 'card' }))
  expect(mixed.nodes[0]?.outline).toBe('card')
  expect(exported(mixed).match(/<path class="block"/g)).toHaveLength(1)
  expect(exported(mixed).match(/<rect class="block"/g)).toHaveLength(1)
  expect(legendOf(mixed, packs).blocks.map(item => item.shape)).toEqual([undefined, 'cylinder'])
  const reset = await parse(updateBlock(mixed, 'one', { outline: null }))
  expect(reset.nodes[0]).not.toHaveProperty('outline')
  expect(exported(reset).match(/<path class="block"/g)).toHaveLength(2)
  expect(legendOf(reset, packs).blocks.map(item => item.shape)).toEqual(['cylinder'])
})

describe('the colour of a block type in the picture', () => {
  /** A picture of a drawing whose one block is of a type the drawing itself defines, opened as a file is, and drawn with the packs it runs on. */
  const pictureOf = async (entry: { type: string; label: string; colour: string; category: string; extends: string }) => {
    const base = defineBlockType(model([node('one', entry.type)]), entry, 'cylinder').model
    const parsed = await parseModel(JSON.parse(JSON.stringify(base)), packs)
    if (!parsed.ok) throw new Error(parsed.errors.join())
    return svgOf(parsed.model, packsOfModel(parsed.model), { look: 'light', scale: 1, legend: true }, colours)
  }

  it('draws a block of a type whose colour is not a colour in the fallback colour, so a file cannot write markup into the picture', async () => {
    const svg = await pictureOf({ type: 'ledger', label: 'Ledger', colour: 'red" onload="1', category: 'Data', extends: 'database' })

    expect(svg).not.toContain('onload')
    expect(svg).toContain('class="legend-title"')
    expect(svg).toContain(`fill="${colours.link}" fill-opacity="0.13"`)
  })

  it('draws a block of a type whose colour is six hex digits in that colour, as it is written', async () => {
    const svg = await pictureOf({ type: 'ledger', label: 'Ledger', colour: '#a1B2c3', category: 'Data', extends: 'database' })

    expect(svg).toContain('fill="#a1B2c3" fill-opacity="0.13"')
  })

  it('draws a block of a type whose colour is six hex digits and then an attribute in the fallback colour, so a colour is taken whole or not at all', async () => {
    const svg = await pictureOf({ type: 'ledger', label: 'Ledger', colour: '#a1b2c3" onload="1', category: 'Data', extends: 'database' })

    expect(svg).not.toContain('onload')
    expect(svg).toContain(`fill="${colours.link}" fill-opacity="0.13"`)
  })
})
