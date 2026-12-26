import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import type { Plugin } from 'vite'
import { TEST_RUNNER_EXCLUDES } from './scripts/testRunnerExcludes.ts'

export default defineConfig({
  // The page finds its files by a path relative to itself, so one build is served from sruja.ai, from the
  // repository's own address, and from any folder it is put in.
  base: './',
  plugins: [react(), reloadWhenStateChanges()],
  build: {
    rolldownOptions: {
      output: {
        // Each library is a file of its own. They change only when their versions do, so a browser
        // that already has one keeps it when the app itself is put out again.
        codeSplitting: {
          groups: [
            // Cache rule packs separately while keeping the legend available as soon as the canvas loads.
            { name: 'packs', test: /src[\\/]packs[\\/][^\\/]+[\\/]manifest\.ts$/ },
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: 'canvas', test: /node_modules[\\/]@xyflow[\\/]/ },
            { name: 'icons', test: /node_modules[\\/]lucide-react[\\/]/ },
            // What the first load shares with the parts fetched later. It loads at startup too, so it has a budget of its own
            // in scripts/bundle-budget.json, under a name that stays the same.
            // Only parts fetched later read YAML, drawing limits, the dossier or policy records, or draw a field of a policy form, so those are left out.
            // So are the parts of the team discussion and the version review, which their screens share with each other.
            // So are the tab row, the kinds shown before a drawing and the asks of the sheet that describes a system: the sheet that
            // imports a system shares them, and reaching for them from here would draw the first load's own modules, and the
            // canvas glyphs, into this part at startup.
            // Keep the canvas glyphs in the icons bundle when the project viewer uses them too.
            { name: 'shared', test: /src[\\/](?!canvas[\\/]icon|io[\\/](?:deployed[\\/]yaml|dossier|drawingLimits)\.ts|model[\\/]policyRecords\.ts|rules[\\/]policyRecord\w+\.ts|panels[\\/](?:PolicyEditorField\.tsx|SheetTabs\.tsx|DescribePreview\.tsx|describeKinds\.ts|[Dd]iscussion|versionReview|followForAccount|useFollowing|useLinkReview|useDraftSend)|io[\\/]team(?:Review|Feedback)\.ts)/, minShareCount: 2, priority: -1 },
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
    // threads reuses worker threads across files (~35% less CPU time than spawning 199 child processes)
    // without vmThreads' cross-realm instanceof caveats.
    pool: 'threads',
    css: {
      // Two tests read the style sheets as text, to hold the wording and the colours to what they
      // should be. Left to itself, the test runner hands an imported style sheet back empty.
      include: [/\.css\?raw$/],
    },
    coverage: {
      // What counts as covered (issue #322): the production code of the page, the CLI and the
      // repo's own scripts. What is left out, each with the reason: test files, which are the
      // measure and not the thing measured; the browser walks and the fixture the acceptance
      // walks start from, which run under their own Playwright commands (npm run smoke:*,
      // npm run acceptance:*), so this runner can never cover them and counting them puts a
      // permanent zero in the aggregate no test could answer — the seed fixtures those walks
      // build on (perf-seed.mjs, and the map and review seeds in it) stay counted, a unit test
      // beside each covers part of them; and the share service, which has its own run
      // (npm run coverage:server). Any other file no test touches still counts, at zero, so the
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
