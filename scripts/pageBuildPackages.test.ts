import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { expect, it } from 'vitest'

const IMPORT = /(?:from|import)\s*\(?\s*'([^']+)'/g

/** Returns every package that `file` or a file it imports asks for, types included. */
function packagesReachedFrom(file: string, seen = new Set<string>()): string[] {
  if (seen.has(file)) return []
  seen.add(file)
  return [...readFileSync(file, 'utf8').matchAll(IMPORT)].flatMap(([, name = '']) => {
    if (!name.startsWith('.')) return [name]
    const imported = resolve(dirname(file), name)
    expect(existsSync(imported), `${file} imports ${name}`).toBe(true)
    return packagesReachedFrom(imported, seen)
  })
}

// The page is built in places that install only its own packages, and its type check covers this file.
it('reaches no package of the share service', () => {
  const server = JSON.parse(readFileSync('server/package.json', 'utf8')) as Record<string, Record<string, string>>
  const page = JSON.parse(readFileSync('package.json', 'utf8')) as Record<string, Record<string, string>>
  const own = Object.keys({ ...page.dependencies, ...page.devDependencies })
  const serverOnly = Object.keys({ ...server.dependencies, ...server.devDependencies }).filter((name) => !own.includes(name))
  expect(serverOnly).toContain('@google-cloud/firestore')
  const reached = packagesReachedFrom(resolve('src/testing/teamService.ts'))
  expect(reached.filter((name) => serverOnly.some((only) => name === only || name.startsWith(`${only}/`)))).toEqual([])
})
