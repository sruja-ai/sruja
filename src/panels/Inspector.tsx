import { ArrowRight, ArrowUpDown, CircleExclamationPoint, ExternalLink, Lock, LockOpen, MoreHorizontal, Trash, Ungroup } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import { useReactFlow } from '@xyflow/react'
import { BlockIcon } from '../canvas/icons.tsx'
import { revealTarget } from '../canvas/focus.ts'
import { requestRemoval } from '../canvas/remove.ts'
import { ABOUT_FIELDS, safeHref } from '../model/about.ts'
import { formatChecked, isCheckedStale } from '../model/checked.ts'
import { describeConnection, interactionOf } from '../model/connections.ts'
import { DEFAULT_INTERACTION } from '../model/connections.ts'
import { sortedLayers } from '../model/layers.ts'
import { DIAGRAM_LEVELS, LEVEL_LABEL } from '../model/levels.ts'
import type { DiagramLevel } from '../model/levels.ts'
import { blocksInside, GROUP_KINDS, GROUP_KIND_LABEL, groupKind, isGroup, joinsLikeBlock } from '../model/groups.ts'
import { isNote } from '../model/notes.ts'
import { DEFAULT_LINE, LINE_STYLES, lineOf } from '../model/lines.ts'
import type { DiagramSummary } from '../io/storage.ts'
import type { BlockAbout, JsonValue, LineStyle, ModelNode, Props } from '../model/types.ts'
import { defaultsOfEdge, defaultsOfNode, fieldsOfEdge, fieldsOfNode, sectionKeyOf, sectionsOfEdge, sectionsOfNode } from '../packs/properties.ts'
import { iconOf, paletteEntry, typeLabel } from '../packs/resolve.ts'
import type { PropField } from '../packs/types.ts'
import { diagramsWithLive, useDiagrams, useDiagramsKept } from '../state/diagrams.ts'
import { childOfBlock, descendantIds } from '../io/systems.ts'
import { factsOf } from '../io/systemMap.ts'
import { packRegistry } from '../packs/registry.ts'
import { openSearchHit } from '../state/playback.ts'
import { isStandIn } from '../model/standIn.ts'
import { appearsIn } from '../io/systemSearch.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { FoldingSection, FormSection, PropertyField, TextAreaField, TextField } from './fields.tsx'
import { OpenQuestions } from './OpenQuestions.tsx'
import { CommentsSection } from './CommentsSection.tsx'
import type { FieldState } from './fields.tsx'
import { ChallengePanel } from './ChallengePanel.tsx'
import { useChallengeProgress } from './challengeProgress.ts'
import { Findings } from './Findings.tsx'
import { FlowsPanel } from './FlowsPanel.tsx'
import { LayersPanel } from './LayersPanel.tsx'
import { PacksPanel } from './PacksPanel.tsx'
import { IconButton } from './IconButton.tsx'
import { selectionTitle } from './selection.ts'
import { commonValue, isSet, sharedFields } from './shared.ts'

/** The right-hand panel: the properties of what is selected, the challenge, the review questions, the layers and the scenarios. */
export function Inspector({ insideMenuShown = false }: { insideMenuShown?: boolean } = {}) {
  const open = useUi((state) => state.panelOpen)
  const tab = useUi((state) => state.tab)
  const openQuestions = useDiagram((state) => state.findings.length)
  const progress = useChallengeProgress()

  if (!open) return null

  // A Challenge tab that is not drawn cannot be the one the panel is labelled by or shows as open: the review stands in for it.
  const shown = tab === 'challenge' && !progress ? 'review' : tab

  // The review stands first: it is the app's reason to exist. The layers live in the diagram's own
  // page, with nothing selected, where they belong to the drawing rather than to a thing on it.
  const rest: { id: 'challenge' | 'properties' | 'review' | 'flows'; label: string; badge?: number }[] = [
    { id: 'review', label: 'Review', badge: openQuestions },
    { id: 'properties', label: 'Properties' },
    { id: 'flows', label: 'Flows' },
  ]
  const tabs = progress ? [{ id: 'challenge' as const, label: 'Challenge', badge: progress.states.filter((state) => !state.met).length }, ...rest] : rest

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const index = tabs.findIndex((item) => item.id === shown)
    if (index < 0) return
    let next = index
    if (event.key === 'ArrowRight') next = (index + 1) % tabs.length
    else if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = tabs.length - 1
    else return
    event.preventDefault()
    const target = tabs[next]!
    useUi.getState().setTab(target.id)
    document.getElementById(`tab-${target.id}`)?.focus()
  }

  return (
    <aside className="inspector" aria-label="Details">
      <div className="tabs quiet-scroll" role="tablist" aria-label="Details sections" onKeyDown={onKeyDown}>
        {tabs.map((item) => (
          <button
            key={item.id}
            id={`tab-${item.id}`}
            type="button"
            role="tab"
            aria-selected={shown === item.id}
            aria-controls="inspector-panel"
            tabIndex={shown === item.id ? 0 : -1}
            className={shown === item.id ? 'tab is-active' : 'tab'}
            onClick={() => useUi.getState().setTab(item.id)}
          >
            {item.label}
            {item.badge !== undefined && item.badge > 0 && <span className="tab__badge">{item.badge}</span>}
          </button>
        ))}
      </div>
      <div id="inspector-panel" className="inspector__body quiet-scroll" role="tabpanel" aria-labelledby={`tab-${shown}`}>
        {shown === 'challenge' ? (
          <ChallengePanel />
        ) : shown === 'review' ? (
          <Findings />
        ) : shown === 'flows' ? (
          <FlowsPanel />
        ) : (
          <Properties insideMenuShown={insideMenuShown} />
        )}
      </div>
    </aside>
  )
}

function Properties({ insideMenuShown = false }: { insideMenuShown?: boolean } = {}) {
  const { nodes, edges } = useUi((state) => state.selected)

  const [onlyBlock] = nodes
  const [onlyLink] = edges
  // Each form starts afresh when another thing is selected, so nothing typed for one lands on the next.
  if (onlyBlock && nodes.length === 1 && edges.length === 0) {
    const thing = useDiagram.getState().model.nodes.find((node) => node.id === onlyBlock)
    return thing && isNote(thing) ? <NoteForm key={onlyBlock} id={onlyBlock} /> : <BlockForm key={onlyBlock} id={onlyBlock} insideMenuShown={insideMenuShown} />
  }
  if (onlyLink && edges.length === 1 && nodes.length === 0) return <LinkForm key={onlyLink} id={onlyLink} />
  if (nodes.length + edges.length > 1) return <SharedForm nodes={nodes} edges={edges} />
  return <DiagramPage />
}

/**
 * The diagram's own page, with nothing selected: its name, the packs it runs with, its layers, who
 * checked it, and the level it is drawn at. The layers fold away where there are none, and both the
 * blocks panel's foot and the review's head are links here, at the packs.
 */
function DiagramPage() {
  const name = useDiagrams((state) => state.name)
  const hasLayers = useDiagram((state) => (state.model.layers?.length ?? 0) > 0)

  return (
    <div className="empty-state">
      <p className="empty-state__line">Nothing selected. Select a block or a connection to see and change its properties.</p>
      <TextField label="Name" value={name} onChange={(name) => void useDiagrams.getState().rename(name)} />
      <FormSection title="Packs">
        <PacksPanel />
      </FormSection>
      <FoldingSection title="Layers" defaultOpen={hasLayers}>
        <LayersPanel />
      </FoldingSection>
      <CheckedForm />
      <LevelForm />
    </div>
  )
}

/** Shows when the diagram was last checked and lets anyone mark it as checked today (spec 19, N.5). */
function CheckedForm() {
  const checked = useDiagram((state) => state.model.checked)
  const author = useUi((state) => state.author)
  const [who, setWho] = useState(author)
  const stale = isCheckedStale(checked)

  const mark = () => {
    const name = who.trim() || author.trim() || 'Someone'
    if (who.trim() !== '') useUi.getState().setAuthor(who.trim())
    useDiagram.getState().markChecked(name)
  }

  return (
    <div className="field empty-state__field">
      <span className="field__label">Last checked</span>
      <p className={stale ? 'form__notice is-warning' : 'form__notice'}>
        {checked ? formatChecked(checked) : 'Not marked as checked yet.'}
        {stale ? ' (over 90 days ago)' : ''}
      </p>
      <div className="form__checked-row">
        <input
          id="diagram-checked-by"
          className="text-input"
          aria-label="Your name for marking as checked"
          placeholder="Your name"
          value={who}
          onChange={(event) => setWho(event.target.value)}
        />
        <button type="button" className="button" onClick={mark}>
          Mark as checked
        </button>
      </div>
    </div>
  )
}

/**
 * The level the diagram is drawn at, from C4 (spec 12). Set with nothing selected: it is about the
 * whole drawing, and is written in the file with it and shown beside its name.
 */
function LevelForm() {
  const level = useDiagram((state) => state.model.level)
  const { setLevel } = useDiagram.getState()

  return (
    <label className="field empty-state__field">
      <span className="field__label">Level of the diagram</span>
      <select
        id="diagram-level"
        className="text-input"
        value={level ?? ''}
        onChange={(event) => setLevel(event.target.value === '' ? undefined : (event.target.value as DiagramLevel))}
      >
        <option value="">None of them</option>
        {DIAGRAM_LEVELS.map((one) => (
          <option key={one} value={one}>
            {LEVEL_LABEL[one]}
          </option>
        ))}
      </select>
      <span className="field__hint">From C4: the system among what is around it, the containers that make it up, or the parts inside one container.</span>
    </label>
  )
}

/** Several things selected: the properties they all have can be changed for every one of them at once. */
function SharedForm({ nodes, edges }: { nodes: readonly string[]; edges: readonly string[] }) {
  const model = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)

  const chosen = [
    ...model.nodes
      .filter((node) => nodes.includes(node.id))
      .map((node) => ({ props: node.props, fields: fieldsOfNode(packs, node.type), defaults: defaultsOfNode(packs, node.type) })),
    ...model.edges.filter((edge) => edges.includes(edge.id)).map((edge) => ({ props: edge.props, fields: fieldsOfEdge(packs), defaults: defaultsOfEdge(packs) })),
  ]
  const fields = sharedFields(chosen.map((item) => item.fields))
  const { setProperties } = useDiagram.getState()

  // An empty text or a cleared number means the property is not set, so it is taken away rather than stored as "" or null.
  const set = (key: string, value: JsonValue) => {
    const cleared = value === '' || value === null
    setProperties(nodes, edges, cleared ? {} : { [key]: value }, cleared ? [key] : [])
  }

  return (
    <form className="form" onSubmit={(event) => event.preventDefault()}>
      <header className="form__header">
        <div className="form__heading">
          <h2 className="form__kind form__kind--title">{selectionTitle(nodes.length, edges.length)}</h2>
          <span className="form__id">A change is made to all of them.</span>
        </div>
      </header>

      {fields.length === 0 ? (
        <p className="form__notice">These have no properties in common.</p>
      ) : (
        <FormSection title="Shared properties">
          {fields.map((field) => {
            const common = commonValue(chosen.map((item) => item.props[field.key] ?? item.defaults[field.key]))
            const changed = chosen.map((item) => isSet(item.props[field.key], item.defaults[field.key]))
            const state: FieldState = {
              mixed: common.mixed,
              automatic: !common.mixed && chosen.every((item) => item.defaults[field.key] !== undefined) && !changed.some(Boolean),
              onReset: changed.some(Boolean) ? () => setProperties(nodes, edges, {}, [field.key]) : undefined,
            }
            return <PropertyField key={field.key} field={field} value={common.mixed ? undefined : common.value} onChange={(value) => set(field.key, value)} state={state} />
          })}
        </FormSection>
      )}

      <DeleteButton label="Delete selection" onDelete={() => requestRemoval(nodes, edges)} />
    </form>
  )
}

function BlockForm({ id, insideMenuShown = false }: { id: string; insideMenuShown?: boolean }) {
  const node = useDiagram((state) => state.model.nodes.find((candidate) => candidate.id === id))
  const packs = useDiagram((state) => state.packs)
  const inside = useDiagram((state) => blocksInside(state.model, id))
  const storedLayers = useDiagram((state) => state.model.layers)
  const listing = useDiagrams((state) => state.listing)
  const openId = useDiagrams((state) => state.id)
  if (!node) return null

  const entry = paletteEntry(packs, node.type)
  const layerList = sortedLayers(storedLayers ?? [])
  const defaults = defaultsOfNode(packs, node.type)
  const { updateBlock, ungroup, setLayer } = useDiagram.getState()
  const group = isGroup(node)
  // A group is shown in the colour of its kind, as it is on the canvas.
  const colour = group ? `var(--group-${groupKind(node)})` : (entry?.colour ?? 'var(--ink-400)')

  // An empty text or a cleared number means the property is not set, so it is taken away rather than stored as "" or null.
  const set = (key: string, value: JsonValue) => {
    const cleared = value === '' || value === null
    updateBlock(id, cleared ? { removeProps: [key] } : { props: { [key]: value } })
  }

  // A property left at its default is marked as such, and one that was changed can go back to it.
  const stateOf = (key: string): FieldState => ({
    automatic: defaults[key] !== undefined && !isSet(node.props[key], defaults[key]),
    onReset: isSet(node.props[key], defaults[key]) ? () => updateBlock(id, { removeProps: [key] }) : undefined,
  })

  return (
    <form className="form" onSubmit={(event) => event.preventDefault()}>
      <header className="form__header">
        <span className="form__icon" style={{ '--block': colour } as CSSProperties}>
          <BlockIcon icon={iconOf(packs, node.type)} />
        </span>
        <div className="form__heading">
          <span className="form__kind">{group && groupKind(node) !== 'generic' ? `${typeLabel(packs, node.type)} · ${GROUP_KIND_LABEL[groupKind(node)]}` : typeLabel(packs, node.type)}</span>
          <span className="form__id">{node.id}</span>
        </div>
        <span className="form__lock">
          <IconButton
            label={node.locked ? `Unlock this ${group ? 'group' : 'block'}` : `Lock this ${group ? 'group' : 'block'} in place`}
            pressed={node.locked === true}
            onClick={() => updateBlock(id, { locked: !node.locked })}
          >
            {node.locked ? <Lock size={16} /> : <LockOpen size={16} />}
          </IconButton>
        </span>
      </header>

      {!entry && (
        <p className="form__notice is-warning" role="status">
          <CircleExclamationPoint size={14} aria-hidden="true" />
          No active pack defines the type "{node.type}", so this block is shown as a plain one. Switch its pack on under Packs to edit what it is.
        </p>
      )}

      {/* The page of the provider's own documentation that names this service, for a check of what the block says (spec 13). */}
      {entry?.docs !== undefined && !group && (
        <a className="form__docs" href={entry.docs} target="_blank" rel="noopener noreferrer">
          On the provider’s documentation
          <ExternalLink size={12} aria-hidden="true" />
          <span className="visually-hidden">(opens in a new tab)</span>
        </a>
      )}

      <TextField label="Name" value={node.name} onChange={(name) => updateBlock(id, { name })} />
      <OpenQuestions targetId={id} />
      <TextAreaField
        label="Notes"
        value={node.notes ?? ''}
        placeholder="Decisions, owners, anything a reviewer should know."
        onChange={(notes) => updateBlock(id, { notes })}
      />

      {(layerList.length > 0 || node.layer !== undefined) && (
        <label className="field">
          <span className="field__label">Layer</span>
          <select id="block-layer" className="text-input" value={node.layer ?? ''} onChange={(event) => setLayer(id, event.target.value === '' ? null : event.target.value)}>
            <option value="">In no layer</option>
            {layerList.map((layer) => (
              <option key={layer.id} value={layer.id}>
                {layer.name}
              </option>
            ))}
            {/* A layer the diagram does not define is kept in the file, and said to be unknown here. */}
            {node.layer !== undefined && !layerList.some((layer) => layer.id === node.layer) && <option value={node.layer}>{node.layer} (not a layer in this diagram)</option>}
          </select>
          <span className="field__hint">A band is drawn behind the blocks of each layer. The Layers tab adds and orders them.</span>
        </label>
      )}

      {/* The settings of the block's kind come first: a question points at them, and the links and
          the ownership below are filled in once, when the drawing is settled (spec 19, N.5). */}
      {sectionsOfNode(packs, node.type).map((section) => (
        <FormSection key={sectionKeyOf(section)} title={section.title}>
          {section.fields.map((field) => (
            <PropertyField
              key={field.key}
              field={field}
              value={node.props[field.key] ?? defaults[field.key]}
              onChange={(value: JsonValue) => set(field.key, value)}
              state={stateOf(field.key)}
            />
          ))}
          {section.notice && <p className="form__notice">{section.notice}</p>}
        </FormSection>
      ))}

      {group && (
        <FormSection title="Group">
          <PropertyField field={KIND_FIELD} value={groupKind(node)} onChange={(value: JsonValue) => updateBlock(id, { props: { kind: String(value) } })} />
          <p className="form__notice">
            {inside === 0 ? 'Nothing sits inside yet.' : inside === 1 ? 'One block sits inside.' : `${inside} blocks sit inside.`} Drag blocks onto the group to add them, or off it
            to take them out.
          </p>
          {inside > 0 && (
            <button type="button" className="button" onClick={() => ungroup([id])}>
              <Ungroup size={14} aria-hidden="true" />
              Take the group away, keep the blocks
            </button>
          )}
        </FormSection>
      )}

      <InsideSection id={id} standIn={isStandIn(node)} listing={listing} current={openId} thing={group ? 'group' : 'block'} menuShown={insideMenuShown} />
      <AppearsIn blockId={id} diagramId={openId} />
      <AboutSection id={id} about={node.about} />

      <CommentsSection target={id} about={id} />

      <DeleteButton label={group ? 'Delete group' : 'Delete block'} onDelete={() => requestRemoval([id], [])} />
    </form>
  )
}

/**
 * A note on its own. Its words are its text, over as many lines as it takes; the same words are
 * written on the canvas itself. Nothing else is asked of it: it is in no layer, opens no other
 * diagram, and has no property of a pack's.
 */
function NoteForm({ id }: { id: string }) {
  const node = useDiagram((state) => state.model.nodes.find((candidate) => candidate.id === id))
  const packs = useDiagram((state) => state.packs)
  if (!node) return null
  const colour = paletteEntry(packs, node.type)?.colour ?? 'var(--ink-400)'
  const { updateBlock } = useDiagram.getState()

  return (
    <form className="form" onSubmit={(event) => event.preventDefault()}>
      <header className="form__header">
        <span className="form__icon" style={{ '--block': colour } as CSSProperties}>
          <BlockIcon icon={iconOf(packs, node.type)} />
        </span>
        <div className="form__heading">
          <span className="form__kind">{typeLabel(packs, node.type)}</span>
          <span className="form__id">{node.id}</span>
        </div>
        <span className="form__lock">
          <IconButton label={node.locked ? 'Unlock this note' : 'Lock this note in place'} pressed={node.locked === true} onClick={() => updateBlock(id, { locked: !node.locked })}>
            {node.locked ? <Lock size={16} /> : <LockOpen size={16} />}
          </IconButton>
        </span>
      </header>

      <TextAreaField
        label="Text"
        value={node.name}
        placeholder="A question for the review, a decision, a caveat, who owns a part."
        hint="Enter starts a new line. The same words are written on the canvas, and can be changed there too."
        onChange={(text) => updateBlock(id, { name: text })}
      />
      <p className="form__notice">A note stands beside the diagram. Nothing joins to it, and the rules ask nothing about it.</p>

      <DeleteButton label="Delete note" onDelete={() => requestRemoval([id], [])} />
    </form>
  )
}

function LinkForm({ id }: { id: string }) {
  const edge = useDiagram((state) => state.model.edges.find((candidate) => candidate.id === id))
  const model = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const flow = useReactFlow()
  if (!edge) return null

  // What a connection does is read from what is stored, or from the call type a file written earlier has. Left at that, it is shown as a default.
  const defaults: Props = { ...defaultsOfEdge(packs), interaction: DEFAULT_INTERACTION }
  const { updateConnection, updateEdge } = useDiagram.getState()
  const nameOf = (blockId: string) => model.nodes.find((node) => node.id === blockId)?.name ?? blockId
  const shown = (key: string) => (key === 'interaction' ? interactionOf(edge) : (edge.props[key] ?? defaults[key]))

  // Two blocks with the same name are told apart by their ids.
  const named = new Map<string, number>()
  for (const node of model.nodes) named.set(node.name, (named.get(node.name) ?? 0) + 1)
  const shownAs = (node: ModelNode) => ((named.get(node.name) ?? 0) > 1 ? `${node.name} (${node.id})` : node.name)
  // A connection cannot join a block to itself, so the block at the other end is not offered, and neither is anything that cannot be joined, such as a note.
  const others = (not: string) => model.nodes.filter((node) => node.id !== not && joinsLikeBlock(node))

  const set = (key: string, value: JsonValue) => {
    const cleared = value === '' || value === null
    updateConnection(id, cleared ? {} : { [key]: value }, cleared ? [key] : [])
  }
  const stateOf = (key: string): FieldState => ({
    automatic: defaults[key] !== undefined && !isSet(edge.props[key], defaults[key]),
    onReset: isSet(edge.props[key], defaults[key]) ? () => updateConnection(id, {}, [key]) : undefined,
  })
  const sentence = describeConnection(edge, nameOf(edge.from), nameOf(edge.to))

  return (
    <form className="form" onSubmit={(event) => event.preventDefault()}>
      <header className="form__header">
        <span className="form__icon form__icon--link" style={{ '--block': 'var(--accent)' } as CSSProperties}>
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
            <path d="M3.5 9h11M11 5.5 14.5 9 11 12.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <div className="form__heading">
          <span className="form__kind">Connection</span>
          <button type="button" className="form__id form__id--button" onClick={() => revealTarget(id, flow, model)}>
            {nameOf(edge.from)} → {nameOf(edge.to)}
          </button>
        </div>
      </header>

      <OpenQuestions targetId={id} />
      <FormSection title="Joins">
        <div className="link-ends">
          <label className="field">
            <span className="field__label">From</span>
            <select id="connection-from" className="text-input" value={edge.from} onChange={(event) => updateEdge(id, { from: event.target.value })}>
              {others(edge.to).map((node) => (
                <option key={node.id} value={node.id}>
                  {shownAs(node)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field__label">To</span>
            <select id="connection-to" className="text-input" value={edge.to} onChange={(event) => updateEdge(id, { to: event.target.value })}>
              {others(edge.from).map((node) => (
                <option key={node.id} value={node.id}>
                  {shownAs(node)}
                </option>
              ))}
            </select>
          </label>
          <span className="link-ends__swap">
            <IconButton label="Swap the two ends" onClick={() => updateEdge(id, { from: edge.to, to: edge.from })}>
              <ArrowUpDown size={16} />
            </IconButton>
          </span>
        </div>
        {/* There is no one rule for which way an arrow points, so the connection says what it means, in a sentence. */}
        <p className="form__notice">{sentence}.</p>
      </FormSection>

      {sectionsOfEdge(packs, edge, model).map((section) => (
        <FormSection key={sectionKeyOf(section)} title={section.title}>
          {section.fields.map((field) => (
            <PropertyField
              key={field.key}
              field={field}
              value={shown(field.key)}
              onChange={(value: JsonValue) => set(field.key, value)}
              state={stateOf(field.key)}
            />
          ))}
          {section.notice && <p className="form__notice">{section.notice}</p>}
        </FormSection>
      ))}

      <CommentsSection target={edge.id} about={edge.id} />

      <FormSection title="Appearance">
        <PropertyField
          field={LINE_FIELD}
          value={lineOf(edge)}
          // The usual way of drawing is left out of the file, so choosing it takes the key away again.
          onChange={(value) => updateEdge(id, { line: value === DEFAULT_LINE ? null : (value as LineStyle) })}
          state={{ automatic: edge.line === undefined, onReset: edge.line !== undefined && edge.line !== DEFAULT_LINE ? () => updateEdge(id, { line: null }) : undefined }}
        />
        <PropertyField field={LABEL_FIELD} value={edge.label ?? ''} onChange={(value) => updateEdge(id, { label: String(value) })} />
      </FormSection>

      <DeleteButton label="Delete connection" onDelete={() => requestRemoval([], [id])} />
    </form>
  )
}

/**
 * Every diagram where this block is drawn (spec 19, N.3): the original, and every stand-in that
 * follows it. Each is a link that opens that diagram with the block chosen.
 */
function AppearsIn({ blockId, diagramId }: { blockId: string; diagramId: string }) {
  const model = useDiagram((state) => state.model)
  const name = useDiagrams((state) => state.name)
  const kept = useDiagramsKept()
  const where = useMemo(
    () => appearsIn(diagramsWithLive(diagramId, model, kept, name), { diagramId, blockId }),
    [diagramId, blockId, model, name, kept],
  )
  if (where.length <= 1) return null
  return (
    <FormSection title="Appears in">
      <ul className="appears-in">
        {where.map((hit) => (
          <li key={`${hit.diagramId}:${hit.blockId}`}>
            <button type="button" className="link-button" onClick={() => void openSearchHit(hit)}>
              {hit.diagramName}
              {hit.level !== undefined ? ` · ${hit.level}` : ''}
              {hit.kind === 'stand-in' ? ' · stand-in' : ''}
            </button>
          </li>
        ))}
      </ul>
    </FormSection>
  )
}

/** Ownership and operational links on a block (spec 19, N.5). Empty fields store nothing. */
function AboutSection({ id, about }: { id: string; about: BlockAbout | undefined }) {
  const { updateBlock } = useDiagram.getState()

  return (
    <FoldingSection title="About" defaultOpen={about !== undefined && Object.values(about).some((one) => one !== '')}>
      {ABOUT_FIELDS.map((field) => {
        const value = about?.[field.key] ?? ''
        const href = field.kind === 'url' ? safeHref(value) : null
        return (
          <div key={field.key} className="form__about-field">
            <TextField
              label={field.label}
              value={value}
              placeholder={field.placeholder}
              onChange={(next) => updateBlock(id, { about: { [field.key]: next } })}
            />
            {href && (
              <a
                className="icon-button form__about-link"
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Open ${field.label} in a new tab`}
                title={`Open ${field.label}`}
              >
                <ExternalLink size={14} aria-hidden="true" />
              </a>
            )}
          </div>
        )
      })}
    </FoldingSection>
  )
}

/**
 * The inside of a block: the one diagram it expands, named, with its open questions and the ways in —
 * and, when there is none yet, the word of that and the same way in, which makes one. The old
 * dropdown of every diagram in the browser is gone: a child comes only from Zoom in (the change,
 * creating and linking).
 */
function InsideSection({
  id,
  standIn,
  listing,
  current,
  thing,
  menuShown = false,
}: {
  id: string
  standIn: boolean
  listing: readonly DiagramSummary[]
  current: string
  thing: 'block' | 'group'
  /** Drawn with the overflow open, for the pages and the tests that cannot press. */
  menuShown?: boolean
}) {
  const [menu, setMenu] = useState(false)
  // What the block opens is what is the inside of it; a stand-in opens the diagram it is drawn in full in.
  const kept = useDiagramsKept()
  const inside = useMemo(() => childOfBlock(current, id, kept), [current, id, kept])
  const opens = standIn ? nodeOpensOf(id) : inside?.id
  const target = opens === undefined ? undefined : listing.find((diagram) => diagram.id === opens)

  if (standIn) {
    return (
      <FormSection title="Inside this block">
        {target && (
          <>
            <p className="form__notice">A stand-in for the {thing} drawn in full in “{target.name}”. Questions are asked about it there, not here.</p>
            <button type="button" className="button" onClick={() => void useDiagrams.getState().openFrom(id)}>
              Open “{target.name}”
            </button>
          </>
        )}
      </FormSection>
    )
  }

  // The questions the inside holds right now: the live drawing, not the last save.
  const count =
    inside === undefined
      ? 0
      : factsOf(
          diagramsWithLive(useDiagrams.getState().id, useDiagram.getState().model, kept).find((diagram) => diagram.id === inside.id) ?? inside,
          (model) => packRegistry.activeFor(model.packs).packs,
          false,
        ).questions

  return (
    <FormSection title="Inside this block">
      {inside === undefined ? (
        <p className="inside__empty">Nothing inside yet</p>
      ) : (
        <div className="inside__row">
          <button type="button" className="inside__link" aria-label={`Open ${inside.name}`} onClick={() => void useDiagrams.getState().openFrom(id)}>
            {inside.name}
          </button>
          {count > 0 && (
            <span className="inside__count">
              {count} open question{count === 1 ? '' : 's'}
            </span>
          )}
          <button
            type="button"
            className="inside__more"
            aria-label="Actions for the inside diagram"
            aria-haspopup="menu"
            aria-expanded={menu}
            onClick={() => setMenu(!menu)}
          >
            <MoreHorizontal size={14} aria-hidden="true" />
          </button>
          {(menu || menuShown) && (
            <div className="inside__menu" role="menu" aria-label="Actions for the inside diagram">
              <button
                type="button"
                role="menuitem"
                className="inside__menu-item"
                onClick={() => {
                  setMenu(false)
                  // The ask says how many go: the inside and every diagram beneath it.
                  useUi.getState().setDeleting({ kind: 'diagram', diagramId: inside.id, name: inside.name, diagrams: 1 + descendantIds(inside.id, kept).length })
                }}
              >
                Remove inside diagram
              </button>
            </div>
          )}
        </div>
      )}
      <button type="button" className="button" onClick={() => void useDiagrams.getState().zoomIn(id)}>
        <ArrowRight size={14} aria-hidden="true" />
        Zoom in →
      </button>
    </FormSection>
  )
}

/** The opens field a block kept from before systems, read from the diagram on show. */
function nodeOpensOf(id: string): string | undefined {
  return useDiagram.getState().model.nodes.find((candidate) => candidate.id === id)?.opens
}

/** The line of a connection, as a property the inspector can edit. These are the app's, not a pack's. */
const LINE_FIELD: PropField = { key: 'line', label: 'Line', type: 'enum', options: LINE_STYLES, hint: 'How the line runs between the two blocks.' }
const LABEL_FIELD: PropField = { key: 'label', label: 'Label', type: 'text', hint: 'A few words on the connection, such as what it carries.' }
/** The kind of a group, as a property the inspector can edit. The app's, not a pack's. */
const KIND_FIELD: PropField = {
  key: 'kind',
  label: 'Kind',
  type: 'enum',
  options: GROUP_KINDS.map((kind) => ({ value: kind, label: GROUP_KIND_LABEL[kind] })),
  hint: 'What the group stands for. Each kind has its own colour and line.',
}

function DeleteButton({ label, onDelete }: { label: string; onDelete: () => void }) {
  return (
    <button type="button" className="delete-button" onClick={onDelete}>
      <Trash size={14} />
      {label}
    </button>
  )
}
