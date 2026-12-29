import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { expect, it } from 'vitest'

const script = fileURLToPath(new URL('./bundle-budget.mjs', import.meta.url))

// A repeatable stream that gzip stores without compression at these sizes.
let seed = 42
const bytes = Buffer.from(Array.from({ length: 8000 }, () => {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
  return seed >>> 24
}))

function build(dir, sizes = {}) {
  mkdirSync(join(dir, 'assets'), { recursive: true })
  writeFileSync(join(dir, 'index.html'), 'index-test.js shared-test.js')
  for (const name of ['index', 'shared', 'elk.bundled']) {
    writeFileSync(join(dir, 'assets', name + '-test.js'), bytes.subarray(0, sizes[name] ?? 4000))
  }
}

it('limits growth per startup chunk and ignores growth in lazy code', () => {
  const root = mkdtempSync(join(tmpdir(), 'bundle-budget-'))
  const base = join(root, 'base')
  const check = (baseline) => spawnSync(process.execPath, [script, root], {
    encoding: 'utf8', env: { ...process.env, BUDGET_BASELINE: baseline },
  })
  try {
    build(base)
    // The limit a startup chunk may grow per pull request, read from the budget so the test follows it.
    const growth = JSON.parse(readFileSync(new URL('./bundle-budget.json', import.meta.url), 'utf8')).maxGzipGrowthBytes
    const atLimit = 4000 + growth
    expect(gzipSync(bytes.subarray(0, atLimit)).length - gzipSync(bytes.subarray(0, 4000)).length).toBe(growth)
    build(root, { index: atLimit, shared: atLimit, 'elk.bundled': 6000 })
    expect(check(base).status).toBe(0)
    for (const name of ['index', 'shared']) {
      build(root, { [name]: atLimit + 1 })
      expect(check('').status).toBe(0)
      const result = check(base)
      expect(result.status).toBe(1)
      expect(result.stdout).toMatch(/gzip growth.*1 B OVER/)
    }
    expect(check(join(root, 'missing')).status).toBe(1)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
