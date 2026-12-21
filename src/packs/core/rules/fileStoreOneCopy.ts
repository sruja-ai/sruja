import type { Rule } from '../../../rules/types.ts'

/** A file store that keeps one copy of its files. It is asked firmly while nothing else holds them, and gently when they can all be made again. */
export const fileStoreOneCopy: Rule = {
  id: 'core-file-store-one-copy',
  severity: 'high',
  kind: 'advisory',
  question: 'What happens if this store is lost?',
  why: 'One copy, and nothing else holds these files: a lost disk, a deleted bucket or a bad script takes every one of them.',
  suggestion: 'Keep at least two copies, in more than one place.',
  evaluate: ({ nodes, propsOf, isA, raise }) => {
    const one = nodes.filter((node) => isA(node, 'fileStore') && propsOf(node).copies === 1)
    return [
      ...raise(one.filter((node) => propsOf(node).rebuildable !== true)),
      ...raise(one.filter((node) => propsOf(node).rebuildable === true), {
        severity: 'info',
        why: 'One copy, but everything here can be made again. Losing it costs the time to make it all again, not the files themselves.',
        suggestion: 'Keep a second copy if making it all again would take longer than the system can wait.',
      }),
    ]
  },
}
