import { describe, expect, it } from 'vitest'
import { VIEW_ONLY_READ_ALLOWLIST, viewOnlyReadLines } from './viewOnlyReads.ts'

// Every source file of the app and the CLI, as text. Read at build time, so the test needs nothing from the file
// system: the app's tsconfig admits no `node:` import, so source.test.ts reads its files this same way.
const files = import.meta.glob<string>(
  ['/src/**/*.ts', '/src/**/*.tsx', '/cli/src/**/*.ts', '/cli/src/**/*.tsx'],
  { eager: true, query: '?raw', import: 'default' },
)
// The glob keys its files as `/src/…`; the allowlist names them `src/…`, so the leading slash goes.
const texts: Record<string, string> = Object.fromEntries(
  Object.entries(files).map(([path, text]): [string, string] => [path.slice(1), text]),
)

/** The paths under the given directories, as `src/…` from the repository root, less the tests. */
function sources(dirs: string[]): string[] {
  return Object.keys(texts)
    .filter((path) => dirs.some((dir) => path.startsWith(`${dir}/`)) && !/\.test\./.test(path))
    .sort()
}

describe('the viewOnly read checker', () => {
  it('finds a property read, a destructured read and a hook selector read', () => {
    const source = [
      'const a = useUi.getState().viewOnly',
      'const { selected, viewOnly } = useUi.getState()',
      'const v = useUi((state) => state.viewOnly)',
      'set({ viewOnly: !state.viewOnly })', // the write is not a read; the read on the same line is
    ].join('\n')
    expect(viewOnlyReadLines(source, 'x.ts')).toEqual([1, 2, 3, 4])
  })
  it('ignores a write with no read, a type field and a parameter named viewOnly', () => {
    const source = [
      'set({ viewOnly: true })',
      'viewOnly: boolean',
      'function f(viewOnly: boolean) { return viewOnly }',
      'const initial = { viewOnly: false, }',
    ].join('\n')
    expect(viewOnlyReadLines(source, 'x.ts')).toEqual([])
  })
  it('finds nested, assigned, bracketed and quoted reads, and ignores writes, parameter patterns and variable keys', () => {
    // The first eight lines name viewOnly without reading the store; the rest read it.
    const source = [
      'useUi.getState().viewOnly = true',
      'set({ viewOnly, viewOnlyChosen: true })',
      'function fades({ viewOnly, zoomedOut }: Props) { return viewOnly && zoomedOut }',
      'const keyed = state[viewOnly]',
      'const { [viewOnly]: byKey } = state',
      'interface Slice { viewOnly: boolean }',
      'function deep({ ui: { viewOnly } }: Props) { return viewOnly }',
      'const chosen = state[\'viewOnlyChosen\']',
      'const read = useUi.getState().viewOnly',
      'const maybe = ui?.viewOnly',
      '{ const { ui: { viewOnly } } = useUi.getState() }',
      '({ viewOnly } = useUi.getState())',
      'const byName = state[\'viewOnly\']',
      'const { \'viewOnly\': quoted } = state',
      '{ const [{ viewOnly }] = useUi.getState() }',
      '{ const [{ viewOnly } = {}] = useUi.getState() }',
      '{ const [...{ viewOnly }] = useUi.getState() }',
    ].join('\n')
    expect(viewOnlyReadLines(source, 'x.ts')).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17])
  })
  // A .ts file's `<T>` arrow is a generic, not a tag: the jsx plugin is for .tsx files only, where Babel 8 would
  // otherwise read the generic as a tag and refuse the file.
  it('parses a generic arrow in a .ts file and JSX in a .tsx file', () => {
    expect(viewOnlyReadLines('const f = <T>(x: T): T => x.viewOnly', 'x.ts')).toEqual([1])
    expect(viewOnlyReadLines('const el = <button onClick={() => ui.viewOnly}>lock</button>', 'x.tsx')).toEqual([1])
  })
  // narrowed and enabled in Task 3; widened in Task 4
  // Parses every source file with Babel: under 0.5 s alone, but 5.4 s beside the whole suite on a shared CI runner, so the
  // default 5 s is not enough.
  it('no file outside the allowlist reads viewOnly directly', async () => {
    const paths = await sources(['src', 'cli/src'])
    expect(paths).toContain('src/state/uiCanvas.ts') // a known allowlisted file: the roots matched something, so an empty result below is a real pass
    const offenders: string[] = []
    for (const path of paths) {
      if (VIEW_ONLY_READ_ALLOWLIST.has(path) || /\.test\./.test(path)) continue
      if (viewOnlyReadLines(texts[path] ?? '', path).length) offenders.push(path)
    }
    expect(offenders).toEqual([])
  }, 30_000)
})
