import { describe, expect, it } from 'vitest'

/*
 * A store selector that builds a fresh array or object as its answer makes the store library see a
 * change on every call, and the component re-renders forever: React stops with error #185 before the
 * top bar shows, and the app does not load (found on 15 December, PacksMenu's rule list). The panel
 * tests draw once and never re-render, so they cannot see this kind of loop — this reads the sources
 * and holds them to it instead.
 *
 * What it flags is narrow on purpose: a selector whose returned value IS the fresh literal. A `?? []`
 * that only feeds something after it (a filter counted to its length, a list drawn under `useShallow`)
 * answers a number or an equal-by-value list, and those stand today in CommentsSection, BlockNode and
 * FlowEdge. Selectors are kept to one line, which is what this reads.
 */

const sources = import.meta.glob<string>(['./**/*.tsx', '!./**/*.test.tsx'], {
  eager: true,
  query: '?raw',
  import: 'default',
})

// The dangerous shape: `useDiagram((state) => … ?? [])` (or `?? {}`) with nothing but plain words
// between the arrow and the fallback — so the fresh literal is what the selector answers.
const FRESH_AS_ANSWER = /useDiagram\(\s*(?:useShallow\()?\s*\(?\s*(?:state|s)\s*\)?\s*=>\s*[^()\n]*\?\?\s*(?:\[\]|\{\})\s*\)?\s*\)?\s*$/

describe('store selectors', () => {
  it('never answer a fresh array or object of their own making', () => {
    const offenders = Object.entries(sources).flatMap(([path, text]) =>
      text
        .split('\n')
        .map((line, index) => ({ place: `${path}:${index + 1}`, line: line.trim() }))
        .filter(({ line }) => FRESH_AS_ANSWER.test(line))
        .map(({ place, line }) => `${place}: ${line}`),
    )

    // A new selector of this shape belongs behind `useShallow`, or against a kept constant — the way
    // PacksMenu reads its rules against NO_RULES.
    expect(offenders).toEqual([])
  })
})
