import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

// A lockfile regenerated from an existing node_modules can lose integrity fields
// without changing versions. npm ci then has no recorded digest to check.
for (const file of ['package-lock.json', 'server/package-lock.json']) {
  it(`pins the registry tarballs in ${file} by SHA-512`, () => {
    const { packages } = JSON.parse(readFileSync(new URL('../' + file, import.meta.url), 'utf8'))
    const unpinned = Object.entries(packages)
      .filter(([path, entry]) => path && !entry.link && !/^sha512-[A-Za-z0-9+/]{86}==$/.test(entry.integrity))
      .map(([path]) => path)
    expect(unpinned).toEqual([])
  })
}
