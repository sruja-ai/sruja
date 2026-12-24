import { Activity, BookCheck, BookOpen, CircleExclamationPoint, FileCode2, FolderGit2, Lock, MessageCircle, StickyNote } from 'lucide-react'
import { Handle, Position, useConnection } from '@xyflow/react'
import type { NodeProps } from '@xyflow/react'
import { useMemo } from 'react'
import type { FocusEvent, MouseEvent, PointerEvent } from 'react'
import type { CSSProperties } from 'react'
import { aboutLinks, plainAboutOf, resolveAbout } from '../../model/about.ts'
import type { AboutLinkKey } from '../../model/about.ts'
import { blockHeight, blockLines, wordsHeight } from '../../model/blockText.ts'
import type { BlockLines } from '../../model/blockText.ts'
import { DEFAULT_SIZE } from '../../model/defaults.ts'
import { blockSummary } from '../../model/summary.ts'
import { iconOf, isKindOf, paletteEntry } from '../../packs/resolve.ts'
import { useDiagram } from '../../state/store.ts'
import { useUi } from '../../state/ui.ts'
import { BlockIcon } from '../icons.tsx'
import { pressBadge } from '../focus.ts'
import type { BlockFlowNode } from '../toFlow.ts'
import { BlockOutline } from './BlockOutline.tsx'
import { OpensMarker } from './OpensMarker.tsx'
import { ResizeGesture } from './ResizeGesture.tsx'
import { useDiagrams, useHasInside } from '../../state/diagrams.ts'
import { openFromMarker } from '../../state/playback.ts'
import { RenameBox } from './RenameBox.tsx'
import { useHeightFollow } from './useHeightFollow.ts'

/**
 * One block on the canvas. It reads itself from the diagram store, so the canvas only ever
 * shows what is in the model.
 */
export function BlockNode({ id, selected, data }: NodeProps<BlockFlowNode>) {
  const node = useDiagram((state) => state.model.nodes.find((candidate) => candidate.id === id))
  const openId = useDiagrams((state) => state.id)
  // The store is asked only for pieces it holds; the About card is worked out beside the render, and
  // only when they move. A selector that computed it handed React a fresh object on every read, which
  // never settles (the whole-branch review caught the crash).
  const nodes = useDiagram((state) => state.model.nodes)
  const diagramAbout = useDiagram((state) => state.model.about)
  const about = useMemo(() => plainAboutOf(resolveAbout(nodes, diagramAbout, id)), [nodes, diagramAbout, id])
  const hasInside = useHasInside(openId, id)
  // How many comments were left beside this block, for the mark that says they are there.
  // How many comments were left beside this block, for the mark that says they are there.
  const comments = useDiagram((state) => (state.model.comments ?? []).filter((comment) => comment.target === id).length)
  const packs = useDiagram((state) => state.packs)
  const width = useDiagram((state) => state.model.layout[id]?.w ?? DEFAULT_SIZE.w)
  const height = useDiagram((state) => state.model.layout[id]?.h)
  const connection = useConnection()
  // Renaming is asked for from anywhere: a double-click here, or Enter with the block selected.
  const renaming = useUi((state) => state.renaming === id)
  const viewOnly = useUi((state) => state.viewOnly)
  // Whether the questions of the badge are listed beside it just now.
  const listed = useUi((state) => state.questionTip?.target === id)
  const toolLinkFrom = useUi((state) => state.linkFrom)
  // The block a link is being drawn from: by dragging from its dot, or with the connect tool.
  const linkSource: string | null = connection.inProgress ? (connection.fromNode?.id ?? null) : toolLinkFrom

  // The words are broken into lines here, so that the block can be made tall enough for all of them.
  const shape = data.shape ?? 'card'
  const summary = useMemo(() => (node ? blockSummary(packs, node.type, node.props, node.evidence) : ''), [packs, node])
  const lines = useMemo(() => (node ? blockLines(node.name, summary, width, shape) : NO_LINES), [node, summary, width, shape])
  const words = useMemo(
    // The font may be wider than the estimate. Whatever the browser wrapped onto a line of its own is given room too.
    () => (measured: number) => blockHeight(lines, shape, node?.locked) + Math.max(0, measured - wordsHeight(lines)),
    [lines, shape, node?.locked],
  )
  const text = useHeightFollow<HTMLSpanElement>(id, lines, words, height, renaming)

  if (!node) return null

  // A type no active pack defines is drawn as a plain block with a warning, so a file never stops loading.
  const entry = paletteEntry(packs, node.type)
  const questions = data.questions
  const box = { w: width, h: height ?? DEFAULT_SIZE.h }
  const shaped = shape !== 'card'
  // While a link is being drawn, every other block accepts it; the one under the pointer lights up fully.
  const acceptsLink = linkSource !== id
  const underPointer = connection.inProgress && connection.toNode?.id === id && acceptsLink

  // A press on the dot that is not a drag starts no link (the canvas library waits for movement),
  // so the dot opens the search box itself. The new block lands beside this one, joined to it.
  const keepOwnDoublePress = (event: MouseEvent<HTMLElement>) => {
    event.stopPropagation()
  }

  const openQuickAdd = (event: MouseEvent<HTMLElement>) => {
    // The block under the dot must not also take the click.
    event.stopPropagation()
    const { right, top } = event.currentTarget.getBoundingClientRect()
    useUi.getState().setQuickAdd({ x: right, y: top, query: '', connectFrom: id })
  }

  // The questions of the badge are listed beside it while the pointer rests on it or the keys hold it.
  // Touch fires pointerenter on tap right before click opens Review, so ignore touch hover here (Safari/iOS).
  const restOn = (event: FocusEvent<HTMLElement> | PointerEvent<HTMLElement>) => {
    if ('pointerType' in event && event.pointerType === 'touch') return
    useUi.getState().restOnBadge(id, event.currentTarget)
  }

  // A second press opens the diagram the block opens, by the one road the marker takes; a block
  // that opens nothing is named, in edit mode, and never by making a child. A name being typed
  // keeps its keys.
  const doublePress = () => {
    if (renaming) return
    if (hasInside) openFromMarker(id)
    else if (!viewOnly) useUi.getState().setRenaming(id)
  }

  return (
    <div
      onDoubleClick={doublePress}
      className={[
        'block',
        shaped && `block--shaped block--${shape}`,
        selected && 'is-selected',
        !entry && 'block--unknown',
        isKindOf(packs, node.type, 'externalSystem') && 'block--external',
        node.locked && 'block--locked',
        acceptsLink && 'block--can-receive',
        linkSource === id && 'block--link-from',
      ]
        .filter(Boolean)
        .join(' ')}
      style={{ '--block': entry?.colour ?? 'var(--ink-400)' } as CSSProperties}
      // A line that ends in an ellipsis, because it is far too long for the block, is given whole on hover.
      title={summary || undefined}
    >
      {shaped && <BlockOutline shape={shape} {...box} />}
      <ResizeGesture id={id} visible={selected && !node.locked && !viewOnly} minWidth={140} minHeight={52} />

      {/* The whole block accepts a link. It sits underneath everything else. */}
      {acceptsLink && (
        <Handle type="target" position={Position.Left} className={underPointer ? 'block__target connectingto' : 'block__target'} isConnectableStart={false} />
      )}

      <span className="block__icon">
        <BlockIcon icon={iconOf(packs, node.type)} />
      </span>

      <span className="block__text" ref={text}>
        {renaming ? (
          <RenameBox id={id} name={node.name} label="Block name" />
        ) : (
          <span className="block__name">
            {lines.name.map((line, at) => (
              <span key={at} className="block__line">
                {line}
              </span>
            ))}
          </span>
        )}
        {lines.summary.length > 0 && (
          <span className="block__summary">
            {lines.summary.map((line, at) => (
              <span key={at} className="block__line">
                {line}
              </span>
            ))}
          </span>
        )}
      </span>

      {/* The mark of another diagram this block opens hangs on the bottom edge, clear of the question count that keeps the top corner. It takes no room from the words. */}
      {(node.opens !== undefined || hasInside || (node.views ?? []).length > 0) && <OpensMarker id={id} corner reaches={data.reaches} />}
      {node.locked && (
        <span className="block__lock" title="Locked. It stays put when blocks are moved; unlock it from its menu.">
          <Lock size={10} aria-hidden="true" />
        </span>
      )}
      {/* Notes written on the block in its properties are invisible on the canvas otherwise. The mark says there are some, and shows them while the pointer rests on it. */}
      {node.notes && (
        <span className="block__note" title={node.notes}>
          <StickyNote size={10} aria-hidden="true" />
          <span className="visually-hidden">Has notes</span>
        </span>
      )}
      {/* Words left beside the block are read in its properties. The mark says they are there, and how many. */}
      {comments > 0 && (
        <span className="block__comments" title={`${comments} comment${comments === 1 ? '' : 's'}. Open its properties to read them.`}>
          <MessageCircle size={10} aria-hidden="true" />
          <span className="visually-hidden">{`${comments} comment${comments === 1 ? '' : 's'}. Open its properties to read them.`}</span>
        </span>
      )}
      {/* The count of questions is a button: a press takes it to the review, and while the pointer rests on it or the keys hold it, its questions are listed beside it (QuestionTip.tsx). */}
      {questions && (
        <button
          type="button"
          onDoubleClick={(event) => {
            // The badge's own second press is the badge's: it must not open the diagram the block opens.
            event.stopPropagation()
          }}
          className={`block__badge nodrag is-${questions.severity}`}
          aria-label={`${questions.count} open ${questions.count === 1 ? 'question' : 'questions'}. Show them in the review.`}
          aria-describedby={listed ? 'question-tip' : undefined}
          // Nothing said in the browser's own way, and not the block's own words either: the list beside it says it.
          title=""
          onClick={(event) => {
            // The block under the badge must not also take the click.
            event.stopPropagation()
            // A click made by the keys has no clicks behind it, and the focus then follows to the first card.
            pressBadge({ node: id }, event.detail === 0)
          }}
          onPointerEnter={restOn}
          onPointerLeave={() => useUi.getState().leaveBadge(id)}
          onFocus={restOn}
          onBlur={() => useUi.getState().leaveBadge(id)}
          // Enter and Space are for the button alone. The canvas library would have the block around it act on them too.
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') event.stopPropagation()
            // Escape puts the list of its questions away, and goes on to do what Escape does elsewhere.
            if (event.key === 'Escape') useUi.getState().leaveBadge(id)
          }}
        >
          {questions.count}
        </button>
      )}
      {!entry && (
        <span className="block__badge block__badge--unknown" title={`No active pack defines the type "${node.type}". It is drawn as a plain block.`}>
          <CircleExclamationPoint size={12} aria-hidden="true" />
        </span>
      )}

      {/* Ownership and operational links shown on hover when set — the block's own, or what it
          inherits from its groups and the diagram (roadmap #166). */}
      {(about.owner || aboutLinks(about).length > 0) && (
        <div className="block__about nodrag nopan" role="group" aria-label="About this block">
          {about.owner && <span className="block__about-owner">{about.owner}</span>}
          {aboutLinks(about).length > 0 && (
            <span className="block__about-links">
              {aboutLinks(about).map((link) => (
                <a
                  key={link.key}
                  className="block__about-link"
                  href={link.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${link.label} (opens in a new tab)`}
                  title={link.label}
                  onClick={(event) => event.stopPropagation()}
                >
                  <AboutLinkIcon kind={link.key} />
                </a>
              ))}
            </span>
          )}
        </div>
      )}

      {/* Drag from this dot to draw a link. Letting go on empty canvas adds a block there, joined to this one;
          clicking it adds one beside this block. Hidden while one is being drawn, so it does not get in the way. */}
      {!connection.inProgress && (
        <Handle
          type="source"
          position={Position.Right}
          className="block__connect"
          isConnectableEnd={false}
          title="Drag to a block to join the two. Let go on empty canvas, or click, to add a block."
          onClick={openQuickAdd}
          onDoubleClick={keepOwnDoublePress}
        />
      )}
    </div>
  )
}

const NO_LINES: BlockLines = { name: [], summary: [] }

function AboutLinkIcon({ kind }: { kind: AboutLinkKey }) {
  switch (kind) {
    case 'repository':
      return <FolderGit2 size={12} aria-hidden="true" />
    case 'docs':
      return <BookOpen size={12} aria-hidden="true" />
    case 'api':
      return <FileCode2 size={12} aria-hidden="true" />
    case 'dashboard':
      return <Activity size={12} aria-hidden="true" />
    case 'runbook':
      return <BookCheck size={12} aria-hidden="true" />
  }
}
