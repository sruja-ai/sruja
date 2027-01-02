import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const version = readFileSync(new URL('../.bun-version', import.meta.url), 'utf8').trim()
for (const dir of ['../', '../server/']) {
  const base = new URL(dir, import.meta.url)
  it(`pins the package manager and registry tarballs in ${dir}bun.lock`, () => {
    const manifest = JSON.parse(readFileSync(new URL('package.json', base), 'utf8'))
    expect(manifest.packageManager).toBe('bun@' + version)
    // Use Bun's JSONC parser even when V8 coverage runs Vitest on Node.
    const packages = JSON.parse(execFileSync('bun', ['-p',
      "JSON.stringify(Bun.JSONC.parse(await Bun.file('bun.lock').text()).packages)",
    ], { cwd: fileURLToPath(base), encoding: 'utf8' }))
    expect(Object.keys(packages).length).toBeGreaterThan(0)
    const unpinned = Object.entries(packages)
      .filter(([, entry]) => !/^sha512-[A-Za-z0-9+/]{86}==$/.test(entry.at(-1)))
      .map(([path]) => path)
    expect(unpinned).toEqual([])
  })
}
