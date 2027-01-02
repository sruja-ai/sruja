import { readdirSync, readFileSync } from 'node:fs'
import { dirname, matchesGlob, relative, resolve } from 'node:path'
import { expect, it } from 'vitest'

const ROOT = resolve(import.meta.dirname, '../..')
const read = (path: string) => readFileSync(resolve(ROOT, path), 'utf8')

/** Every entry the image runs: the service, and the two sides of drawing a card. The card's development tools are not entries: they are left out of the image. */
const ENTRIES = ['server/src/main.ts', 'server/src/card/drawer.ts', 'server/src/card/worker.ts']
/** Bundled into the image at build time, so the shared files it loads are inlined there instead of being copied. */
const BUNDLE = 'server/src/slackDrawing.ts'

/**
 * Collect the files and packages loaded by each entry. A top-level `import type` is erased.
 * Count inline type imports conservatively so the image includes every runtime dependency.
 * `staticOnly` follows no `import()`, leaving what is loaded when the entry starts.
 * Nothing below `stopAt` is entered.
 */
function loadedFrom(entry: string, { staticOnly = false, stopAt }: { staticOnly?: boolean; stopAt?: string } = {}): { files: string[]; packages: string[] } {
  const files = new Set<string>()
  const packages = new Set<string>()
  const visit = (file: string) => {
    if (files.has(file) || file === stopAt) return
    files.add(file)
    const text = readFileSync(file, 'utf8')
    const imports = text.matchAll(/^(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?(['"])([^'"]+)\1|\bimport\((['"])([^'"]+)\3\)/gm)
    for (const [, , from, , lazy] of imports) {
      if (staticOnly && lazy !== undefined) continue
      const specifier = from ?? lazy!
      if (specifier.startsWith('.')) visit(resolve(dirname(file), specifier))
      else if (!specifier.startsWith('node:')) packages.add(specifier.startsWith('@') ? specifier.split('/').slice(0, 2).join('/') : specifier.split('/')[0]!)
    }
  }
  visit(resolve(ROOT, entry))
  return { files: [...files].map((file) => relative(ROOT, file)).sort(), packages: [...packages].sort() }
}

const at = (path: string) => resolve(ROOT, path)
/** The shared files an entry loads, with the bundle's own inputs left to the bundler. */
const shared = (entry: string) => loadedFrom(entry, { stopAt: at(BUNDLE) }).files.filter((file) => !file.startsWith('server/'))
/** The files the Dockerfile inlines into the bundle: a deploy watches them, and the image never copies them on their own. */
const bundled = () => loadedFrom(BUNDLE).files.filter((file) => file !== BUNDLE)
/** The files the bundle's inputs name beside themselves at runtime instead of importing: each has to ship as a file. */
const readAtRuntime = () => {
  const files = new Set<string>()
  for (const file of loadedFrom(BUNDLE).files) {
    // In the image every one of these files is the bundle, so a path named beside a module resolves beside the bundle.
    for (const [, , path] of read(file).matchAll(/new URL\(\s*(['"])([^'"]+)\1\s*,\s*import\.meta\.url\s*\)/g)) {
      if (path !== undefined) files.add(relative(ROOT, resolve(dirname(at(BUNDLE)), path)))
    }
  }
  return [...files].sort()
}
const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// A directory is copied whole, so relative imports inside it resolve in the image; a file is named.
const covers = (source: string, file: string) => (/\.[^/]+$/.test(source) ? file === source : file.startsWith(`${source}/`))

// The image holds only the shared files it is told to copy, and the service cannot start without one it imports.
it('copies every shared file the service or the card loads into the image, and deploys when one changes', () => {
  const loaded = [...new Set(ENTRIES.flatMap(shared))]
  expect(loaded).toContain('src/io/shareProtocol.ts')
  expect(loaded).toContain('src/io/publicDiagramRead.ts')
  expect(loaded).toContain('src/packs/aws/manifest.ts')
  expect(loaded).toContain('src/model/layers.ts')
  expect(loaded).toContain('src/canvas/bandLabels.ts')
  const copied = [...read('server/Dockerfile').matchAll(/^COPY (src\/\S+(?: src\/\S+)*) \.\/src\/(?:io|model|packs|rules|canvas)\/?$/gm)].flatMap(([, files]) => files!.split(' '))
  for (const file of loaded) expect(copied.some((source) => covers(source, file)), file).toBe(true)
  // Nothing is copied that nothing loads.
  for (const source of copied) expect(loaded.some((file) => covers(source, file)), source).toBe(true)

  // The private Slack preview is drawn by the editor's exporter, bundled at build time. Only the bundle and the
  // files it reads ship, and a change to anything the bundler takes is a change to the service.
  const drawing = bundled()
  expect(drawing).toContain('src/io/exportSvgPicture.ts')
  // Everything the bundler is given sits under the one folder and the one file its stage copies, and is a script or
  // JSON. Anything else would be written out as an asset that nothing copies into the image.
  for (const file of drawing) {
    expect(file.startsWith('src/') || file === 'cli/src/packs.ts', file).toBe(true)
    expect(/\.(?:[cm]?[jt]sx?|json)$/.test(file), file).toBe(true)
  }
  const runtime = readAtRuntime()
  expect(runtime).toContain('src/styles/tokens.css')
  const dockerfile = read('server/Dockerfile')
  // The bundle stands in for the service's own source file, so it and the files it reads land after that source.
  const row = (pattern: RegExp) => {
    const found = dockerfile.search(pattern)
    expect(found, String(pattern)).toBeGreaterThan(-1)
    return dockerfile.slice(0, found).split('\n').length
  }
  const shipped = (file: string) => row(new RegExp('^COPY --from=bundle (?:--\\S+ )?\\S+ /app/' + literal(file) + '$', 'm'))
  expect(dockerfile).toContain(`rolldown ${BUNDLE}`)
  const own = row(/^COPY --from=build (?:--\S+ )?\S+ \/app\/server \/app\/server$/m)
  expect(own).toBeLessThan(shipped('server/src/slackDrawing.ts'))
  // The bundle that lands is the one the bundler was told to write.
  const written = dockerfile.match(/rolldown \S+ [^\n]*--file (\S+)/)?.[1]
  expect(dockerfile.match(/^COPY --from=bundle (?:--\S+ )?(\S+) \/app\/server\/src\/slackDrawing\.ts$/m)?.[1]).toBe(written)
  for (const file of runtime) {
    expect(file.startsWith('src/'), file).toBe(true)
    // A file the build stage already ships need not come again. Anything else arrives with the bundle, after the
    // service's own files.
    if (!copied.some((source) => covers(source, file))) expect(own, file).toBeLessThan(shipped(file))
  }
  // The image installs only production dependencies, and the preview loads both of its packages at runtime.
  const pkg = JSON.parse(read('server/package.json')) as { dependencies: Record<string, string>; devDependencies: Record<string, string> }
  for (const name of ['@resvg/resvg-js', 'dejavu-fonts-ttf']) {
    expect(name in pkg.dependencies, name).toBe(true)
    expect(name in pkg.devDependencies, name).toBe(false)
  }

  // A later pattern wins over an earlier one.
  const watched = [...read('.github/workflows/deploy-share.yml').matchAll(/^ {6}- '([^']+)'$/gm)].map(([, path]) => path!)
  const deployed = (file: string) => {
    const last = watched.findLast(path => matchesGlob(file, path.replace(/^!/, '')))
    return last !== undefined && !last.startsWith('!')
  }
  for (const file of [...loaded, ...drawing, ...runtime, 'cli/src/packs.ts', 'bun.lock']) expect(deployed(file), file).toBe(true)
  // Nothing under `src/` is watched that nothing loads, and the editor's tests alone deploy nothing.
  for (const path of watched.filter(path => path.startsWith('src/') && !path.startsWith('!'))) {
    expect([...loaded, ...drawing, ...runtime].some(file => matchesGlob(file, path)), path).toBe(true)
  }
  expect(deployed('src/model/schema.test.ts')).toBe(false)
  expect(deployed('server/src/slackPreview.test.ts')).toBe(false)
  // The service's tests load the exporter's libraries, so the editor's are installed before they run, from a
  // lockfile, without development dependencies.
  for (const workflow of ['ci', 'deploy-share']) {
    const job = read(`.github/workflows/${workflow}.yml`).split('working-directory: server')[1]
    const step = job?.split('emulators:exec')[0] ?? ''
    const args = step.match(/^ *bun install ([^\n]*)$/m)?.[1]?.split(/\s+/) ?? []
    for (const flag of ['--frozen-lockfile', '--production']) expect(args, `${workflow}: ${flag}`).toContain(flag)
    expect(args[args.indexOf('--cwd') + 1], `${workflow}: --cwd`).toBe('..')
  }
  // A browser walk loads the share service's code, including the preview's font, so the service's own
  // dependencies are installed before it.
  const walk = read('.github/workflows/ci.yml').split('browser-walks:')[1]?.split('smoke:chromium')[0] ?? ''
  const installs = [...walk.matchAll(/^ *(?:- run: )?bun install ([^\n]*)$/gm)].map(([, args]) => args!.split(/\s+/))
  expect(installs.some(args => args.includes('--frozen-lockfile') && args[args.indexOf('--cwd') + 1] === 'server')).toBe(true)
})

it('copies the font beside the service, and keeps tests and development tools out of the image', () => {
  expect(read('server/Dockerfile')).toMatch(/^COPY server\/fonts \.\/server\/fonts$/m)
  const ignored = read('server/Dockerfile.dockerignore')
  for (const line of ['src/**/*.test.ts', 'server/src/card/measure.ts', 'server/src/card/fixtures.ts']) expect(ignored, line).toContain(line)
})

// The rasteriser is loaded only in the worker, where a card or an opt-in Slack preview is drawn, and nowhere the
// service reaches, lazily or not.
it('loads the rasteriser only in the worker, nowhere the service reaches', () => {
  const service = loadedFrom('server/src/main.ts', { staticOnly: true })
  expect(service.packages).not.toContain('@resvg/resvg-js')
  // No server source file outside card/ may statically import the drawer, the stock loader or the worker: SHOWCASE
  // publishing and the Slack preview reach the instance's one drawer through card/lazy.ts, which loads it on first use.
  const scanServer = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = resolve(dir, entry.name)
      if (entry.isDirectory()) return full.endsWith('/server/src/card') ? [] : scanServer(full)
      return entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') ? [full] : []
    })
  for (const file of scanServer(resolve(ROOT, 'server/src'))) {
    const source = readFileSync(file, 'utf8')
    const rel = relative(ROOT, file)
    expect(source, rel).not.toMatch(/^import\s+(?!type\b).*card\/(drawer|stock|worker)\.ts/m)
    // The rasteriser is the worker's alone.
    expect(source, rel).not.toMatch(/^import\s+(?!type\b).*@resvg\/resvg-js/m)
  }
  expect(service.files.some((file) => file.endsWith('card/worker.ts'))).toBe(false)
  expect(service.files.some((file) => file.endsWith('card/drawer.ts'))).toBe(false)
  expect(service.files.some((file) => file.endsWith('card/stock.ts'))).toBe(false)
  expect(service.files).not.toContain('server/src/slackPreview.ts')
  // Lazily or not, nothing the service reaches carries the rasteriser or the worker.
  const whole = loadedFrom('server/src/main.ts')
  expect(whole.packages).not.toContain('@resvg/resvg-js')
  expect(whole.files.some((file) => file.endsWith('card/worker.ts'))).toBe(false)
  expect(loadedFrom('server/src/slackPreview.ts', { stopAt: at(BUNDLE) }).packages).not.toContain('@resvg/resvg-js')
  const drawer = loadedFrom('server/src/card/drawer.ts')
  expect(drawer.packages).not.toContain('@resvg/resvg-js')
  // The drawer runs the worker as a child; it never imports it.
  expect(drawer.files.some((file) => file.endsWith('card/worker.ts'))).toBe(false)
  expect(drawer.files.some((file) => file.endsWith('resvg'))).toBe(false)
  // The worker draws a preview through the exporter at the path the image fills with the bundle.
  expect(loadedFrom('server/src/card/worker.ts').files).toContain(BUNDLE)
  expect(loadedFrom('server/src/card/worker.ts', { stopAt: at(BUNDLE) }).packages).toEqual(['@resvg/resvg-js'])
})

// The image smoke test is the only check of the built image, so it must render a Slack preview there, not only a card.
it('renders a Slack preview in the image smoke test, beside the card', () => {
  const smoke = read('scripts/smoke-share-image.sh')
  // Each probe has to draw, not merely import: a card through the drawer, and a preview through the same drawer.
  expect(smoke).toMatch(/cardDrawer\(\)\.preview\(/)
  expect(smoke).toMatch(/cardDrawer\(\)\.draw\(/)
})

// A moving image tag would let upstream changes into the image unreviewed, so every stage pins one digest or
// builds on a stage that does.
it('pins the isolated Node renderer and both Bun stages and runs as the unprivileged Bun user', () => {
  const fromLines = read('server/Dockerfile').match(/^FROM.*$/gm) ?? []
  const version = read('.bun-version').trim()
  const image = 'FROM oven/bun:' + version + '-slim@'
  const digestOf = (line: string) => line.startsWith(image)
    ? line.slice(image.length).match(/^(sha256:[0-9a-f]{64})( AS build)?$/)?.[1] : undefined
  expect(read('server/Dockerfile')).toContain('bun install --production --frozen-lockfile')
  expect(read('server/Dockerfile')).toMatch(/\nUSER bun\n/)
  expect(read('server/Dockerfile')).toContain('CMD ["bun", "--no-install", "src/main.ts"]')
  expect(fromLines.shift()).toMatch(/^FROM node:26-slim@sha256:[0-9a-f]{64} AS card-runtime$/)
  expect(read('server/Dockerfile')).toContain('COPY --from=card-runtime /usr/local/bin/node /usr/local/bin/node')
  // The bundling stage has no base of its own.
  expect(fromLines.filter(line => digestOf(line) === undefined)).toEqual(['FROM build AS bundle'])
  const digests = fromLines.map(digestOf).filter(digest => digest !== undefined)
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

// A card's child must not pay for a preview: the exporter loads only when a preview is asked. The heaviest card
// draws at 132 MiB without it and 174 MiB with it, over the worker's 160 MiB cap on Linux.
it('loads the exporter in the worker only for a preview, never for a card', () => {
  expect(loadedFrom('server/src/card/worker.ts', { staticOnly: true }).files).not.toContain(BUNDLE)
  expect(loadedFrom('server/src/card/worker.ts').files).toContain(BUNDLE)
})
