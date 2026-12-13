import type { PaletteEntry } from '../types.ts'

/*
 * The parts of one program. None is a kind of a core block, so no rule of the core pack asks about one: a component is
 * not a service with instances, and what it reaches is asked about at the adapter's line out of the program. All five
 * carry the tag that says a line between two of them runs inside one process.
 */

export const palette: readonly PaletteEntry[] = [
  {
    type: 'component',
    label: 'Component',
    description: 'A module or a package of one program: a part that runs in the same process as the others.',
    icon: 'component',
    colour: '#4F46E5',
    category: 'Component design',
    tags: ['in-process'],
    defaults: {},
    props: [],
  },
  {
    type: 'interface',
    label: 'Interface',
    description: 'What a component offers to the rest of the program, drawn apart so that others depend on it and not on the component.',
    icon: 'interface',
    colour: '#0891B2',
    category: 'Component design',
    tags: ['in-process'],
    defaults: {},
    props: [],
  },
  {
    type: 'adapter',
    label: 'Adapter',
    description: 'The one place in the program that talks to a store, a queue or a system outside it, for the rest of the program.',
    icon: 'adapter',
    colour: '#D97706',
    category: 'Component design',
    tags: ['in-process'],
    defaults: {},
    props: [],
  },
  {
    type: 'domainModel',
    label: 'Domain model',
    description: 'What the program knows of its world, apart from the code that uses it.',
    icon: 'domainModel',
    colour: '#059669',
    category: 'Component design',
    tags: ['in-process'],
    defaults: {},
    props: [],
  },
  {
    type: 'inMemoryState',
    label: 'In-memory state',
    description: 'What the program holds in memory between calls, such as a session or a cache.',
    icon: 'inMemoryState',
    colour: '#C026D3',
    category: 'Component design',
    tags: ['in-process'],
    defaults: {},
    props: [],
  },
]
