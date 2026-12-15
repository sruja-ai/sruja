import { describe, expect, it } from 'vitest'
import { contextMenuItems } from './contextMenuItems.ts'

const labels = (sections: ReturnType<typeof contextMenuItems>) => sections.flatMap((section) => section.items.map((item) => item.label))
const none = { blocks: 0, connections: 0, locked: 0, groups: 0 }

describe('contextMenuItems', () => {
  it('offers the canvas actions on empty canvas', () => {
    expect(labels(contextMenuItems('pane', none))).toEqual(['Add a block', 'Paste here', 'Select everything', 'Fit the diagram in the view'])
  })

  it('offers rename and order for one block', () => {
    expect(labels(contextMenuItems('node', { ...none, blocks: 1 }))).toEqual([
      'Rename',
      'Copy',
      'Cut',
      'Duplicate',
      'Delete',
      'Copy link to here',
      'Start a diagram for it…',
      'Group',
      'Bring forward',
      'Bring to front',
      'Send backward',
      'Send to back',
      'Lock',
    ])
  })

  it('offers to open the diagram a block opens, or to start one for a block that opens none', () => {
    const opens = labels(contextMenuItems('node', { ...none, blocks: 1, opened: 'Ingestion detail' }))
    expect(opens).toContain('Open “Ingestion detail”')
    expect(opens).not.toContain('Start a diagram for it…')
    // A connection is no place for it.
    expect(labels(contextMenuItems('edge', { ...none, connections: 1, opened: 'Ingestion detail' }))).toEqual(['Delete'])
  })

  it('offers to move several blocks to a new diagram, and never one alone', () => {
    expect(labels(contextMenuItems('node', { ...none, blocks: 2 }))).toContain('Move to a new diagram…')
    expect(labels(contextMenuItems('node', { ...none, blocks: 1 }))).not.toContain('Move to a new diagram…')
  })

  it('offers aligning with two blocks, and spreading out with three', () => {
    const two = labels(contextMenuItems('node', { ...none, blocks: 2 }))
    expect(two.filter((label) => label.startsWith('Align'))).toHaveLength(6)
    expect(two.some((label) => label.startsWith('Distribute'))).toBe(false)
    expect(labels(contextMenuItems('node', { ...none, blocks: 3 })).filter((label) => label.startsWith('Distribute'))).toHaveLength(2)
  })

  it('offers unlocking where something is locked, and locking where something is not', () => {
    expect(labels(contextMenuItems('node', { ...none, blocks: 2, locked: 2 })).at(-1)).toBe('Unlock')
    expect(labels(contextMenuItems('node', { ...none, blocks: 2, locked: 1 })).slice(-2)).toEqual(['Lock', 'Unlock'])
  })

  it('offers ungrouping only when a group is among what is selected', () => {
    expect(labels(contextMenuItems('node', { ...none, blocks: 2 })).filter((label) => label === 'Ungroup')).toEqual([])
    expect(labels(contextMenuItems('node', { ...none, blocks: 2, groups: 1 })).filter((label) => label === 'Group' || label === 'Ungroup')).toEqual(['Group', 'Ungroup'])
  })

  it('offers only what makes sense for a connection', () => {
    expect(labels(contextMenuItems('edge', { ...none, connections: 1 }))).toEqual(['Delete'])
  })
})

describe('the menu for a note', () => {
  it('offers writing in it, and no diagram of its own, since a note stands beside the diagram', () => {
    const one = labels(contextMenuItems('node', { ...none, blocks: 1, notes: 1 }))

    expect(one).toContain('Edit')
    expect(one).not.toContain('Rename')
    expect(one).not.toContain('Start a diagram for it…')
    expect(one).not.toContain('Move to a new diagram…')
    expect(contextMenuItems('node', { ...none, blocks: 1, notes: 1, opened: 'Somewhere' }).some((section) => section.items.some((item) => item.action === 'open-diagram'))).toBe(false)
  })

  it('counts only blocks towards moving several out to a diagram', () => {
    expect(labels(contextMenuItems('node', { ...none, blocks: 3, notes: 2 }))).not.toContain('Move to a new diagram…')
    expect(labels(contextMenuItems('node', { ...none, blocks: 3, notes: 1 }))).toContain('Move to a new diagram…')
  })
})
