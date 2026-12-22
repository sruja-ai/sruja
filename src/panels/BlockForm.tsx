import { ArrowRight, CircleExclamationPoint, ExternalLink, Lock, LockOpen, MoreHorizontal, Ungroup, Waypoints } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import { BlockIcon } from '../canvas/icons.tsx'
import { requestRemoval } from '../canvas/remove.ts'
import { ABOUT_FIELDS, resolveAbout, safeHref } from '../model/about.ts'
import { sortedLayers } from '../model/layers.ts'
import { blocksInside, GROUP_KINDS, GROUP_KIND_LABEL, groupKind, isGroup } from '../model/groups.ts'
import { isStandIn } from '../model/standIn.ts'
import type { DiagramSummary } from '../io/storage.ts'
import type { BlockAbout, JsonValue } from '../model/types.ts'
import { defaultsOfNode, sectionKeyOf, sectionsOfNode } from '../packs/properties.ts'
import { iconOf, paletteEntry, typeLabel } from '../packs/resolve.ts'
import type { PropField } from '../packs/types.ts'
import { diagramsWithLive, useDiagrams, useDiagramsKept } from '../state/diagrams.ts'
import { childOfBlock, descendantIds } from '../io/systems.ts'
import { factsOf } from '../io/systemMap.ts'
import { packRegistry } from '../packs/appRegistry.ts'
import { appearsIn } from '../io/systemSearch.ts'
import { openSearchHit } from '../state/playback.ts'
import { BackToReviewSkip, ReviewBlockName, ReviewReturn } from './ReviewNavigation.tsx'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { FoldingSection, FormSection, PropertyField, TextAreaField, TextField } from './fields.tsx'
import { ChangeBlockType } from './ChangeBlockType.tsx'
import { EvidenceLine } from './EvidenceLine.tsx'
import { OpenQuestions } from './OpenQuestions.tsx'
import { DecisionsSection } from './DecisionsSection.tsx'
import { CommentsSection } from './CommentsSection.tsx'
import type { FieldState } from './fields.tsx'
import { IconButton } from './IconButton.tsx'
import { DeleteButton } from './DeleteButton.tsx'
import { isSet } from './shared.ts'

export function BlockForm({ id, insideMenuShown = false }: { id: string; insideMenuShown?: boolean }) {
  const reviewField = useUi(state => state.reviewField)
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
  const { updateBlock, ungroup, setLayer, confirmEvidence } = useDiagram.getState()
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
      {/* A finding opened these properties: the way back to it stands at the top, over the fields as they scroll. */}
      {reviewField !== undefined && <ReviewReturn />}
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
      {node.evidence?.type && (
        <div className="field-with-evidence">
          <span className="field__label">Block type</span>
          <EvidenceLine entry={node.evidence.type} what="the block type" onConfirm={() => confirmEvidence(id, 'type')} />
        </div>
      )}
      <ChangeBlockType key={id} node={node} />

      {!entry && (
        <p className="form__notice is-warning" role="status">
          <CircleExclamationPoint size={14} aria-hidden="true" />
          No active pack defines the type "{node.type}", so this block is shown as a plain one. Switch its pack on under Packs to edit what it is.
        </p>
      )}

      {/* The block's own origin, under '' : what was guessed about the block itself, such as its kind from an outline. */}
      {node.evidence?.[''] && <EvidenceLine entry={node.evidence['']} what="the block itself" onConfirm={() => confirmEvidence(id, '')} />}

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
      {/* Change impact (roadmap #170): who depends on this block, and what it leans on, with the path behind each answer. */}
      <button type="button" className="button" onClick={() => useUi.getState().setImpact({ diagramId: openId, blockId: id })}>
        <Waypoints size={14} aria-hidden="true" />
        Show impact
      </button>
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
          {section.fields.map((field) => {
            const evidence = node.evidence?.[field.key]
            return (
              <div key={field.key} className="field-with-evidence" data-review-field={reviewField === field.key || undefined}>
                {reviewField === field.key && <ReviewBlockName name={node.name || node.id} />}
                <PropertyField
                  field={field}
                  value={node.props[field.key] ?? defaults[field.key]}
                  onChange={(value: JsonValue) => set(field.key, value)}
                  state={stateOf(field.key)}
                />
                {reviewField === field.key && <BackToReviewSkip />}
                {evidence && <EvidenceLine entry={evidence} what={field.label} onConfirm={() => confirmEvidence(id, field.key)} />}
              </div>
            )
          })}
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
      <DecisionsSection target={id} />

      <CommentsSection target={id} about={id} />

      <DeleteButton label={group ? 'Delete group' : 'Delete block'} onDelete={() => requestRemoval([id], [])} />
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

/** Ownership and operational links on a block (spec 19, N.5). Empty fields store nothing. A field the
    block names nothing for shows what it inherits — its parent groups' value, then the diagram's
    defaults (roadmap #166) — and typing one is the override; clearing it restores the inheritance. */
function AboutSection({ id, about }: { id: string; about: BlockAbout | undefined }) {
  const nodes = useDiagram((state) => state.model.nodes)
  const diagramAbout = useDiagram((state) => state.model.about)
  const { updateBlock } = useDiagram.getState()
  const resolved = resolveAbout(nodes, diagramAbout, id)
  // The section stands open when the block holds a value of its own, or inherits one worth seeing:
  // showing what a block inherits and where it comes from is the point of the section (roadmap #166).
  const inherits = Object.values(resolved).some((one) => one !== undefined && one.source.kind !== 'block')

  return (
    <FoldingSection title="About" defaultOpen={(about !== undefined && Object.values(about).some((one) => one !== '')) || inherits}>
      {ABOUT_FIELDS.map((field) => {
        const value = about?.[field.key] ?? ''
        const inherited = resolved[field.key]
        const shown = inherited && inherited.source.kind !== 'block' ? inherited : undefined
        const href = field.kind === 'url' ? safeHref(value) : null
        return (
          <div key={field.key} className="form__about-field">
            <TextField
              label={field.label}
              value={value}
              placeholder={field.placeholder}
              onChange={(next) => updateBlock(id, { about: { [field.key]: next } })}
            />
            {shown && (
              <p className="form__about-inherited">
                Inherited from {shown.source.kind === 'group' ? `“${shown.source.name}”` : 'the diagram'}: {shown.value}
              </p>
            )}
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

/** The kind of a group, as a property the inspector can edit. The app's, not a pack's. */
const KIND_FIELD: PropField = {
  key: 'kind',
  label: 'Kind',
  type: 'enum',
  options: GROUP_KINDS.map((kind) => ({ value: kind, label: GROUP_KIND_LABEL[kind] })),
  hint: 'What the group stands for. Each kind has its own colour and line.',
}
