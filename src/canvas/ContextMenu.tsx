import { useLayoutEffect, useEffect, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { useReactFlow } from '@xyflow/react'
import type { ReactFlowInstance } from '@xyflow/react'
import { clipboardToPaste } from '../io/systemClipboard.ts'
import type { Align, Order, Spread } from '../model/arrange.ts'
import { isGroup } from '../model/groups.ts'
import { isNote } from '../model/notes.ts'
import { withFootRoom, FIT_ROOM } from './focus.ts'
import { copiedInTab } from '../state/copied.ts'
import { fileIdOf, useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import type { ContextMenu as MenuAt } from '../state/ui.ts'
import { linkToHere } from '../io/share.ts'
import { shareOf } from '../io/shareRecords.ts'
import { contextMenuItems } from './contextMenuItems.ts'
import type { MenuAction } from './contextMenuItems.ts'
import { copySelection, showPasted } from './keyboard.ts'
import { requestRemoval } from './remove.ts'

/**
 * The menu that opens with a right click on a block, a connection or the canvas, and with
 * Shift+F10 for whatever is selected. It offers what fits what was clicked, and acts on the
 * whole selection.
 */
export function ContextMenu() {
  const menu = useUi((state) => state.contextMenu)
  if (!menu) return null
  return <Menu key={`${menu.x},${menu.y}`} at={menu} />
}

function Menu({ at }: { at: MenuAt }) {
  const flow = useReactFlow()
  const model = useDiagram((state) => state.model)
  const selected = useUi((state) => state.selected)
  const listing = useDiagrams((state) => state.listing)
  const root = useRef<HTMLDivElement>(null)
  const [spot, setSpot] = useState({ left: at.x, top: at.y })

  const blocks = model.nodes.filter((node) => selected.nodes.includes(node.id))
  const sections = contextMenuItems(at.target, {
    blocks: blocks.length,
    connections: selected.edges.length,
    locked: blocks.filter((node) => node.locked).length,
    groups: blocks.filter(isGroup).length,
    notes: blocks.filter(isNote).length,
    // The diagram the one block selected opens, by the name it goes by.
    opened: blocks.length === 1 ? listing.find((diagram) => diagram.id === blocks[0]?.opens)?.name : undefined,
  })

  // Drawn where it was asked for, then moved back in when it would hang off the screen. The first
  // action is ready for Enter or the arrow keys as soon as the menu is open.
  useLayoutEffect(() => {
    const box = root.current?.getBoundingClientRect()
    if (!box) return
    setSpot({
      left: Math.max(8, Math.min(at.x, window.innerWidth - box.width - 8)),
      top: Math.max(8, Math.min(at.y, window.innerHeight - box.height - 8)),
    })
    root.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
  }, [at.x, at.y])

  // A press anywhere else puts it away.
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) useUi.getState().setContextMenu(null)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [])

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(root.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])
    const here = items.findIndex((item) => item === document.activeElement)

    // Escape and Tab put the menu away. The keys are stopped here, so nothing else reads them.
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault()
      event.stopPropagation()
      useUi.getState().setContextMenu(null)
      return
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return

    event.preventDefault()
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (here + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
    items[next]?.focus()
  }

  return (
    <div className="context-menu" role="menu" aria-label={titleOf(at.target)} style={spot} ref={root} onKeyDown={onKeyDown}>
      {sections.map((section, index) => (
        <div className="context-menu__section" role="group" aria-label={section.title} key={index}>
          {section.title && (
            <div className="context-menu__title" aria-hidden="true">
              {section.title}
            </div>
          )}
          {section.items.map((item) => (
            <button type="button" role="menuitem" className="context-menu__item" key={item.label} onClick={() => void carryOut(item.action, flow, at)}>
              {item.label}
              {item.shortcut && <kbd className="context-menu__shortcut">{item.shortcut}</kbd>}
            </button>
          ))}
        </div>
      ))}
    </div>
  )
}

/** Carries out one action of the menu on the whole selection. */
async function carryOut(action: MenuAction, flow: ReactFlowInstance, at: MenuAt): Promise<void> {
  useUi.getState().setContextMenu(null)
  const diagram = useDiagram.getState()
  const { nodes, edges } = useUi.getState().selected
  const cut = action.indexOf(':')
  const name = cut === -1 ? action : action.slice(0, cut)
  // An argument is always of the kind its prefix names.
  const argument = (cut === -1 ? undefined : action.slice(cut + 1)) as Align | Order | Spread | undefined

  switch (name) {
    case 'copy':
      copySelection()
      break
    case 'cut':
      copySelection()
      requestRemoval(nodes, edges)
      break
    case 'duplicate': {
      const result = diagram.duplicate(nodes)
      showPasted(flow, result.nodeIds, result.edgeIds)
      break
    }
    case 'delete':
      requestRemoval(nodes, edges)
      break
    case 'group':
      diagram.group(nodes)
      break
    case 'ungroup':
      diagram.ungroup(nodes)
      break
    case 'rename':
      if (nodes.length === 1) useUi.getState().setRenaming(nodes[0] ?? null)
      break
    case 'lock':
      diagram.setLocked(nodes, true)
      break
    case 'unlock':
      diagram.setLocked(nodes, false)
      break
    case 'align':
      diagram.alignBlocks(nodes, argument as Align)
      break
    case 'spread':
      diagram.distributeBlocks(nodes, argument as Spread)
      break
    case 'order':
      diagram.orderBlocks(nodes, argument as Order)
      break
    case 'add':
      useUi.getState().setQuickAdd({ x: at.x, y: at.y, query: '', placeAt: flow.screenToFlowPosition({ x: at.x, y: at.y }) })
      break
    case 'paste-here':
      await pasteHere(at, flow)
      break
    case 'select-all': {
      const { nodes: everyNode, edges: everyEdge } = useDiagram.getState().model
      useUi.getState().select({ nodes: everyNode.map((node) => node.id), edges: everyEdge.map((edge) => edge.id) })
      break
    }
    case 'fit':
      void flow.fitView({ padding: withFootRoom(FIT_ROOM), duration: 400, maxZoom: 1 })
      break
    case 'open-diagram':
      if (nodes.length === 1 && nodes[0]) void useDiagrams.getState().openFrom(nodes[0])
      break
    case 'start-diagram':
      if (nodes.length === 1 && nodes[0]) useUi.getState().setDetail({ kind: 'start', block: nodes[0] })
      break
    case 'move-diagram':
      if (nodes.length >= 2) useUi.getState().setDetail({ kind: 'move', blocks: nodes })
      break
    case 'copy-link':
      if (nodes.length === 1 && nodes[0]) void copyLinkToHere(nodes[0])
      break
  }
}

/** Copies a link that opens this system at this diagram with this block chosen. Without a share, the Share sheet is opened. */
async function copyLinkToHere(blockId: string): Promise<void> {
  const { id } = useDiagrams.getState()
  const had = shareOf(id)
  const page = window.location.href
  // The link names the diagram by the id it has in the share's file, which is not the one this
  // browser gave it when the file was opened.
  const link = linkToHere(page, had ? { id: had.id, key: had.key ?? null } : null, { diagram: fileIdOf(id), block: blockId })
  if (!link) {
    useUi.getState().toast('info', 'A diagram kept only in this browser has no link anyone else can open. Share it first.')
    useUi.setState({ sharing: true })
    return
  }
  try {
    await navigator.clipboard.writeText(link)
    useUi.getState().toast('success', 'Link to here copied.')
  } catch {
    useUi.getState().toast('info', 'The link could not be copied. Share the diagram and copy its link instead.')
  }
}

/** Pastes at a point of the screen. The system clipboard is read when it can be, which the browser asks permission for itself. */
async function pasteHere(at: { x: number; y: number }, flow: ReactFlowInstance): Promise<void> {
  const onSystem = await navigator.clipboard?.readText?.().catch(() => null)
  const clipboard = clipboardToPaste(onSystem ?? null, copiedInTab.current())
  if (!clipboard) {
    useUi.getState().toast('info', 'Nothing to paste. Copy a block first.')
    return
  }
  const result = useDiagram.getState().paste(clipboard, flow.screenToFlowPosition({ x: at.x, y: at.y }))
  showPasted(flow, result.nodeIds, result.edgeIds)
}

function titleOf(target: MenuAt['target']): string {
  if (target === 'node') return 'Menu for the selected blocks'
  if (target === 'edge') return 'Menu for the selected connections'
  return 'Menu for the canvas'
}
