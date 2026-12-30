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
  it('ignores an assigned member, a shorthand write, a parameter pattern, a computed key and a type field', () => {
    // The first six lines name viewOnly without reading the store; the last two read it.
    const source = [
      'useUi.getState().viewOnly = true',
      'set({ viewOnly, viewOnlyChosen: true })',
      'function fades({ viewOnly, zoomedOut }: Props) { return viewOnly && zoomedOut }',
      'const keyed = state[viewOnly]',
      'const { [viewOnly]: byKey } = state',
      'interface Slice { viewOnly: boolean }',
      'const read = useUi.getState().viewOnly',
      'const maybe = ui?.viewOnly',
    ].join('\n')
    expect(viewOnlyReadLines(source, 'x.ts')).toEqual([7, 8])
  })
  // narrowed and enabled in Task 3; widened in Task 4
  it.skip('no file outside the allowlist reads viewOnly directly', () => {
    const offenders: string[] = []
    for (const path of sources(['src', 'cli/src'])) {
      if (VIEW_ONLY_READ_ALLOWLIST.has(path) || /\.test\./.test(path)) continue
      if (viewOnlyReadLines(texts[path] ?? '', path).length) offenders.push(path)
    }
    expect(offenders).toEqual([])
  })
})
