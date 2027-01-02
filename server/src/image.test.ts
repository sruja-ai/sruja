import { readdirSync, readFileSync } from 'node:fs'
import { dirname, matchesGlob, relative, resolve } from 'node:path'
import { expect, it } from 'vitest'

const ROOT = resolve(import.meta.dirname, '../..')
const read = (path: string) => readFileSync(resolve(ROOT, path), 'utf8')

/**
 * Returns the files outside `server/` that are loaded when the service starts, relative to the repository root. An
 * `import type` is left out, because Node removes it. `import { type A }` counts: Node still loads that file.
 */
function sharedFilesLoaded(entry = 'main.ts'): string[] {
  const seen = new Set<string>()
  const visit = (file: string) => {
    if (seen.has(file) || (entry === 'main.ts' && file === resolve(ROOT, 'server/src/slackDrawing.ts'))) return
    seen.add(file)
    const text = readFileSync(file, 'utf8')
    const imports = text.matchAll(/^(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?'(\.[^']+)'|\bimport\('(\.[^']+)'\)/gm)
    for (const [, from, lazy] of imports) visit(resolve(dirname(file), (from ?? lazy)!))
  }
  visit(resolve(ROOT, 'server/src', entry))
  return [...seen].map((file) => relative(ROOT, file)).filter((file) => !file.startsWith('server/')).sort()
}

// The image holds only the shared files it is told to copy, and the service cannot start without one it imports.
it('copies every shared file the service loads into the image, and deploys when one changes', () => {
  const loaded = sharedFilesLoaded()
  expect(loaded).toContain('src/io/shareProtocol.ts')
  const copied = [...read('server/Dockerfile').matchAll(/^COPY (src\/.+) \.\/shared\/io\/$/gm)].flatMap(([, files]) => files!.split(' '))
  expect(copied.sort()).toEqual(loaded)
  const watched = [...read('.github/workflows/deploy-share.yml').matchAll(/^ {6}- '([^']+)'$/gm)].map(([, file]) => file!)
  for (const workflow of ['ci', 'deploy-share']) {
    const job = read(`.github/workflows/${workflow}.yml`).split('working-directory: server')[1]
    expect(job?.split('emulators:exec')[0]).toContain('npm ci --prefix .. --omit=dev')
  }
  const drawing = sharedFilesLoaded('slackDrawing.ts')
  expect(drawing).toContain('src/io/exportSvgPicture.ts')
  expect(read('server/Dockerfile')).toContain('rolldown server/src/slackDrawing.ts')
  for (const file of [...loaded, ...drawing, 'src/styles/tokens.css', 'package-lock.json']) {
    const last = watched.findLast(pattern => matchesGlob(file, pattern.replace(/^!/, '')))
    expect(last && !last.startsWith('!'), file).toBe(true)
  }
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
