import { defineConfig } from 'vitest/config'
import { testWorkerLimit } from '../scripts/testWorkers.ts'

export default defineConfig({
  test: {
    maxWorkers: testWorkerLimit(),
    coverage: {
      // What counts as covered (issue #322): the service's own production code, under src and
      // scripts. Test files are the only code left out — a file no test touches still counts, at
      // zero, so the number cannot be raised by narrowing the scope. The suites that need the
      // Firestore emulator skip themselves when it is not running, and their branches then count
      // as untouched: the honest number, not the flattering one.
      include: ['src/**/*.ts', 'scripts/**/*.ts'],
      exclude: ['**/*.{test,spec}.ts'],
      thresholds: { branches: 80 },
      // A terminal summary, a JSON summary artifact and the lcov file Coveralls reads.
      reporter: ['text-summary', 'json-summary', 'lcov'],
    },
  },
})
