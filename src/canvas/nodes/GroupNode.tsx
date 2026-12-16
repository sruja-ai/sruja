import { Lock } from 'lucide-react'
import { Handle, NodeResizer, Position, useConnection } from '@xyflow/react'
import type { NodeProps } from '@xyflow/react'
import { useMemo } from 'react'
import type { MouseEvent } from 'react'
import { GROUP_SIZE } from '../../model/defaults.ts'
import { blocksInside, GROUP_KIND_LABEL, GROUP_NAME_SIZE, groupKind, joinsLikeBlock } from '../../model/groups.ts'
import { wrapText } from '../../model/text.ts'
import { openFromMarker } from '../../state/playback.ts'
import { useDiagram } from '../../state/store.ts'
import { useUi } from '../../state/ui.ts'
import type { GroupFlowNode } from '../toFlow.ts'
import { OpensMarker } from './OpensMarker.tsx'
import { useDiagrams, useHasInside } from '../../state/diagrams.ts'
import { RenameBox } from './RenameBox.tsx'

/**
 * One group on the canvas: a tinted frame that holds other blocks and moves with them. Its name
 * sits inside its top edge. It is drawn behind the blocks inside it, and lights up while a block
 * is dragged over it.
 *
 * One that opens another diagram stands for blocks drawn in full there, such as the blocks moved
 * out to a diagram of their own. It is then joined like a block: the connections that reached those
 * blocks reach it, and it has the same dot for drawing a link out of it.
 */
export function GroupNode({ id, selected }: NodeProps<GroupFlowNode>) {
  const node = useDiagram((state) => state.model.nodes.find((candidate) => candidate.id === id))
  const inside = useDiagram((state) => blocksInside(state.model, id))
  const width = useDiagram((state) => state.model.layout[id]?.w ?? GROUP_SIZE.w)
  // Renaming is asked for from anywhere: a double-click here, or Enter with the group selected.
  const renaming = useUi((state) => state.renaming === id)
  const viewOnly = useUi((state) => state.viewOnly)
  // Whether the group opens another diagram, as a block can (the marker below says so).
  const openId = useDiagrams((state) => state.id)
  const hasInside = useHasInside(openId, id)
  // A second press opens the diagram the group opens, by the one road the marker takes; a group that
  // opens nothing is named, in edit mode, and a name being typed keeps its keys.
  const doublePress = () => {
    if (renaming) return
    if (hasInside) openFromMarker(id)
    else if (!viewOnly) useUi.getState().setRenaming(id)
  }
  // The group a block being dragged will land in.
  const over = useUi((state) => state.groupOver === id)
  const connection = useConnection()

  // The name takes at most two lines, in the room left of the count, of the badge that says what the group is, and of the mark of another diagram.
  const room = node?.opens === undefined ? 124 : 144
  const name = useMemo(() => (node ? wrapText(node.name, GROUP_NAME_SIZE, Math.max(60, width - room), 2) : []), [node, width, room])

  if (!node) return null
  const kind = groupKind(node)
  // A group that opens another diagram is joined like a block, and lights up under a link being drawn, as a block does.
  const joined = joinsLikeBlock(node)
  const underPointer = connection.inProgress && connection.toNode?.id === id && connection.fromNode?.id !== id

  // A press on the dot that is not a drag starts no link, as with a block: the dot opens the search box instead.
  const openQuickAdd = (event: MouseEvent<HTMLElement>) => {
    event.stopPropagation()
    const { right, top } = event.currentTarget.getBoundingClientRect()
    useUi.getState().setQuickAdd({ x: right, y: top, query: '', connectFrom: id })
  }

  return (
    <div
      onDoubleClick={doublePress}
      className={['group', `group--${kind}`, selected && 'is-selected', over && 'is-over', node.locked && 'is-locked'].filter(Boolean).join(' ')}
      title={over ? 'Let go to put the block inside this group.' : undefined}
    >
      {/* The whole group accepts a link. It sits underneath everything else. */}
      {joined && <Handle type="target" position={Position.Left} className={underPointer ? 'block__target connectingto' : 'block__target'} isConnectableStart={false} />}
      <NodeResizer
        isVisible={selected && !node.locked && !viewOnly}
        minWidth={180}
        minHeight={72}
        lineClassName="block__resize-line"
        handleClassName="block__resize-handle"
        onResizeStart={() => useDiagram.getState().beginGesture()}
        onResizeEnd={(_event, params) => {
          useDiagram.getState().gestureResize(id, { w: params.width, h: params.height })
          useDiagram.getState().endGesture()
        }}
      />

      <div className="group__title">
        {renaming ? (
          <RenameBox id={id} name={node.name} label="Group name" />
        ) : (
          <span className="group__name">
            {name.map((line, at) => (
              <span key={at} className="block__line">
                {line}
              </span>
            ))}
          </span>
        )}
        <span className="group__kind">{GROUP_KIND_LABEL[kind]}</span>
        {/* A group can open another diagram, as a block can: the mark sits with what says what the group is. */}
        <GroupInsideMarker id={id} />
        {node.locked && <Lock size={10} aria-hidden="true" aria-label="Locked" />}
      </div>
      {inside > 0 && (
        <span className="group__count">
          {inside} {inside === 1 ? 'block' : 'blocks'}
        </span>
      )}

      {/* Drag from this dot to draw a link out of the group, as out of a block. Hidden while one is being drawn, so it does not get in the way. */}
      {joined && !connection.inProgress && (
        <Handle
          type="source"
          position={Position.Right}
          className="block__connect"
          isConnectableEnd={false}
          title="Drag to a block to join the two. Let go on empty canvas, or click, to add a block."
          onClick={openQuickAdd}
        />
      )}
    </div>
  )
}

/** The marker of a group that has a diagram inside it, mounted only when there is one to open. */
function GroupInsideMarker({ id }: { id: string }) {
  const node = useDiagram((state) => state.model.nodes.find((candidate) => candidate.id === id))
  const openId = useDiagrams((state) => state.id)
  const hasInside = useHasInside(openId, id)
  if (node?.opens === undefined && !hasInside) return null
  return <OpensMarker id={id} />
}
