import { cpus } from 'node:os'
import { chromium } from 'playwright'
import { build, preview } from 'vite'
import { benchmarkOptions, drawingOf, summary } from './benchmark-data.ts'

const { sizes, samples, extraConnections } = benchmarkOptions(process.argv.slice(2))
const entry = 'scripts/benchmark-canvas.html'
const outDir = 'dist-perf/benchmark'
await build({ logLevel: 'error', build: { outDir, rolldownOptions: { input: entry } } })
const server = await preview({ build: { outDir }, preview: { host: '127.0.0.1', port: 0, open: false } })
try {
  const browser = await chromium.launch()
  try {
    process.stdout.write(`Chromium ${browser.version()} headless, 1440×900, ${process.platform}/${process.arch}, ${cpus()[0]?.model}, ${samples} samples after one warm-up.\n`)
    process.stdout.write('| Blocks | Edges | Canvas rename median (ms) | Canvas rename p95 (ms) |\n| --- | --- | --- | --- |\n')
    for (const blocks of sizes) {
      const model = drawingOf(blocks, extraConnections)
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
      const failed = new Promise((_, reject) => page.once('pageerror', reject))
      const url = new URL(entry, server.resolvedUrls.local[0]).href
      const { median, p95 } = await Promise.race([failed, measureRenames(page, model, url)])
      await page.close()
      process.stdout.write(`| ${blocks} | ${model.edges.length} | ${median.toFixed(1)} | ${p95.toFixed(1)} |\n`)
    }
  } finally {
    await browser.close()
  }
} finally {
  await server.close()
}

async function measureRenames(page, model, url) {
  await page.goto(url)
  await page.evaluate(model => window.mountDrawing(model), model)
  await page.waitForFunction(({ nodes, edges }) =>
    document.querySelectorAll('.react-flow__node').length === nodes &&
    document.querySelectorAll('.react-flow__edge').length === edges,
  { nodes: model.nodes.length, edges: model.edges.length }, { timeout: 120_000 })
  const rename = () => page.evaluate(() => window.renameFirst())
  await rename()
  const times = []
  for (let index = 0; index < samples; index++) times.push(await rename())
  return summary(times)
}
