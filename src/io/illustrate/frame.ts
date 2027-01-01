import { blue, g, ink, path, rect, short, text, xml } from './art.ts'

export type Illustration = { svg: string; description: string; seconds: number }

// Static files contain no animation elements. A looping download also has a still
// composition for browsers that request reduced motion.
export function picture(
  title: string,
  description: string,
  height: number,
  seconds: number,
  base: string,
  moving: string,
  still: string,
): Illustration {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 ${height}" width="1200" height="${height * 1.2}" role="img" aria-label="${xml(description)}" font-family="system-ui,sans-serif" stroke-linejoin="round" stroke-linecap="round">
<defs>
<pattern id="grid" width="76" height="38" patternUnits="userSpaceOnUse">${path('M0 0L76 38M0 38L76 0', 'none', '#e1e7f3', 1)}</pattern>
<linearGradient id="fade" x2="0" y2="1"><stop stop-color="#f8faff"/><stop offset=".34" stop-color="#f8faff" stop-opacity="0"/><stop offset=".8" stop-color="#f8faff" stop-opacity="0"/><stop offset="1" stop-color="#f8faff"/></linearGradient>
<filter id="shadow" x="-50%" y="-100%" width="200%" height="300%"><feGaussianBlur stdDeviation="9"/></filter>
</defs>
<style>.still{display:none}@media(prefers-reduced-motion:reduce){.moving{display:none}.still{display:inline}}</style>
${rect(0, 0, 1000, height, 20, '#f8faff') + rect(0, 0, 1000, height - 142, 20, 'url(#grid)') + rect(0, 0, 1000, height - 142, 20, 'url(#fade)')}
${g(838, 22, '<g transform="scale(.52)">' + '<rect x="2" y="2" width="60" height="60" rx="15" fill="#4F46E5"/><g transform="translate(9 10.5) scale(0.72)"><rect x="6" y="6" width="20" height="20" rx="5" fill="#FFFFFF"/><rect x="38" y="38" width="20" height="20" rx="5" fill="#FFFFFF"/><path d="M26 16 H40 A8 8 0 0 1 40 32 H24 A8 8 0 0 0 24 48 H38" fill="none" stroke="#FFFFFF" stroke-width="6" stroke-linecap="round"/><circle cx="26" cy="6" r="6.5" fill="#F59E0B" stroke="#4F46E5" stroke-width="3"/></g>' + '</g>')}
${text(40, 53, short(title, 34, 800), 34, ink, 'start') + text(958, 50, 'sruja', 29, blue, 'end', 800)}
${base}
${seconds ? `<g class="moving">${moving}</g><g class="still">${still}</g>` : still}
</svg>\n`
  return { svg, description, seconds }
}

export function clock(duration: number) {
  const key = (v: number) => Number((v / duration).toFixed(7))
  function show(start: number, end: number, body: string) {
    const keys = [...new Set([0, start, end, duration])]
    return `<g opacity="${start === 0 ? 1 : 0}"><animate attributeName="opacity" dur="${duration}s" repeatCount="indefinite" calcMode="discrete" values="${keys.map((k) => (k >= start && k < end ? 1 : 0)).join(';')}" keyTimes="${keys.map(key).join(';')}"/>${body}</g>`
  }
  function motion(
    route: string,
    start: number,
    span: number,
    body: string,
    points: readonly (readonly [number, number])[] = [
      [0, 0],
      [1, 1],
    ],
  ) {
    const frames = [...(start > 0 ? [[0, points[0]![1]] as const] : []), ...points.map(([at, f]) => [start + at * span, f] as const)]
    if (start + span < duration - 0.000001) frames.push([duration, points.at(-1)![1]])
    return `<g><animateMotion path="${route}" keyPoints="${frames.map((p) => p[1]).join(';')}" keyTimes="${frames.map((p) => key(p[0])).join(';')}" dur="${duration}s" repeatCount="indefinite" calcMode="linear"/>${body}</g>`
  }
  return { show, motion }
}
