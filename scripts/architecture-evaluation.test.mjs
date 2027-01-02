import { execFileSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { evaluate, relevant, report } from './architecture-evaluation.mjs'

describe('advisory architecture review', () => {
  it('includes production code, infrastructure, the model and the evaluation itself', () => {
    for (const path of ['bun.lock', 'server/bun.lock', '.bun-version', 'server/src/main.ts', 'cli/src/main.ts', 'src/panels/ShareSheet.tsx',
      'src/io/save.ts', 'server/infra/main.tf', 'server/firestore.rules', 'firebase.json',
      'architecture/system.json', '.github/workflows/ci.yml', 'scripts/architecture-evaluation.mjs']) {
      expect(relevant(path), path).toBe(true)
    }
  })

  it('skips docs, styles and test-only changes without invoking the CLI', () => {
    expect(evaluate((cmd, args) => {
      expect(cmd).toBe('git')
      return args[0] === 'rev-parse' ? 'base' : 'docs/a.md\0src/a.test.tsx\0src/testing/a.ts\0src/a.css\0'
    })).toBe('')
  })

  it('runs the real CLI for a code change even without a model edit', () => {
    const summary = evaluate((cmd, args) => {
      if (cmd === 'git' && args[0] === 'diff') {
        expect(args).toContain('--no-renames')
        return 'src/io/save.ts\0'
      }
      // A shallow checkout in a non-PR test run may have no parent.
      if (cmd === 'git') return execFileSync(cmd, ['rev-parse', 'HEAD'], { encoding: 'utf8' })
      return execFileSync(cmd, args, { encoding: 'utf8' })
    })
    expect(summary).toContain('model is unchanged')
    expect(summary).toContain('| home |')
    expect(summary).toContain('added **0**')
  })

  it('keeps untrusted names and multiline questions out of Markdown markup', () => {
    const summary = report('base', 'head', [{
      diagram: 'x|<a>', questions: [{ kind: 'advisory' }, { kind: 'invariant' }],
      blocking: [{ outcome: 'unverified' }, { outcome: 'violated' }],
    }], {
      before: { revision: 'one' }, after: { revision: 'two' },
      lines: ['removed diagram A', 'added diagram B'], added: ['call\n\n# injected'], settled: ['old'], unverified: ['retry'], kept: [],
    })
    expect(summary).toContain('model changed')
    expect(summary).toContain('| x__a_ | 1 | 1 | 1 | 1 |')
    expect(summary).toContain('    change: removed diagram A')
    expect(summary).toContain('    change: added diagram B')
    expect(summary).toContain('    added: call # injected')
    expect(summary).toContain('    settled: old')
    expect(summary).toContain('    unverified: retry')
  })

  it('does not turn an unreadable model into zero findings', () => {
    expect(() => evaluate((cmd, args) => {
      if (cmd !== 'git') throw new Error('missing diagram')
      return args[0] === 'diff' ? 'architecture/system.json\0' : 'commit'
    })).toThrow('missing diagram')
  })
})
