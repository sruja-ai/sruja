import { useEffect, useRef, useState } from 'react'
import { BlockIcon } from '../canvas/icons.tsx'
import { mermaidKinds } from '../model/fromMermaid.ts'
import { INTERACTIONS, interactionOf, type Interaction } from '../model/connections.ts'
import { outlineKinds, systemFromOutline, type OutlineInteractions } from '../model/fromOutline.ts'
import { core } from '../packs/core/manifest.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'
import { afterPause, holdsSentence, submitDescribed, withKindAt } from './describeKinds.ts'
import type { DescribeSource } from './describeKinds.ts'
import { movedIndex, TAB_ARROWS } from './movedIndex.ts'

/**
 * A system described in words, as a starter drawing (story 1): an outline where each deeper line is
 * the thing its line hands its work to, or a flowchart pasted in Mermaid's words, whose boxes become
 * blocks and whose arrows become connections. Nothing is drawn at once: the kinds guessed from the
 * words are shown by the first press, one dropdown each, so they can be changed while it is still only
 * words, and Draw it draws what was confirmed. The tidy lays it out, and the review asks what the drawing is
 * missing.
 */

/** How the outline is invited to be written, with a starter in it. */
const STARTER = ['Load balancer', '  Orders API', '    Orders DB', '    Session cache', '    Order events', '      Email provider'].join('\n')

/** How the flowchart is invited to be pasted, with a starter in it. */
const MERMAID_STARTER = ['flowchart LR', '  app[Mobile app]', '  gate[API gateway]', '  app --> gate', '  api[Orders API]', '  gate --> api', '  db[Orders DB]', '  api --> db'].join('\n')

/** What to write in each tab. The deployed file tab says its own beside the button that chooses the file. */
const HINTS = {
  outline: 'Write one thing a line, and put what it hands its work to on a deeper line. The type of each is guessed from its name and shown before anything is drawn.',
  mermaid: 'Paste a flowchart. Its boxes become blocks and its arrows connections. The type of each is guessed from its name and shown before anything is drawn.',
}

/** The ways to describe a system, one tab each. */
const SOURCE_TABS: readonly { source: DescribeSource; label: string }[] = [
  { source: 'outline', label: 'Outline' },
  { source: 'mermaid', label: 'Paste Mermaid' },
  { source: 'deployed', label: 'From deployed file' },
]

/** The kinds a thing can be said to be: the core's own, without the annotations. */
const KINDS = core.palette.filter((entry) => !entry.baseOnly && entry.type !== 'note' && entry.type !== 'group')

/** The mark that shows how deep a line sits, said once for each step. */
const KIND_MARK = '· '

/** The example put in the box by one press when a line reads as a sentence: the first three lines of the starter. */
const EXAMPLE_LINES = STARTER.split('\n').slice(0, 3)
const EXAMPLE = EXAMPLE_LINES.join('\n')

/** Said while a line of the outline reads as a sentence. It is read after a pause in typing, so it is not said again on each key. */
const SENTENCE_SAID = 'One line reads like a sentence. Write one thing on each line.'

/** Said while the example is in the box. What was typed is kept in the sheet, and is not kept when the sheet is closed. */
const EXAMPLE_SAID = 'The example is in the box. Your own text is kept in this sheet until you put it back.'

export function DescribeSheet() {
  const open = useUi((state) => state.describing)
  if (!open) return null
  return <DescribeForm />
}

/** One thing of the system, its kind beside it, and every kind to change it to. */
export function DescribePreview({
  lines,
  overrides,
  onKind,
  outline = true,
}: {
  lines: { name: string; kind: string; depth: number }[]
  overrides: readonly string[]
  onKind: (at: number, kind: string) => void
  outline?: boolean
}) {
  return (
    <ul className="describe__kinds">
      {lines.map((line, at) => {
        const kind = overrides[at] || line.kind
        const said = KINDS.find((one) => one.type === kind)
        const guess = KINDS.find((one) => one.type === line.kind)?.label ?? line.kind
        return (
          <li key={at} className="describe__kind">
            <span className="describe__kind-name">
              {KIND_MARK.repeat(line.depth)}
              {line.name}
            </span>
            {said && <BlockIcon icon={said.icon} />}
            <select
              id={`describe-kind-${at}`}
              className="describe__kind-select"
              aria-label={`Kind of ${line.name}`}
              value={outline ? (overrides[at] ?? '') : kind}
              onChange={(event) => onKind(at, event.target.value)}
            >
              {outline && <option value="">{guess} (guessed)</option>}
              {KINDS.filter((one) => outline || one.type !== 'unclassified').map((one) => (
                <option key={one.type} value={one.type}>
                  {one.type === 'unclassified' ? 'Decide later' : one.label}
                </option>
              ))}
            </select>
          </li>
        )
      })}
    </ul>
  )
}

export function OutlineConnections({ outline, overrides, interactions, onChange }: {
  outline: string
  overrides: readonly string[]
  interactions: OutlineInteractions
  onChange: (at: number, interaction: Interaction) => void
}) {
  const preview = systemFromOutline(outline, [core], overrides, interactions)
  if (!preview.ok || !preview.model.edges.length) return null
  const nodes = new Map(preview.model.nodes.map((node, at) => [node.id, { name: node.name, at }]))
  return (
    <section aria-label="Proposed connections">
      <p className="dialog__text">Check the proposed connections. Choose Unspecified if you haven’t decided how two blocks interact.</p>
      <ul className="describe__kinds">
        {preview.model.edges.map((edge) => {
          const from = nodes.get(edge.from)!
          const to = nodes.get(edge.to)!
          return (
            <li key={to.at} className="describe__kind">
              <span className="describe__kind-name">{from.name} → {to.name}</span>
              <select
                id={`describe-interaction-${to.at}`}
                className="describe__kind-select"
                aria-label={`Interaction from ${from.name} to ${to.name}`}
                value={interactionOf(edge)}
                onChange={(event) => onChange(to.at, event.target.value as Interaction)}
              >
                {INTERACTIONS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
              </select>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function DescribeForm() {
  const [source, setSource] = useState<DescribeSource>('outline')
  // Two texts and which of them the box shows: the person's own words, and the example with whatever was changed in it.
  // Each keeps the words it was last given, and nothing is written when the other is put in the box.
  const [own, setOwn] = useState(STARTER)
  const [example, setExample] = useState<string | null>(null)
  const [side, setSide] = useState<'own' | 'example'>('own')
  // The text the hint was last read from: after a pause in typing or after the box is left, or at once when the other text is put in it.
  const [judged, setJudged] = useState(STARTER)
  const [pause] = useState(() => afterPause(setJudged))
  // Nothing is read while a pointer is down, wherever it is pressed: the hint moves what stands under it, and a press
  // begun inside the pause would be lost.
  useEffect(() => {
    const down = () => pause.hold()
    const up = () => pause.release()
    document.addEventListener('pointerdown', down, true)
    document.addEventListener('pointerup', up, true)
    document.addEventListener('pointercancel', up, true)
    return () => {
      document.removeEventListener('pointerdown', down, true)
      document.removeEventListener('pointerup', up, true)
      document.removeEventListener('pointercancel', up, true)
    }
  }, [pause])
  const [mermaid, setMermaid] = useState(MERMAID_STARTER)
  const [deployedText, setDeployedText] = useState('')
  const [deployedFile, setDeployedFile] = useState('')
  const deployedInput = useRef<HTMLInputElement>(null)
  const [name, setName] = useState('Described system')
  const [overrides, setOverrides] = useState<string[]>([])
  const [interactions, setInteractions] = useState<OutlineInteractions>({})
  const [checking, setChecking] = useState(false)
  const [trouble, setTrouble] = useState<string | null>(null)
  const [working, setWorking] = useState(false)

  const outline = side === 'example' && example !== null ? example : own
  const text = source === 'outline' ? outline : source === 'mermaid' ? mermaid : deployedText
  const lines = source === 'outline' ? outlineKinds(outline) : source === 'mermaid' ? mermaidKinds(mermaid) : []

  // The kinds were shown for the words as they were; the words have changed, so they are asked for again.
  const forget = () => {
    setChecking(false)
    setOverrides([])
    setInteractions({})
    setTrouble(null)
  }

  const write = (text: string) => {
    if (source === 'outline') {
      if (side === 'own') setOwn(text)
      else setExample(text)
      pause.typed(text)
    } else setMermaid(text)
    forget()
  }

  const swap = () => {
    const next = side === 'own' ? 'example' : 'own'
    const shown = next === 'example' ? (example ?? EXAMPLE) : own
    setSide(next)
    if (next === 'example') setExample(shown)
    forget()
    pause.now(shown)
  }

  const take = (source: DescribeSource) => {
    setSource(source)
    forget()
  }

  // A sentence is not taken apart, which would guess wrong: it is said so, and the form is shown to be put in its place.
  const sentence = source === 'outline' && holdsSentence(judged)
  const said = sentence ? SENTENCE_SAID : source === 'outline' && side === 'example' ? EXAMPLE_SAID : ''
  // The press that puts the other text in the box. The example is offered while a sentence is in the box, and whenever it was used before.
  const other = source !== 'outline' ? null : side === 'own' ? (sentence || example !== null ? 'Use the example' : null) : 'Put back your text'

  // The first press shows the types where there are any to show, and the button says so.
  const showsFirst = !checking && lines.length > 0
  const press = source === 'outline' ? 'Show types and connections' : 'Show types'

  const draw = async () => {
    // The first press shows what was guessed; the second draws what was confirmed. With nothing guessed there is nothing to
    // confirm, so what the drawing says about the text is said at once.
    if (showsFirst) {
      setChecking(true)
      return
    }
    setWorking(true)
    try {
      const done = await submitDescribed(source, outline, mermaid, deployedText, deployedFile, overrides, name, interactions)
      if (!done) setWorking(false)
    } catch (caught) {
      setTrouble(caught instanceof Error ? caught.message : String(caught))
      setWorking(false)
    }
  }

  return (
    <Dialog title="Describe your system" onClose={() => useUi.getState().setDescribing(false)}>
      <div className="describe">
        <div className="describe__name">
          <label className="describe__name-label" htmlFor="describe-name">
            Name
          </label>
          <input
            id="describe-name"
            className="text-input"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div className="describe__tabs" role="tablist" aria-label="What the system is said in">
          {SOURCE_TABS.map((tab, index) => (
            <button
              key={tab.source}
              type="button"
              role="tab"
              id={`describe-tab-${tab.source}`}
              aria-selected={source === tab.source}
              aria-controls="describe-tab-panel"
              tabIndex={source === tab.source ? 0 : -1}
              className={`describe__tab${source === tab.source ? ' is-chosen' : ''}`}
              onClick={() => take(tab.source)}
              onKeyDown={(event) => {
                const next = movedIndex(event.key, index, SOURCE_TABS.length, TAB_ARROWS)
                if (next === undefined) return
                event.preventDefault()
                const target = SOURCE_TABS[next]!.source
                take(target)
                document.getElementById(`describe-tab-${target}`)?.focus()
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <div className="describe__panel" role="tabpanel" id="describe-tab-panel" aria-labelledby={`describe-tab-${source}`}>
          {source !== 'deployed' && <p className="dialog__text">{HINTS[source]}</p>}
          {source === 'outline' ? (
            <textarea
              name="outline"
              className="text-input text-area describe__outline"
              rows={9}
              aria-label="Your system, one thing a line"
              value={outline}
              onChange={(event) => write(event.target.value)}
              onBlur={() => pause.typed(outline)}
            />
          ) : source === 'mermaid' ? (
            <textarea
              name="mermaid"
              className="text-input text-area describe__outline"
              rows={9}
              aria-label="Your flowchart, in Mermaid's words"
              value={mermaid}
              onChange={(event) => write(event.target.value)}
            />
          ) : (
            <div className="describe__file">
              <p className="dialog__text">
                Choose a <code>docker-compose.yml</code>, Kubernetes manifest, or <code>terraform show -json</code> file. It is read in this browser and nothing is uploaded.
              </p>
              <input
                ref={deployedInput}
                id="describe-deployed-file"
                type="file"
                accept=".yml,.yaml,.json"
                className="visually-hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  if (!file) return
                  void file.text().then((content) => {
                    setDeployedFile(file.name)
                    setDeployedText(content)
                    setTrouble(null)
                    if (name === 'Described system') setName(file.name.replace(/\.[^.]+$/, ''))
                  })
                  event.target.value = ''
                }}
              />
              <button type="button" className="button" onClick={() => deployedInput.current?.click()}>
                {deployedFile ? `Chosen: ${deployedFile} (change…)` : 'Choose deployed file…'}
              </button>
            </div>
          )}
          {source === 'outline' && (
            <>
              {/*
                The line is always here and empty when it has nothing to say: a status that arrives with its words
                already in it is not said by every screen reader.
              */}
              <p className={said ? 'form__notice' : 'visually-hidden'} role="status">{said}</p>
              {other && (
                <div className="describe__example">
                  {sentence && (
                    <ul className="describe__kinds" aria-label="Example outline">
                      {EXAMPLE_LINES.map((name, at) => (
                        <li key={name} className="describe__kind">
                          <span className="describe__kind-name">{KIND_MARK.repeat(at)}{name.trimStart()}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <button type="button" className="button" onClick={swap}>{other}</button>
                </div>
              )}
            </>
          )}
        </div>
        {checking && (
          <DescribePreview
            lines={lines}
            overrides={overrides}
            outline={source === 'outline'}
            onKind={(at, kind) => setOverrides(withKindAt(overrides, at, kind))}
          />
        )}
        {checking && source === 'outline' && (
          <OutlineConnections
            outline={outline}
            overrides={overrides}
            interactions={interactions}
            onChange={(at, interaction) => setInteractions({ ...interactions, [at]: interaction })}
          />
        )}
        {trouble && (
          <p className="form__notice is-warning" role="status">
            {trouble}
          </p>
        )}
        <button type="button" className="button" disabled={working || text.trim() === ''} onClick={() => void draw()}>
          {working ? 'Drawing…' : showsFirst ? press : 'Draw it'}
        </button>
      </div>
    </Dialog>
  )
}
