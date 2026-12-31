import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
  ArrowLeftRight,
  Group,
  Pencil,
  RotateCcw,
  Shrink,
  SquareStack,
  Trash2,
  WandSparkles,
} from 'lucide-react'
import { useT } from '../i18n/useT.ts'
import type { LucideIcon } from 'lucide-react'
import type { Align, Spread } from '../model/arrange.ts'
import { callOf, interactionOf } from '../model/connections.ts'
import { fitGroupToContents } from '../model/fitGroup.ts'
import { blocksInside, isGroup } from '../model/groups.ts'
import { DEFAULT_LINE, LINE_STYLES, lineOf } from '../model/lines.ts'
import type { LineStyle } from '../model/types.ts'
import { useDiagram } from '../state/store.ts'
import { useEditingLocked } from '../state/editingLock.ts'
import { useUi } from '../state/ui.ts'
import { IconButton } from '../panels/IconButton.tsx'
import { requestRemoval } from './remove.ts'

const ALIGNMENTS: { how: Align; label: string; Icon: LucideIcon }[] = [
  { how: 'left', label: 'Align left edges', Icon: AlignStartVertical },
  { how: 'centre', label: 'Align horizontal centres', Icon: AlignCenterVertical },
  { how: 'right', label: 'Align right edges', Icon: AlignEndVertical },
  { how: 'top', label: 'Align top edges', Icon: AlignStartHorizontal },
  { how: 'middle', label: 'Align vertical centres', Icon: AlignCenterHorizontal },
  { how: 'bottom', label: 'Align bottom edges', Icon: AlignEndHorizontal },
]

const SPREADS: { how: Spread; label: string; Icon: LucideIcon }[] = [
  { how: 'horizontal', label: 'Distribute horizontally', Icon: AlignHorizontalSpaceAround },
  { how: 'vertical', label: 'Distribute vertically', Icon: AlignVerticalSpaceAround },
]

/**
 * Contextual toolbar at the bottom of the canvas:
 * - Multiple blocks: align, distribute, group, move to diagram, tidy.
 * - One group with children: fit tightly to its contents.
 * - One connection: quick line style, sync/async toggle, inline label edit, swap ends, reset route, delete.
 */
export function SelectionBar() {
  const selectedNodes = useUi((state) => state.selected.nodes)
  const selectedEdges = useUi((state) => state.selected.edges)
  const locked = useEditingLocked()
  const model = useDiagram((state) => state.model)
  const t = useT()
  const showingProperties = useUi((state) => state.panelOpen && state.tab === 'properties')
  const busy = useUi((state) => state.quickAdd || state.renaming || state.comparisonShown || state.selected.edges.length > 0)
  // The diagram is only looked at: nothing is rearranged.
  if (locked) return null

  if (selectedNodes.length === 1 && !showingProperties && !busy && model.nodes.some((node) => node.id === selectedNodes[0] && node.type === 'unclassified')) {
    return (
      <div className="selection-bar">
        <button type="button" className="button" onClick={() => {
          const ui = useUi.getState()
          ui.setTab('properties')
          if (!ui.panelOpen) ui.togglePanel()
          requestAnimationFrame(() => document.getElementById('block-type')?.focus())
        }}>{t('quickAdd.setType')}</button>
      </div>
    )
  }

  if (selectedNodes.length === 0 && selectedEdges.length === 1) {
    const edgeId = selectedEdges[0]!
    const edge = model.edges.find((candidate) => candidate.id === edgeId)
    if (!edge) return null
    const line = lineOf(edge)
    const call = callOf(edge)
    const interaction = interactionOf(edge)
    const canToggleCall = interaction === 'call' || interaction === 'sends'
    const hasManualRoute = Boolean(model.edgeLayout?.[edgeId])
    return (
      <div className="selection-bar selection-bar--edge" role="toolbar" aria-label="Connection quick actions">
        <div className="selection-bar__group" role="group" aria-label="Line style">
          {LINE_STYLES.map((style) => (
            <button
              key={style.value}
              type="button"
              className={`selection-bar__pill${line === style.value ? ' is-active' : ''}`}
              aria-pressed={line === style.value}
              onClick={() => useDiagram.getState().updateEdge(edgeId, { line: style.value === DEFAULT_LINE ? null : (style.value as LineStyle) })}
            >
              {style.label}
            </button>
          ))}
        </div>
        {canToggleCall && (
          <>
            <span className="selection-bar__divider" />
            <button
              type="button"
              className={`selection-bar__pill${call === 'async' ? ' is-active' : ''}`}
              aria-pressed={call === 'async'}
              title={call === 'async' ? 'Switch to synchronous call (solid)' : 'Switch to asynchronous message (dashed)'}
              onClick={() => useDiagram.getState().updateConnection(edgeId, { interaction: call === 'async' ? 'call' : 'sends' })}
            >
              {call === 'async' ? 'Async' : 'Sync'}
            </button>
          </>
        )}
        <span className="selection-bar__divider" />
        <IconButton label="Edit label" shortcut="F2" onClick={() => useUi.getState().setRenamingEdge(edgeId)}>
          <Pencil size={16} />
        </IconButton>
        <IconButton label="Swap direction" onClick={() => useDiagram.getState().updateEdge(edgeId, { from: edge.to, to: edge.from })}>
          <ArrowLeftRight size={16} />
        </IconButton>
        {hasManualRoute && (
          <IconButton label="Reset route to automatic" onClick={() => useDiagram.getState().setEdgeLayout(edgeId, null)}>
            <RotateCcw size={16} />
          </IconButton>
        )}
        <IconButton label="Delete connection" shortcut="Del" onClick={() => requestRemoval([], [edgeId])}>
          <Trash2 size={16} />
        </IconButton>
      </div>
    )
  }

  if (selectedNodes.length === 1 && selectedEdges.length === 0) {
    const nodeId = selectedNodes[0]!
    const node = model.nodes.find((candidate) => candidate.id === nodeId)
    if (!node || !isGroup(node) || node.locked || blocksInside(model, nodeId) === 0) return null
    return (
      <div className="selection-bar" role="toolbar" aria-label="Group actions">
        <button type="button" className="selection-bar__pill" onClick={() => useDiagram.getState().edit((current) => fitGroupToContents(current, nodeId))}>
          <Shrink size={14} aria-hidden="true" />
          Fit to contents
        </button>
      </div>
    )
  }

  // Locked blocks stay where they are, so there have to be enough others to work with.
  const movable = model.nodes.filter((node) => selectedNodes.includes(node.id) && !node.locked).length
  if (selectedNodes.length < 2) return null

  return (
    <div className="selection-bar" role="toolbar" aria-label="Align and distribute">
      {ALIGNMENTS.map(({ how, label, Icon }) => (
        <IconButton key={how} label={label} disabled={movable < 2} onClick={() => useDiagram.getState().alignBlocks(selectedNodes, how)}>
          <Icon size={16} />
        </IconButton>
      ))}
      <span className="selection-bar__divider" />
      {SPREADS.map(({ how, label, Icon }) => (
        <IconButton
          key={how}
          label={movable < 3 ? `${label} (needs three or more blocks)` : label}
          disabled={movable < 3}
          onClick={() => useDiagram.getState().distributeBlocks(selectedNodes, how)}
        >
          <Icon size={16} />
        </IconButton>
      ))}
      <span className="selection-bar__divider" />
      <IconButton label="Put what is selected in a new group" shortcut="Ctrl/Cmd+G" onClick={() => useDiagram.getState().group(selectedNodes)}>
        <Group size={16} />
      </IconButton>
      <span className="selection-bar__divider" />
      {/* A busy area becomes one group that opens a diagram of its own, where its blocks keep their places. */}
      <IconButton label="Move what is selected to a new diagram. A group that opens it takes its place here." onClick={() => useUi.getState().setDetail({ kind: 'move', blocks: selectedNodes })}>
        <SquareStack size={16} />
      </IconButton>
      <span className="selection-bar__divider" />
      {/* Laying what is selected out along their connections (spec 09): the sheet says what will move before anything does. */}
      <IconButton label="Tidy what is selected. The sheet says what will move before anything does." onClick={() => useUi.getState().setTidying(true)}>
        <WandSparkles size={16} />
      </IconButton>
    </div>
  )
}
