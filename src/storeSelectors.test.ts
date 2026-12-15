import { describe, expect, it } from 'vitest'

/*
 * A store selector that builds a fresh array or object as its answer makes the store library see a
 * change on every call, and the component re-renders forever: React stops with error #185 before the
 * top bar shows, and the app does not load (found on 15 December, PacksMenu's rule list). The panel
 * tests draw once and never re-render, so they cannot see this kind of loop — this reads the sources
 * and holds them to it instead.
 *
 * What it flags is narrow on purpose: a selector whose returned value IS the fresh literal. A `?? []`
 * that only feeds something after it (a filter counted to its length) answers a number, and one under
 * `useShallow` is compared shallowly — those stand today in CommentsSection, BlockNode and FlowEdge,
 * and `useShallow` is the safe form, not the flagged one. Selectors are kept to one line, which is
 * what this reads. Every store hook is watched (Diagram, Diagrams, Ui), under any parameter name.
 * The sources are read, not the test files: a test quotes a selector in order to check something
 * about it, so the shapes this guard flags are exactly what a test may hold.
 */

const sources = import.meta.glob<string>(['./**/*.ts', './**/*.tsx', '!./**/*.test.ts', '!./**/*.test.tsx'], {
  eager: true,
  query: '?raw',
  import: 'default',
})

// The dangerous shape: `useDiagram((state) => … ?? [])` (or `?? {}`) with nothing but plain words
// between the arrow and the fallback — so the fresh literal is what the selector answers. Not under
// `useShallow`: a shallowly-compared selector may answer a fresh list.
const FRESH_AS_ANSWER = /use(?:Diagram|Diagrams|Ui)\(\s*(?!useShallow)\(?\s*[A-Za-z_$][\w$]*\s*\)?\s*=>\s*[^()\n]*\?\?\s*(?:\[\]|\{\})\s*\)?\s*\)?\s*$/

describe('store selectors', () => {
  it('never answer a fresh array or object of their own making', () => {
    const offenders = Object.entries(sources).flatMap(([path, text]) =>
      text
        .split('\n')
        .map((line, index) => ({ place: `${path}:${index + 1}`, line: line.trim() }))
        .filter(({ line }) => FRESH_AS_ANSWER.test(line))
        .map(({ place, line }) => `${place}: ${line}`),
    )

    // A new selector of this shape belongs under `useShallow`, or against a kept constant — the way
    // PacksMenu reads its rules against NO_RULES.
    expect(offenders).toEqual([])
  })
})
