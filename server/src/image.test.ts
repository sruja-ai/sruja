import { readdirSync, readFileSync } from 'node:fs'
import { dirname, matchesGlob, relative, resolve } from 'node:path'
import { expect, it } from 'vitest'

const ROOT = resolve(import.meta.dirname, '../..')
const read = (path: string) => readFileSync(resolve(ROOT, path), 'utf8')

/** Every entry the image runs: the service, and the two sides of drawing a card. The card's development tools are not entries: they are left out of the image. */
const ENTRIES = ['server/src/main.ts', 'server/src/card/drawer.ts', 'server/src/card/worker.ts']

/**
 * What `entry` loads when it runs: the files, relative to the repository root, and the npm packages
 * it names. An `import type` is left out, because Node removes it. `import { type A }` counts: Node
 * still loads that file. A package the service does not draw with is not loaded until a card is asked for.
 */
function loadedFrom(entry: string): { files: string[]; packages: string[] } {
  const files = new Set<string>()
  const packages = new Set<string>()
  const visit = (file: string) => {
    if (files.has(file)) return
    files.add(file)
    const text = readFileSync(file, 'utf8')
    const imports = text.matchAll(/^(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?'([^']+)'|\bimport\('([^']+)'\)/gm)
    for (const [, from, lazy] of imports) {
      const specifier = from ?? lazy!
      if (specifier.startsWith('.')) visit(resolve(dirname(file), specifier))
      else if (!specifier.startsWith('node:')) packages.add(specifier.startsWith('@') ? specifier.split('/').slice(0, 2).join('/') : specifier.split('/')[0]!)
    }
  }
  visit(resolve(ROOT, entry))
  return { files: [...files].map((file) => relative(ROOT, file)).sort(), packages: [...packages].sort() }
}

const shared = (entry: string) => loadedFrom(entry).files.filter((file) => !file.startsWith('server/'))

// The image holds only the shared files it is told to copy, and the service cannot start without one it imports.
it('copies every shared file the service or the card loads into the image, and deploys when one changes', () => {
  const loaded = [...new Set(ENTRIES.flatMap(shared))]
  expect(loaded).toContain('src/io/shareProtocol.ts')
  expect(loaded).toContain('src/io/publicDiagramRead.ts')
  expect(loaded).toContain('src/packs/aws/manifest.ts')
  expect(loaded).toContain('src/model/layers.ts')
  expect(loaded).toContain('src/canvas/bandLabels.ts')
  const copied = [...read('server/Dockerfile').matchAll(/^COPY (src\/\S+(?: src\/\S+)*) \.\/src\/(?:io|model|packs|rules|canvas)\/?$/gm)].flatMap(([, files]) => files!.split(' '))
  const watched = [...read('.github/workflows/deploy-share.yml').matchAll(/^ {6}- '(src\/.+)'$/gm)].map(([, path]) => path!)
  // A directory is copied whole, so relative imports inside it resolve in the image; a file is named.
  const covers = (source: string, file: string) => (source.endsWith('.ts') ? file === source : file.startsWith(`${source}/`))
  for (const file of loaded) expect(copied.some((source) => covers(source, file)), file).toBe(true)
  for (const file of loaded) expect(watched.some((path) => matchesGlob(file, path)), file).toBe(true)
  // Nothing is copied or watched that nothing loads.
  for (const source of copied) expect(loaded.some((file) => covers(source, file)), source).toBe(true)
  for (const path of watched) expect(loaded.some((file) => matchesGlob(file, path)), path).toBe(true)
})

it('copies the font beside the service, and keeps tests and development tools out of the image', () => {
  expect(read('server/Dockerfile')).toMatch(/^COPY server\/fonts \.\/server\/fonts$/m)
  const ignored = read('server/Dockerfile.dockerignore')
  for (const line of ['src/**/*.test.ts', 'server/src/card/measure.ts', 'server/src/card/fixtures.ts']) expect(ignored, line).toContain(line)
})

// The rasteriser is loaded only where a card is drawn, in the worker, and nowhere the service starts from.
it('loads the rasteriser only in the worker, never where the service starts', () => {
  const service = loadedFrom('server/src/main.ts')
  expect(service.packages).not.toContain('@resvg/resvg-js')
  expect(service.files.some((file) => file.startsWith('server/src/card/'))).toBe(false)
  const drawer = loadedFrom('server/src/card/drawer.ts')
  expect(drawer.packages).not.toContain('@resvg/resvg-js')
  // The drawer runs the worker as a child; it never imports it.
  expect(drawer.files.some((file) => file.endsWith('card/worker.ts'))).toBe(false)
  expect(drawer.files.some((file) => file.endsWith('resvg'))).toBe(false)
  expect(loadedFrom('server/src/card/worker.ts').packages).toEqual(['@resvg/resvg-js'])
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

it('pins every remote workflow action to a full commit with a release comment', () => {
  const workflows = '.github/workflows'
  const files = readdirSync(resolve(ROOT, workflows)).filter(file => /\.ya?ml$/.test(file))
  expect(files.length).toBeGreaterThan(0)
  for (const file of files) {
    for (const line of read(`${workflows}/${file}`).split('\n')) {
      const ref = line.match(/^\s*(?:-\s*)?uses\s*:\s*(.*)$/)?.[1]
      if (ref === undefined || ref.startsWith('./')) continue
      expect(ref, `${file}: ${line}`).toMatch(/^\S+@[a-f0-9]{40}\s+# v\d+(?:\.\d+)*$/)
    }
  }
})

it('includes bundled skills after excluding documentation from share deploys', () => {
  const workflow = read('.github/workflows/deploy-share.yml')
  const paths = [...workflow.matchAll(/^ {6}- '(!?server\/.+)'$/gm)].map(([, path]) => path!)
  function triggers(file: string) {
    let included = false
    for (const path of paths) {
      if (matchesGlob(file, path.replace(/^!/, ''))) included = !path.startsWith('!')
    }
    return included
  }
  expect(triggers('server/src/skills/sruja-drawing/SKILL.md')).toBe(true)
  expect(triggers('server/README.md')).toBe(false)
  expect(triggers('server/src/assistant.test.ts')).toBe(false)
})
