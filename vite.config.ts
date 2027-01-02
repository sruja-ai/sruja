import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { build, type Plugin } from 'vite'
import { TEST_RUNNER_EXCLUDES } from './scripts/testRunnerExcludes.ts'
import { testWorkerLimit } from './scripts/testWorkers.ts'

// Only modules reachable by static imports from an entry belong in startup JS.
// Two lazy sheets sharing a helper should not pull it into the first load.
const startup = new Set<string>()
// Startup modules whose static imports reach the canvas library. The canvas chunk imports the shared chunk, so a
// shared module that imports the canvas library closes a cycle, which the bundler breaks by folding the canvas
// library into the shared chunk (seen when a lazy sheet took the canvas viewport helper, under VITE_LIVE_SESSIONS).
// Such modules stay with the entry instead.
const pullsCanvas = new Set<string>()
const CANVAS_LIBRARY = /node_modules[\\/]@xyflow[\\/]/
const startupModules: Plugin = {
  name: 'startup-modules',
  apply: 'build',
  generateBundle(_, bundle) {
    const chunks = Object.values(bundle).filter(file => file.type === 'chunk')
    const shared = chunks.find(chunk => chunk.name === 'shared')
    // The generated runtime is the only static dependency allowed below shared.
    if (!chunks.some(chunk => chunk.name === 'canvas') || !shared ||
        shared.imports.some(file => !file.includes('rolldown-runtime-'))) {
      this.error('Keep the canvas library separate and the shared startup chunk free of application imports.')
    }
    const initial = new Set(chunks.filter(chunk => chunk.isEntry))
    for (const chunk of initial) {
      for (const file of chunk.imports) {
        const dependency = bundle[file]
        if (dependency?.type === 'chunk') initial.add(dependency)
      }
      if (chunk.moduleIds.some(id => /\/(comparisonMarks|drawingDifferences)\.ts$/.test(id))) {
        this.error('Load drawing differences with Compare designs, outside editor startup.')
      }
      if (chunk.moduleIds.some(id => /\/(parseDrawing\.ts|flowsRead\.ts|FlowsPanel\.tsx|briefOutline\.ts)$/.test(id))) {
        this.error('Load the drawing and flow readers on import and the scene editor and outline on demand.')
      }
      if (chunk.moduleIds.some(id => /\/(previewFlow\.ts|ProposalLegend\.tsx)$/.test(id))) {
        this.error('Load the proposal drawing with the review, outside editor startup.')
      }
    }
  },
  buildEnd() {
    startup.clear()
    for (const id of this.getModuleIds()) {
      if (this.getModuleInfo(id)?.isEntry) startup.add(id)
    }
    // Set iteration visits newly added dependencies once, even across cycles.
    for (const id of startup) {
      for (const dependency of this.getModuleInfo(id)?.importedIds ?? []) startup.add(dependency)
    }
    pullsCanvas.clear()
    for (const id of startup) {
      if (this.getModuleInfo(id)?.importedIds.some((dependency) => CANVAS_LIBRARY.test(dependency))) pullsCanvas.add(id)
    }
    // Climbing the same graph: a module that imports one of these pulls the library in too, until a pass adds none.
    for (let grew = true; grew;) {
      grew = false
      for (const id of startup) {
        if (pullsCanvas.has(id)) continue
        if (this.getModuleInfo(id)?.importedIds.some((dependency) => pullsCanvas.has(dependency))) { pullsCanvas.add(id); grew = true }
      }
    }
  },
}

// An independent graph keeps the reader out of the editor's startup chunks and the
// editor (including accounts and local persistence) out of third-party frames.
const player: Plugin = {
  name: 'sruja-player',
  apply: 'build',
  async writeBundle({ dir }) {
    if (!dir) return
    await build({
      configFile: false, base: './', publicDir: false, plugins: [react()],
      build: {
        outDir: dir, emptyOutDir: false, assetsDir: 'assets/player',
        rolldownOptions: { input: 'embed.html' },
      },
    })
  },
}

// Isolate the service worker and its account-sync dependencies from editor startup.
// Only generated editor assets and the toolbar icon are listed. The player and APIs stay out.
const offlineShell: Plugin = {
  name: 'sruja-offline-shell',
  apply: 'build',
  async writeBundle({ dir }, bundle) {
    if (!dir) return
    const files = Object.keys(bundle).filter(path => path === 'index.html' ||
      /^assets\/[^/]+\.(js|css|woff2?|png|webp|svg|wasm)$/.test(path)).sort().map(path => {
      const file = bundle[path]!
      const digest = createHash('sha256').update(file.type === 'chunk' ? file.code : file.source).digest('base64')
      return [path, 'sha256-' + digest]
    })
    if (!files.some(([path]) => path === 'index.html')) this.error('Missing editor HTML in offline manifest.')
    const icon = await readFile('public/favicon.svg')
    files.push(['favicon.svg', 'sha256-' + createHash('sha256').update(icon).digest('base64')])
    const manifest = JSON.stringify(files)
    await build({
      configFile: false, base: './', publicDir: false,
      define: {
        __SHELL_FILES__: manifest,
        __SHELL_VERSION__: JSON.stringify(createHash('sha256').update(manifest).digest('hex')),
      },
      build: {
        outDir: dir, emptyOutDir: false, modulePreload: false,
        rolldownOptions: {
          input: 'src/offline/shell.ts',
          output: { format: 'iife', codeSplitting: false, entryFileNames: 'offline-sw.js' },
        },
      },
    })
  },
}

export default defineConfig({
  // The page finds its files by a path relative to itself, so one build is served from sruja.ai, from the
  // repository's own address, and from any folder it is put in.
  base: './',
  plugins: [startupModules, player, offlineShell, react(), reloadWhenStateChanges()],
  build: {
    rolldownOptions: {
      output: {
        // Each library is a file of its own. They change only when their versions do, so a browser
        // that already has one keeps it when the app itself is put out again.
        codeSplitting: {
          groups: [
            // The Library lists labels and counts without importing the drawings and their rules.
            { name: 'exampleCatalog', test: /[\\/]exampleCatalog\.ts$/ },
            // Cache rule packs separately while keeping the legend available as soon as the canvas loads.
            { name: 'packs', test: /src[\\/]packs[\\/][^\\/]+[\\/]manifest\.ts$/ },
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: 'canvas', test: CANVAS_LIBRARY },
            { name: 'icons', test: /node_modules[\\/]lucide-react[\\/]/ },
            // What the first load shares with the parts fetched later. It loads at startup too, so it has a budget of its own
            // in scripts/bundle-budget.json, under a name that stays the same.
            // Keep canvas glyphs with the icon library when a lazy viewer uses them too.
            // Keep the system map and its facets with the editor entry when adding lazy canvas tools.
            { name: 'shared', test: (id) => startup.has(id) && !pullsCanvas.has(id) && id.includes('/src/') && !id.includes('/canvas/icon') && !/\/io\/(systemMap|mapFacets)\.ts$/.test(id), minShareCount: 2, priority: -1 },
          ],
        },
      },
      // The canvas library and the icon library start their files with "use client", and the canvas library brings along a
      // runtime that starts with "use no memo". Both are instructions for tools this project does not run: a server that
      // separates its components from the rest, and the React Compiler. With neither in use, nothing changes when the build
      // leaves the instructions out, so its note about them is left out too, for the files of a library only. The same note
      // about a file of this project is still printed.
      onLog(level, log, print) {
        if (typeof log === 'object' && log.code === 'MODULE_LEVEL_DIRECTIVE' && /node_modules[\\/]/.test(log.id ?? '')) return
        print(level, log)
      },
    },
  },
  test: {
    // Says why, where the list is: scripts/testRunnerExcludes.ts.
    exclude: TEST_RUNNER_EXCLUDES,
    setupFiles: ['./src/testing/i18n.ts'],
    // threads reuses worker threads across files (~35% less CPU time than spawning 199 child processes)
    // without vmThreads' cross-realm instanceof caveats.
    pool: 'threads',
    maxWorkers: testWorkerLimit(),
    css: {
      // Two tests read the style sheets as text, to hold the wording and the colours to what they
      // should be. Left to itself, the test runner hands an imported style sheet back empty.
      include: [/\.css\?raw$/],
    },
    coverage: {
      // What counts as covered (issue #322): the production code of the page, the CLI and the
      // repo's own scripts. What is left out, each with the reason: test files, which are the
      // measure and not the thing measured; the browser walks and the fixture the acceptance
      // walks start from, which run under their own Playwright commands (bun run smoke:*,
      // bun run acceptance:*), so this runner can never cover them and counting them puts a
      // permanent zero in the aggregate no test could answer — the seed fixtures those walks
      // build on (perf-seed.mjs, and the map and review seeds in it) stay counted, a unit test
      // beside each covers part of them; and the share service, which has its own run
      // (bun run coverage:server). Any other file no test touches still counts, at zero, so the
      // number cannot be raised by narrowing the scope beyond what is named here.
      include: ['src/**/*.{ts,tsx}', 'cli/src/**/*.ts', 'scripts/**/*.{ts,mjs}'],
      exclude: [
        '**/*.{test,spec}.{ts,tsx,mjs}',
        'scripts/smoke-*.mjs',
        'scripts/phase*-acceptance.mjs',
        'scripts/phase4-seed.mjs',
      ],
      thresholds: { branches: 80 },
      // A terminal summary, a JSON summary artifact and the lcov file Coveralls reads.
      reporter: ['text-summary', 'json-summary', 'lcov'],
    },
  },
})

const STATE_MODULES = /\/src\/(state|model|rules|packs)\//

/**
 * The diagram store and the panel state live in plain modules. Fast Refresh re-evaluates the
 * components but not listeners that were registered once, so after an edit the page can end up
 * with one copy of the store under the old listener and another under the components. A change
 * to one of these modules therefore reloads the page. The diagram comes straight back from
 * where the browser saved it.
 */
function reloadWhenStateChanges(): Plugin {
  return {
    name: 'sruja:reload-on-state-change',
    apply: 'serve',
    handleHotUpdate({ file, server }) {
      if (!STATE_MODULES.test(file)) return
      server.ws.send({ type: 'full-reload' })
      return []
    },
    // A pack folder added or removed is not an edit to any file, so it does not reach the hook
    // above: Vite hot-updates whatever lists the packs instead. Ask for a reload here too.
    configureServer(server) {
      const reload = (file: string) => {
        if (STATE_MODULES.test(file)) server.ws.send({ type: 'full-reload' })
      }
      server.watcher.on('add', reload).on('unlink', reload)
    },
  }
}
