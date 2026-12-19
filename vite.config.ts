import react from '@vitejs/plugin-react'
import { configDefaults, defineConfig } from 'vitest/config'
import type { Plugin } from 'vite'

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
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: 'canvas', test: /node_modules[\\/]@xyflow[\\/]/ },
            { name: 'icons', test: /node_modules[\\/]lucide-react[\\/]/ },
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
    // Another copy of the project can sit under .claude/worktrees or .worktrees, as a working tree of
    // another branch. Its tests are not this project's, and running them too made the suite look three
    // times the size it is, and fail for another branch's work. The share service under `server/` has its
    // own test run (`cd server && npm test`).
    exclude: ['**/.claude/**', '**/.worktrees/**', '**/server/**', ...configDefaults.exclude],
    // threads reuses worker threads across files (~35% less CPU time than spawning 199 child processes)
    // without vmThreads' cross-realm instanceof caveats.
    pool: 'threads',
    css: {
      // Two tests read the style sheets as text, to hold the wording and the colours to what they
      // should be. Left to itself, the test runner hands an imported style sheet back empty.
      include: [/\.css\?raw$/],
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
