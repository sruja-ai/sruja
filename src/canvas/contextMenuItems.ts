import type { Align, Order, Spread } from '../model/arrange.ts'

/*
 * What the menu offers when the canvas is right-clicked, worked out from what was clicked and
 * what is selected. It is plain data, so the menu only has to draw it and carry out the actions.
 */

export type MenuAction =
  | 'copy'
  | 'cut'
  | 'duplicate'
  | 'delete'
  | 'rename'
  | 'lock'
  | 'unlock'
  | 'add'
  | 'group'
  | 'ungroup'
  | 'paste-here'
  | 'select-all'
  | 'fit'
  | `align:${Align}`
  | `spread:${Spread}`
  | `order:${Order}`
  | 'zoom-in'
  | 'move-diagram'
  | 'copy-link'
  | 'edge-label'
  | 'edge-swap'
  | 'edge-reset-route'

type MenuItem = { label: string; action: MenuAction; shortcut?: string }
export type MenuSection = { title?: string; items: readonly MenuItem[] }
export type MenuTarget = 'node' | 'edge' | 'pane'

const CMD = 'Ctrl/Cmd'

/**
 * The wording of the item that copies a link to here (spec 19, N.2b). Where the open diagram is
 * served by a share, the item copies the link; where not, no link anyone else can open exists, and
 * the item offers the Share sheet instead. One wording, grown from the one predicate's answer: the
 * block's menu and, under the breadcrumb's last name, the top bar both take it from here.
 */
export function copyLinkLabel(shared: boolean): string {
  return shared ? 'Copy link to here' : 'Share a link to here…'
}

const ACTIONS: MenuItem[] = [
  { label: 'Copy', action: 'copy', shortcut: `${CMD}+C` },
  { label: 'Cut', action: 'cut', shortcut: `${CMD}+X` },
  { label: 'Duplicate', action: 'duplicate', shortcut: `${CMD}+D` },
  { label: 'Delete', action: 'delete', shortcut: 'Del' },
]

const ALIGN: MenuItem[] = [
  { label: 'Align left', action: 'align:left' },
  { label: 'Align horizontal centres', action: 'align:centre' },
  { label: 'Align right', action: 'align:right' },
  { label: 'Align top', action: 'align:top' },
  { label: 'Align vertical centres', action: 'align:middle' },
  { label: 'Align bottom', action: 'align:bottom' },
]

const SPREAD: MenuItem[] = [
  { label: 'Distribute horizontally', action: 'spread:horizontal' },
  { label: 'Distribute vertically', action: 'spread:vertical' },
]

/** Renaming a block is naming it. F2 always names: Enter is the way in, so the way in never fights the naming. */
const RENAME: MenuItem = { label: 'Rename', action: 'rename', shortcut: 'F2' }
const WRITE: MenuItem = { label: 'Edit', action: 'rename', shortcut: 'Enter' }

const ORDER: MenuItem[] = [
  { label: 'Bring forward', action: 'order:forward' },
  { label: 'Bring to front', action: 'order:front' },
  { label: 'Send backward', action: 'order:backward' },
  { label: 'Send to back', action: 'order:back' },
]

/**
 * The menu for what was clicked. `locked` is how many of the selected blocks are locked, `groups` how many of them are
 * groups, `notes` how many are notes (left out when none), `opened` the diagram the one selected block opens, when it
 * does, and `shared` whether the open diagram is served by a share, which decides the copy-link wording. A note has no
 * diagram of its own, and is not one of the blocks moved out to a diagram.
 */
export function contextMenuItems(
  target: MenuTarget,
  selection: { blocks: number; connections: number; locked: number; groups: number; notes?: number; opened?: string; shared: boolean; hasManualRoute?: boolean },
): MenuSection[] {
  if (target === 'pane') {
    return [
      {
        items: [
          { label: 'Add a block', action: 'add', shortcut: '/' },
          { label: 'Paste here', action: 'paste-here', shortcut: `${CMD}+V` },
          { label: 'Select everything', action: 'select-all', shortcut: `${CMD}+A` },
          { label: 'Fit the diagram in the view', action: 'fit', shortcut: '1' },
          // The canvas is where a link to here is asked for when nothing is selected to right-click,
          // as in a window too narrow for the strip's last name.
          { label: copyLinkLabel(selection.shared), action: 'copy-link' },
        ],
      },
    ]
  }

  if (target === 'edge') {
    const edgeItems: MenuItem[] = []
    if (selection.connections === 1) {
      edgeItems.push({ label: 'Edit label', action: 'edge-label', shortcut: 'F2' })
      edgeItems.push({ label: 'Swap direction', action: 'edge-swap' })
      if (selection.hasManualRoute) edgeItems.push({ label: 'Reset route', action: 'edge-reset-route' })
    }
    edgeItems.push({ label: 'Delete', action: 'delete', shortcut: 'Del' })
    return [{ items: edgeItems }]
  }

  const notes = selection.notes ?? 0
  const sections: MenuSection[] = [{ items: [...(selection.blocks === 1 ? [notes === 1 ? WRITE : RENAME] : []), ...ACTIONS] }]
  // A block has one way in — Zoom in, which opens the inside it has and makes it one it has not — and
  // several can be moved to a diagram of their own. A note does neither.
  const diagrams: MenuItem[] = []
  const onlyBlock = selection.blocks === 1 && notes === 0
  if (onlyBlock) diagrams.push({ label: 'Zoom in', action: 'zoom-in', ...(selection.opened ? { shortcut: 'Enter' } : {}) })
  if (onlyBlock) diagrams.push({ label: copyLinkLabel(selection.shared), action: 'copy-link' })
  if (selection.blocks - notes >= 2) diagrams.push({ label: 'Move to a new diagram…', action: 'move-diagram' })
  if (diagrams.length > 0) sections.push({ items: diagrams })
  // Any block can go into a new group. Only a group can be taken away, leaving what is inside it.
  const grouping: MenuItem[] = [{ label: 'Group', action: 'group', shortcut: `${CMD}+G` }]
  if (selection.groups > 0) grouping.push({ label: 'Ungroup', action: 'ungroup', shortcut: `${CMD}+Shift+G` })
  sections.push({ items: grouping })
  if (selection.blocks >= 2) {
    sections.push({ title: 'Align', items: ALIGN })
    if (selection.blocks >= 3) sections.push({ title: 'Distribute', items: SPREAD })
  }
  sections.push({ title: 'Order', items: ORDER })

  // Both are offered when only some of the blocks are locked.
  const locking: MenuItem[] = []
  if (selection.locked < selection.blocks) locking.push({ label: 'Lock', action: 'lock' })
  if (selection.locked > 0) locking.push({ label: 'Unlock', action: 'unlock' })
  return [...sections, { items: locking }]
}
