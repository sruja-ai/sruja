import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { illFormedTags } from '../testing/svgTags.ts'
import type { ExportColours } from './exports.ts'
import type { SvgLayers, SvgPart } from './exportSvgPicture.ts'
import { attribute, svgLayers, svgOf, svgPicture } from './exportSvgPicture.ts'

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

// Three blocks in a row, each 200 by 64, at x = 0, 240 and 480 — the shop of `exports.test.ts`.
const shop = model(
  [node('svc1', 'service'), node('db1', 'database'), node('ext1', 'externalSystem')],
  [edge('svc1', 'db1', { call: 'async' }, 'to-db'), edge('db1', 'ext1', {}, 'to-ext')],
)

const count = (svg: string, part: string) => svg.split(part).length - 1

/** The decoration the hook returns: a comment that names the part, so the file shows where its group was. */
const decorate = (part: SvgPart) => `<!--${part.kind}:${part.id}-->`

/** The layers put together the way `svgPicture` does, for the pictures only `svgLayers` can draw (with a hook or a prefix). */
const assembled = (layers: SvgLayers) => [layers.open, layers.defs, layers.background, layers.body, layers.legend, '</svg>'].filter(Boolean).join('\n') + '\n'

describe('svgOf', () => {
  it('wraps nothing when no hooks are given, and the picture is well formed', () => {
    const svg = svgOf(shop, packs, { look: 'light', scale: 1 }, colours)

    expect(svg).not.toContain('data-block')
    expect(svg).not.toContain('data-link')
    expect(illFormedTags(svg)).toEqual([])
  })

  it('wraps each block and connection in a group carrying its id, with the decoration inside', () => {
    const svg = assembled(svgLayers(shop, packs, { look: 'light', scale: 1 }, colours, undefined, { decorate }))

    expect(count(svg, '<g data-block="')).toBe(3)
    expect(count(svg, '<g data-link="')).toBe(2)
    expect(count(svg, '<!--block:svc1-->')).toBe(1)
    // Each decorated group carries the name the file made up for it, beside the id of the diagram.
    expect(svg).toContain('<g data-block="svc1" id="b0">')
    // The decoration is written inside the block's own group, just before the group closes.
    expect(svg.indexOf('<!--block:svc1-->')).toBeGreaterThan(svg.indexOf('<g data-block="svc1">'))
    expect(svg).toContain('<!--block:svc1--></g>')
    expect(illFormedTags(svg)).toEqual([])
  })

  it('escapes a quote for inside an attribute', () => {
    expect(attribute('Fix "checkout"')).toBe('Fix &quot;checkout&quot;')
    expect(attribute('A&B<C')).toBe('A&amp;B&lt;C')
  })

  it('carries an id on each drawn connection line only when a hook decorates, and hands the id to the hook', () => {
    const seen: SvgPart[] = []
    const decorated = assembled(
      svgLayers(shop, packs, { look: 'light', scale: 1 }, colours, undefined, {
        decorate: (part) => {
          seen.push(part)
          return ''
        },
      }),
    )

    expect(seen).toContainEqual({ kind: 'link', id: 'to-db', pathId: 'e0', name: 'l0' })
    expect(decorated).toContain('<path class="link" id="e0"')
    expect(decorated).toContain('<path class="link" id="e1"')
    expect(decorated).toContain('<g data-link="to-db" id="l0">')
    // Without a hook the line is written as it always was, with no id of its own.
    expect(svgOf(shop, packs, { look: 'light', scale: 1 }, colours)).not.toContain('id="e')
  })

  it('wraps the words of a connection in a group carrying its id, with the decoration inside, when asked', () => {
    const labelled = model([node('a', 'service'), node('b', 'database')], [{ ...edge('a', 'b'), label: 'orders' }])
    const wrapped = assembled(svgLayers(labelled, packs, { look: 'light', scale: 1 }, colours, undefined, { decorateWords: () => '<!--words-->' }))

    expect(wrapped).toContain('<g data-link-words="a-&gt;b" id="w0">')
    expect(wrapped).toContain('<!--words--></g>')
    expect(illFormedTags(wrapped)).toEqual([])
    // Not asked, nothing extra is written.
    expect(assembled(svgLayers(labelled, packs, { look: 'light', scale: 1 }, colours))).not.toContain('data-link-words')
  })

  it('carries the prefix on every id and every reference to one, so two pictures share no id', () => {
    const svg = assembled(svgLayers(shop, packs, { look: 'light', scale: 1, idPrefix: 's1-' }, colours))

    expect(svg.match(/id="[^"]*"/g)).toEqual(['id="s1-arrow"'])
    expect(svg).toContain('url(#s1-arrow)')
    expect(svg).not.toContain('url(#arrow)')
    // The mask under the words on connections is an id too, and the group refers to it.
    const labelled = model([node('a', 'service'), node('b', 'database')], [{ ...edge('a', 'b'), label: 'orders' }])
    const withWords = assembled(svgLayers(labelled, packs, { look: 'light', scale: 1, idPrefix: 's1-' }, colours))
    expect(withWords).toContain('id="s1-link-words"')
    expect(withWords).toContain('mask="url(#s1-link-words)"')
    // The ids of two pictures with different prefixes, taken together, are all different.
    const idsOf = (picture: string) => [...picture.matchAll(/id="([^"]*)"/g)].map((match) => match[1])
    const both = [
      ...idsOf(assembled(svgLayers(shop, packs, { look: 'light', scale: 1, idPrefix: 'a-' }, colours))),
      ...idsOf(assembled(svgLayers(shop, packs, { look: 'light', scale: 1, idPrefix: 'b-' }, colours))),
    ]
    expect(new Set(both).size).toBe(both.length)
    expect(illFormedTags(svg)).toEqual([])
  })

  it('hands the picture back in layers, and svgPicture puts them together into the same bytes', () => {
    const layers = svgLayers(shop, packs, { look: 'light', scale: 1, legend: true }, colours)

    expect(layers.open.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true)
    expect(layers.defs).toContain('<marker id="arrow"')
    expect(layers.background).toContain('<rect class="background"')
    expect(layers.body).toContain('<rect class="block"')
    expect(layers.legend).toContain('class="legend"')
    // The key is counted in what the viewBox covers, over and above the drawing itself.
    expect(layers.total).toBeGreaterThan(layers.height)
    expect(assembled(layers)).toBe(svgPicture(shop, packs, { look: 'light', scale: 1, legend: true }, colours).svg)
    // A transparent picture has nothing painted behind it, and a picture asked without the key has none.
    expect(svgLayers(shop, packs, { look: 'transparent', scale: 1 }, colours).background).toBeNull()
    expect(svgLayers(shop, packs, { look: 'light', scale: 1 }, colours).legend).toBeNull()
  })

  it('tells a group from a block, in the group it is wrapped in and in what the hook is told', () => {
    const grouped = model([node('lake', 'group'), node('svc1', 'service')], [])
    const svg = assembled(svgLayers(grouped, packs, { look: 'light', scale: 1 }, colours, undefined, { decorate }))

    expect(count(svg, '<g data-group="')).toBe(1)
    expect(count(svg, '<g data-block="')).toBe(1)
    expect(count(svg, '<!--group:lake-->')).toBe(1)
    expect(count(svg, '<!--block:svc1-->')).toBe(1)
    expect(svg).not.toContain('<!--block:lake-->')
    expect(illFormedTags(svg)).toEqual([])
  })

  it('turns away an id prefix that would not survive a file or a reference to one', () => {
    for (const bad of ['R&D-', 'North West-', '1st-', '<x>-']) {
      expect(() => svgLayers(shop, packs, { look: 'light', scale: 1, idPrefix: bad }, colours)).toThrowError(/id prefix/)
    }
    // The plain prefixes of the tests above, and an empty one, stay welcome.
    for (const good of ['s1-', 'a', '_', '']) {
      expect(() => svgLayers(shop, packs, { look: 'light', scale: 1, idPrefix: good }, colours)).not.toThrowError()
    }
  })
})
