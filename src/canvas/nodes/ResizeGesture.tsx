import { NodeResizer } from '@xyflow/react'
import { useDiagram } from '../../state/store.ts'

/**
 * The resize frame a node shows while it is selected: one drag is one gesture, and the size is
 * written into the drawing where the drag ends. The node types differ only in when the frame
 * shows and how small the node may go.
 */
export function ResizeGesture({ id, visible, minWidth, minHeight }: { id: string; visible: boolean; minWidth: number; minHeight: number }) {
  return (
    <NodeResizer
      isVisible={visible}
      minWidth={minWidth}
      minHeight={minHeight}
      lineClassName="block__resize-line"
      handleClassName="block__resize-handle"
      onResizeStart={() => useDiagram.getState().beginGesture()}
      onResizeEnd={(_event, params) => {
        useDiagram.getState().gestureResize(id, { w: params.width, h: params.height })
        useDiagram.getState().endGesture()
      }}
    />
  )
}
