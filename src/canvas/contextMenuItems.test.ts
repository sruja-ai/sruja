import { describe, expect, it } from 'vitest'
import { contextMenuItems } from './contextMenuItems.ts'

const labels = (sections: ReturnType<typeof contextMenuItems>) => sections.flatMap((section) => section.items.map((item) => item.label))
const none = { blocks: 0, connections: 0, locked: 0, groups: 0, shared: false }

describe('contextMenuItems', () => {
  it('offers the canvas actions on empty canvas, with the way to a link to there', () => {
    expect(labels(contextMenuItems('pane', none))).toEqual([
      'Add a block',
      'Paste here',
      'Select everything',
      'Fit the diagram in the view',
      'Share a link to here…',
    ])
    // Where the diagram is served by a share, the item copies the link.
    expect(labels(contextMenuItems('pane', { ...none, shared: true }))).toContain('Copy link to here')
  })

  it('offers rename with F2, and order, for one block', () => {
    const items = contextMenuItems('node', { ...none, blocks: 1 }).flatMap((section) => section.items)
    expect(items.map((item) => item.label)).toEqual([
      'Rename',
      'Copy',
      'Cut',
      'Duplicate',
      'Delete',
      'Zoom in',
      'Share a link to here…',
      'Group',
      'Bring forward',
      'Bring to front',
      'Send backward',
      'Send to back',
      'Lock',
    ])
    // F2 is the key that names, so Enter is free for the way in.
    expect(items.find((item) => item.action === 'rename')?.shortcut).toBe('F2')
  })

  it('offers Zoom in once, saying Enter only when the block has an inside to open', () => {
    const withInside = contextMenuItems('node', { ...none, blocks: 1, opened: 'Ingestion, inside' }).flatMap((section) => section.items)
    const zoom = withInside.filter((item) => item.action === 'zoom-in')
    expect(zoom).toHaveLength(1)
    expect(zoom[0]!.label).toBe('Zoom in')
    expect(zoom[0]!.shortcut).toBe('Enter')
    const withoutInside = contextMenuItems('node', { ...none, blocks: 1 }).flatMap((section) => section.items)
    expect(withoutInside.find((item) => item.action === 'zoom-in')?.shortcut).toBeUndefined()
    // The two ways of saying it are one now.
    expect(withInside.map((item) => item.label)).not.toContain('Start a diagram for it…')
    expect(withInside.map((item) => item.label)).not.toContain('Open “Ingestion, inside”')
    // A connection is no place for it.
    expect(labels(contextMenuItems('edge', { ...none, connections: 1, opened: 'Ingestion, inside' }))).toEqual(['Edit label', 'Swap direction', 'Delete'])
  })

  it('keeps Enter for writing in a note, where naming is writing', () => {
    const note = contextMenuItems('node', { ...none, blocks: 1, notes: 1 }).flatMap((section) => section.items)
    expect(note.find((item) => item.action === 'rename')?.shortcut).toBe('Enter')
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
    expect(labels(contextMenuItems('edge', { ...none, connections: 1 }))).toEqual(['Edit label', 'Swap direction', 'Delete'])
    expect(labels(contextMenuItems('edge', { ...none, connections: 1, hasManualRoute: true }))).toEqual(['Edit label', 'Swap direction', 'Reset route', 'Delete'])
  })
})

describe('the menu for a note', () => {
  it('offers writing in it, and no diagram of its own, since a note stands beside the diagram', () => {
    const one = labels(contextMenuItems('node', { ...none, blocks: 1, notes: 1 }))

    expect(one).toContain('Edit')
    expect(one).not.toContain('Rename')
    expect(one).not.toContain('Start a diagram for it…')
    expect(one).not.toContain('Move to a new diagram…')
    expect(contextMenuItems('node', { ...none, blocks: 1, notes: 1, opened: 'Somewhere' }).some((section) => section.items.some((item) => item.action === 'zoom-in'))).toBe(false)
  })

  it('counts only blocks towards moving several out to a diagram', () => {
    expect(labels(contextMenuItems('node', { ...none, blocks: 3, notes: 2 }))).not.toContain('Move to a new diagram…')
    expect(labels(contextMenuItems('node', { ...none, blocks: 3, notes: 1 }))).toContain('Move to a new diagram…')
  })
})

// The wording of the item that copies a link to here (spec 19, N.2b): a diagram kept only in this
// browser has no link anyone else can open, so there the item offers the Share sheet instead.
describe('the copy-link wording', () => {
  it('says Copy link to here where the open diagram is served by a share', () => {
    const shared = labels(contextMenuItems('node', { ...none, blocks: 1, shared: true }))
    expect(shared).toContain('Copy link to here')
    expect(shared).not.toContain('Share a link to here…')
  })

  it('says Share a link to here… where there is no share', () => {
    expect(labels(contextMenuItems('node', { ...none, blocks: 1 }))).toContain('Share a link to here…')
    expect(labels(contextMenuItems('node', { ...none, blocks: 1, shared: false }))).toContain('Share a link to here…')
  })

  // The two places that offer the item — the block's menu and, under the breadcrumb's last name, the
  // top bar — must grow the wording from the one predicate, or they will drift (source-read pin).
  it('is one wording, taken from the one predicate, in both places that offer the item', () => {
    const sources = import.meta.glob<string>(['./contextMenuItems.ts', './ContextMenu.tsx', '../panels/whereItLives.ts'], {
      eager: true,
      query: '?raw',
      import: 'default',
    })
    const items = sources['./contextMenuItems.ts']!
    const menu = sources['./ContextMenu.tsx']!
    const line = sources['../panels/whereItLives.ts']!

    // The menu data builds the label with the one wording function, from the fact it is handed.
    expect(items).toMatch(/label: copyLinkLabel\(selection\.shared\), action: 'copy-link' \}/)
    // The menu's fact is the share predicate the copy-link handler itself reads.
    expect(menu).toMatch(/shared: shareOf\(useDiagrams\.getState\(\)\.id\) !== null/)
    // The breadcrumb derives its label from the same call on the same fact.
    // The bar's line reads the share where it stands, and names the item from that one fact —
    // worked out in the where-it-lives hook, which the bar reads it from.
    expect(line).toMatch(/const share = shareOf\(openId\)/)
    expect(line).toMatch(/copyLinkLabel\(record !== null\)/)
  })
})
