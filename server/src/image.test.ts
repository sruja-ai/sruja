import { readFileSync, readdirSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { expect, it } from 'vitest'

const ROOT = resolve(import.meta.dirname, '../..')
const read = (path: string) => readFileSync(resolve(ROOT, path), 'utf8')

/**
 * Returns the files outside `server/` that are loaded when the service starts, relative to the repository root. An
 * `import type` is left out, because Node removes it. `import { type A }` counts: Node still loads that file.
 */
function sharedFilesLoaded(): string[] {
  const seen = new Set<string>()
  const visit = (file: string) => {
    if (seen.has(file)) return
    seen.add(file)
    const text = readFileSync(file, 'utf8')
    const imports = text.matchAll(/^(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?'(\.[^']+)'|\bimport\('(\.[^']+)'\)/gm)
    for (const [, from, lazy] of imports) visit(resolve(dirname(file), (from ?? lazy)!))
  }
  visit(resolve(ROOT, 'server/src/main.ts'))
  return [...seen].map((file) => relative(ROOT, file)).filter((file) => !file.startsWith('server/')).sort()
}

// The image holds only the shared files it is told to copy, and the service cannot start without one it imports.
it('copies every shared file the service loads into the image, and deploys when one changes', () => {
  const loaded = sharedFilesLoaded()
  expect(loaded).toContain('src/io/shareProtocol.ts')
  const copied = [...read('server/Dockerfile').matchAll(/^COPY (src\/.+) \.\/src\/io\/$/gm)].flatMap(([, files]) => files!.split(' '))
  expect(copied.sort()).toEqual(loaded)
  const watched = [...read('.github/workflows/deploy-share.yml').matchAll(/^ {6}- '(src\/.+)'$/gm)].map(([, file]) => file)
  expect(watched.sort()).toEqual(loaded)
})

// The moving `26-slim` tag would let upstream changes into the image unreviewed, so every stage pins one digest.
it('builds every image stage from the same pinned digest of node:26-slim', () => {
  const fromLines = read('server/Dockerfile').match(/^FROM.*$/gm) ?? []
  const digestOf = (line: string) => line.match(/^FROM node:26-slim@(sha256:[0-9a-f]{64})( AS build)?$/)?.[1]
  const digests = fromLines.map(digestOf)
  expect(digests).toHaveLength(2)
  expect(digests[0]).toBeTypeOf('string')
  expect(digests[1]).toBe(digests[0])
})

// A moved or hijacked major tag would run third-party code with the workflow's credentials (`id-token: write`,
// `pages: write`), so every `uses:` pins one full commit SHA and names the reviewed tag in a comment.
it('pins every workflow action to a full commit SHA with the tag as a comment', () => {
  const workflows = resolve(ROOT, '.github/workflows')
  const uses = readdirSync(workflows)
    .filter((file) => file.endsWith('.yml'))
    .flatMap((file) => readFileSync(resolve(workflows, file), 'utf8').split('\n'))
    .filter((line) => /^\s*-?\s*uses:\s*/.test(line))
  expect(uses.length).toBeGreaterThan(0)
  for (const line of uses) expect(line).toMatch(/@[0-9a-f]{40} # v\S+$/)
})
