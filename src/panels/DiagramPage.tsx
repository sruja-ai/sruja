import { Suspense, useState } from 'react'
import { reviewStampOf } from '../io/reviewDelta.ts'
import { ABOUT_FIELDS } from '../model/about.ts'
import { formatChecked, isCheckedStale } from '../model/checked.ts'
import { DIAGRAM_LEVELS, LEVEL_LABEL } from '../model/levels.ts'
import type { DiagramLevel } from '../model/levels.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { ABOUT_DEFAULTS_ID } from './sectionIds.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { PacksPanel } from './PacksPanel.tsx'
import { ConcernsSection } from './ConcernsSection.tsx'
import { DecisionsSection } from './DecisionsSection.tsx'
import { ExternalLinksSection } from './ExternalLinksSection.tsx'
import { ResponsibilitiesSection } from './ResponsibilitiesSection.tsx'
import { ReviewChanges } from './ReviewChanges.tsx'
import { lazyPart } from './lazyPart.ts'
import { FoldingSection } from './FoldingSection.tsx'
import { FormSection, TextField } from './fields.tsx'

const LayersPanel = lazyPart(() => import('./LayersPanel.tsx').then(({ LayersPanel }) => ({ default: LayersPanel })))

/**
 * The diagram's own page, with nothing selected: its name, the packs it runs with, its layers, who
 * checked it, and the level it is drawn at. The layers fold away where there are none, and both the
 * blocks panel's foot and the review's head are links here, at the packs.
 */
export function DiagramPage() {
  const name = useDiagrams((state) => state.name)
  const openId = useDiagrams((state) => state.id)
  const hasLayers = useDiagram((state) => (state.model.layers?.length ?? 0) > 0)

  return (
    <div className="empty-state">
      <p className="empty-state__line">Nothing selected. Select a block or a connection to see and change its properties.</p>
      <TextField label="Name" value={name} onChange={(name) => void useDiagrams.getState().rename(name)} />
      <FormSection title="Packs">
        <PacksPanel />
      </FormSection>
      <FoldingSection title="Layers" defaultOpen={hasLayers}>
        <Suspense fallback={<p role="status">Loading layers…</p>}>
          <LayersPanel />
        </Suspense>
      </FoldingSection>
      <CheckedForm />
      <ReviewChanges />
      <LevelForm />
      <AboutDefaults />
      <ResponsibilitiesSection key={`responsible:${openId}`} />
      <ConcernsSection key={'concerns-' + openId} block={null} />
      <DecisionsSection target="diagram" />
      <ExternalLinksSection key={openId} target={{ kind: 'diagram' }} />
    </div>
  )
}

/**
 * The diagram's About defaults (roadmap #166): what a block that names nothing inherits, after the
 * groups it sits inside. A field emptied is taken away; nothing is copied into the blocks.
 */
function AboutDefaults() {
  const about = useDiagram((state) => state.model.about)
  const { setDiagramAbout } = useDiagram.getState()

  return (
    <FoldingSection id={ABOUT_DEFAULTS_ID} title="About defaults" defaultOpen={about !== undefined}>
      <p className="form__notice">What every block in this diagram inherits when nothing nearer — its group, or the block itself — says it. Blocks never store what they inherit.</p>
      {ABOUT_FIELDS.map((field) => (
        <TextField
          key={field.key}
          label={`${field.label} default`}
          value={about?.[field.key] ?? ''}
          placeholder={field.placeholder}
          onChange={(next) => setDiagramAbout({ [field.key]: next })}
        />
      ))}
    </FoldingSection>
  )
}

/** Shows when the diagram was last checked and lets anyone mark it as checked today (spec 19, N.5). */
function CheckedForm() {
  const checked = reviewStampOf(useDiagram((state) => state.model))
  const author = useUi((state) => state.author)
  const [who, setWho] = useState(author)
  const stale = isCheckedStale(checked)

  const mark = () => {
    const name = who.trim() || author.trim() || 'Someone'
    if (who.trim() !== '') useUi.getState().setAuthor(who.trim())
    useDiagram.getState().markChecked(name)
  }

  return (
    <div className="field">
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
    <label className="field">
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
