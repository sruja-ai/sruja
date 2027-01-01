import type { ModelNode } from '../../model/types.ts'
import { wrapText } from '../../model/text.ts'
import { escapeSvgText } from '../exportSvgBlocks.ts'

export const ink = '#192941',
  blue = '#4642cb',
  amber = '#c24118',
  green = '#00785f'
export const seq = (n: number, draw: (i: number) => string) => Array.from({ length: n }, (_, i) => draw(i)).join('')
export const g = (x: number, y: number, body: string) => `<g transform="translate(${x} ${y})">${body}</g>`
export const path = (d: string, fill: string, stroke = 'none', width = 2) =>
  `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${width}"/>`
export const xml = (s: string) =>
  escapeSvgText(
    Array.from(s)
      .filter(
        (ch) =>
          ch === '\n' ||
          ch === '\t' ||
          (ch >= ' ' && ch !== '\ufffe' && ch !== '\uffff' && !(ch.length === 1 && ch >= '\ud800' && ch <= '\udfff')),
      )
      .join(''),
  ).replaceAll('"', '&quot;')
export const text = (x: number, y: number, s: string, size: number, fill = ink, anchor = 'middle', weight = 700) =>
  `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="${size}" font-weight="${weight}" fill="${fill}">${xml(s)}</text>`
export const dot = (x: number, y: number, r: number, c: string) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`
export const rect = (x: number, y: number, w: number, h: number, r: number, fill: string, stroke = 'none') =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}"/>`
// Parallel projection. The two visible faces share a vertical edge at (0,0).
function block(w: number, h: number, top: string, left: string, right: string, stroke = ink) {
  const z = w / 2
  return (
    path(`M0 0l-${w} -${z}v-${h}l${w} ${z}Z`, left, stroke) +
    path(`M0 0l${w} -${z}v-${h}l-${w} ${z}Z`, right, stroke) +
    path(`M0 -${h}l-${w} -${z} ${w} -${z} ${w} ${z}Z`, top, stroke)
  )
}
function base() {
  return (
    `<ellipse cy="-26" rx="99" ry="39" fill="#36496a" opacity=".19" filter="url(#shadow)"/>` +
    block(92, 10, '#fff', '#e4ebfa', '#c6d3ef', '#9cafd1')
  )
}
export const face = (side: number, body: string) => `<g transform="skewY(${side * 26.565})">${body}</g>`
function store() {
  return (
    block(54, 61, '#fff6df', '#ffedce', '#f4c08c') +
    face(
      -1,
      rect(9, -51, 35, 39, 3, '#a1dcf1', ink) + path('M14 -20l21 -27M25 -19l15 -19', 'none', '#e1f8ff', 4) + rect(6, -14, 42, 5, 1, ink),
    ) +
    face(
      1,
      rect(-46, -47, 24, 47, 1, '#344465', ink) +
        rect(-42, -42, 16, 23, 1, '#aff1ff') +
        dot(-26, -12, 2, 'white') +
        rect(-16, -38, 10, 23, 1, '#7ec5eb', ink),
    ) +
    g(0, -61, block(57, 6, '#ffdec2', '#ff946a', '#df5a36')) +
    seq(6, (i) =>
      g(
        -54 + i * 9,
        -65 - 27 + i * 4.5,
        path('M0 0l9 4.5 -12 11.5 -9 -4.5Z', i % 2 ? '#fff6e3' : '#ff7348', ink, 1.2) +
          path('M-12 11.5l9 4.5v5q-4 6 -9 -4.5Z', i % 2 ? '#fae3bf' : '#e75534', ink, 1.2),
      ),
    ) +
    face(-1, rect(6, -86, 42, 17, 3, '#ff6944', ink) + text(27, -73, 'SHOP', 11, 'white'))
  )
}
function orders() {
  return (
    seq(3, (i) =>
      g(
        0,
        -i * 27,
        block(51, 22, i === 2 ? '#c7cdff' : '#878dd8', '#777bea', '#444498') +
          face(1, rect(-45, -16, 25, 8, 3, '#292958') + dot(-13, -12, 3, '#83ffda')) +
          face(
            -1,
            seq(5, (j) => rect(8 + j * 8, -16, 4, 10, 1, '#282959')),
          ),
      ),
    ) +
    `<g transform="matrix(1 .5 -1 .5 0 -102)">` +
    rect(-18, -23, 36, 46, 3, 'white', ink) +
    rect(-11, -15, 18, 5, 1, blue) +
    seq(3, (i) => rect(-11, -4 + i * 8, 23, 3, 1, '#7d88bb')) +
    '</g>'
  )
}
function payments() {
  const card = (color: string) =>
    rect(-52, -66, 104, 66, 8, color, ink) +
    rect(-41, -50, 20, 14, 3, '#ffdc7c', ink) +
    dot(27, -17, 9, '#fdf6c1') +
    dot(38, -17, 9, '#ffa251') +
    seq(3, (i) => rect(-41 + i * 16, -19, 11, 4, 2, '#fff'))
  return (
    face(-1, g(7, -8, card('#b8c2ff'))) +
    face(-1, g(-7, -1, card('#098b7b'))) +
    g(
      42,
      -19,
      seq(3, (i) =>
        g(
          0,
          -i * 7,
          `<ellipse cy="0" rx="22" ry="11" fill="#e3983c" stroke="${ink}" stroke-width="2"/><ellipse cy="-6" rx="22" ry="11" fill="#ffdf88" stroke="${ink}" stroke-width="2"/>`,
        ),
      ),
    ) +
    `<g transform="translate(42 -29) scale(1 .62)">${text(0, 1, '$', 21, '#99590b')}</g>`
  )
}
function database() {
  return seq(3, (i) =>
    g(
      0,
      -i * 25,
      `<ellipse rx="49" ry="20" fill="#4591b7" stroke="${ink}" stroke-width="2"/>` +
        path('M-49 0v-21h98V0a49 20 0 0 1-98 0', '#74c8eb', ink) +
        `<ellipse cy="-21" rx="49" ry="20" fill="#c6f4fc" stroke="${ink}" stroke-width="2"/>` +
        dot(28, 4, 3, ink),
    ),
  )
}
function laptop() {
  return (
    block(56, 6, '#e1e5ff', '#99aedb', '#7486af') +
    face(
      1,
      g(
        -54,
        -36,
        rect(0, -77, 96, 77, 6, '#425576', ink) +
          rect(6, -70, 84, 63, 3, '#bef2ff') +
          rect(13, -61, 35, 8, 2, 'white') +
          seq(3, (i) => rect(13, -45 + i * 11, 65 - i * 9, 4, 1, '#589bd5')),
      ),
    ) +
    path('M-31 -29l32 16 37 -19 -32 -16Z', '#7486af', ink)
  )
}
function person() {
  return (
    path('M-35 -7v-25q3-28 35-28t35 28V-7Q0 18 -35 -7', '#7064df', ink) +
    dot(0, -75, 28, ink) +
    dot(0, -75, 26, '#ffd6a8') +
    path('M-26 -73Q-31 -109 3 -102T26 -67Q17 -73 14 -89Q0 -71 -26 -73', ink)
  )
}
function queue() {
  return seq(3, (i) =>
    g(
      27 - i * 27,
      i * 14 - 29,
      face(1, rect(-42, -52, 84, 55, 6, i === 2 ? '#ffcd75' : '#ffae6a', ink) + path('M-40 -49L0 -17 40 -49', 'none', ink)),
    ),
  )
}
function cloud() {
  const d = 'M-42 0a20 20 0 0 1 -2 -40a26 26 0 0 1 38 -22a35 35 0 0 1 61 30a17 17 0 0 1 -5 32Z'
  return face(-1, path(d, '#6295d9', ink) + g(-10, -7, path(d, '#d6edff', ink) + path('M-18 -22h33m-9 -9 9 9 -9 9', 'none', blue, 4)))
}
function artOf(node: ModelNode) {
  const type = node.type.toLowerCase()
  if (/database|postgres|redis|cache|storage|filestore|bucket|dynamo|sql|ledger/.test(type)) return database()
  if (/queue|stream|kafka|event|topic|broker/.test(type)) return queue()
  if (/user|person|actor/.test(type)) return person()
  if (/client|app$|browser|desktop|device/.test(type)) return laptop()
  if (/^(checkout|storefront|shop)$/i.test(node.name)) return store()
  if (/^payments?$/i.test(node.name)) return g(0, -21, payments())
  if (/cloud|external|internet|cdn|gateway/.test(type)) return g(0, -7, cloud())
  return orders()
}

export function short(s: string, size: number, width: number) {
  return wrapText(s.slice(0, 512), size, width * 0.91, 1)[0] ?? ''
}
export function actor(node: ModelNode) {
  return base() + g(0, -25, artOf(node)) + text(0, 35, short(node.name, 23, 275), 23)
}
