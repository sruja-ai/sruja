import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
  Group,
  SquareStack,
  WandSparkles,
} from 'lucide-react'
import { useT } from '../i18n/useT.ts'
import type { LucideIcon } from 'lucide-react'
import type { Align, Spread } from '../model/arrange.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { IconButton } from '../panels/IconButton.tsx'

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

/** Sits at the bottom of the canvas while several blocks are selected, to line them up, space them out and put them in a group. */
export function SelectionBar() {
  const selected = useUi((state) => state.selected.nodes)
  const viewOnly = useUi((state) => state.viewOnly)
  const model = useDiagram((state) => state.model)
  // Locked blocks stay where they are, so there have to be enough others to work with.
  const movable = model.nodes.filter((node) => selected.includes(node.id) && !node.locked).length
  // The diagram is only looked at: nothing is rearranged.
  const t = useT()
  const showingProperties = useUi(state => state.panelOpen && state.tab === 'properties')
  const busy = useUi(state => state.quickAdd || state.renaming || state.comparisonShown || state.selected.edges.length)
  if (viewOnly) return null
  if (selected.length === 1 && !showingProperties && !busy && model.nodes.some(node => node.id === selected[0] && node.type === 'unclassified')) {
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
  if (selected.length < 2) return null

  return (
    <div className="selection-bar" role="toolbar" aria-label="Align and distribute">
      {ALIGNMENTS.map(({ how, label, Icon }) => (
        <IconButton key={how} label={label} disabled={movable < 2} onClick={() => useDiagram.getState().alignBlocks(selected, how)}>
          <Icon size={16} />
        </IconButton>
      ))}
      <span className="selection-bar__divider" />
      {SPREADS.map(({ how, label, Icon }) => (
        <IconButton
          key={how}
          label={movable < 3 ? `${label} (needs three or more blocks)` : label}
          disabled={movable < 3}
          onClick={() => useDiagram.getState().distributeBlocks(selected, how)}
        >
          <Icon size={16} />
        </IconButton>
      ))}
      <span className="selection-bar__divider" />
      <IconButton label="Put what is selected in a new group" shortcut="Ctrl/Cmd+G" onClick={() => useDiagram.getState().group(selected)}>
        <Group size={16} />
      </IconButton>
      <span className="selection-bar__divider" />
      {/* A busy area becomes one group that opens a diagram of its own, where its blocks keep their places. */}
      <IconButton label="Move what is selected to a new diagram. A group that opens it takes its place here." onClick={() => useUi.getState().setDetail({ kind: 'move', blocks: selected })}>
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
