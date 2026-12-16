import { useRef, useState } from 'react'
import { BlockIcon } from '../canvas/icons.tsx'
import { mermaidKinds } from '../model/fromMermaid.ts'
import { outlineKinds } from '../model/fromOutline.ts'
import { core } from '../packs/core/manifest.ts'
import { openDescribed, openDescribedDeployed, openDescribedMermaid } from '../state/examples.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'
import { withKindAt } from './describeKinds.ts'

/**
 * A system described in words, as a starter drawing (story 1): an outline where each deeper line is
 * the thing its line hands its work to, or a flowchart pasted in Mermaid's words, whose boxes become
 * blocks and whose arrows become connections. Nothing is drawn at once: the kinds guessed from the
 * words are shown first, one dropdown each, so they can be changed while it is still only words, and
 * Draw it draws what was confirmed. The tidy lays it out, and the review asks what the drawing is
 * missing.
 */

/** How the outline is invited to be written, with a starter in it. */
const STARTER = ['Load balancer', '  Orders API', '    Orders DB', '    Session cache', '    Order events', '      Email provider'].join('\n')

/** How the flowchart is invited to be pasted, with a starter in it. */
const MERMAID_STARTER = ['flowchart LR', '  app[Mobile app]', '  gate[API gateway]', '  app --> gate', '  api[Orders API]', '  gate --> api', '  db[Orders DB]', '  api --> db'].join('\n')

/** The kinds a thing can be said to be: the core's own, without the annotations. */
const KINDS = core.palette.filter((entry) => entry.type !== 'note' && entry.type !== 'group')

/** The mark that shows how deep a line sits, said once for each step. */
const KIND_MARK = '· '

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
}: {
  lines: { name: string; kind: string; depth: number }[]
  overrides: readonly string[]
  onKind: (at: number, kind: string) => void
}) {
  return (
    <ul className="describe__kinds">
      {lines.map((line, at) => {
        const kind = overrides[at] || line.kind
        const said = KINDS.find((one) => one.type === kind)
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
              value={kind}
              onChange={(event) => onKind(at, event.target.value)}
            >
              {KINDS.map((one) => (
                <option key={one.type} value={one.type}>
                  {one.label}
                </option>
              ))}
            </select>
          </li>
        )
      })}
    </ul>
  )
}

/** What the system is said in: an outline, a flowchart in Mermaid's words, or a deployed config file. */
type Source = 'outline' | 'mermaid' | 'deployed'

/** Draws the described system and closes the dialog only once persistence succeeded. */
export async function submitDescribed(
  source: Source,
  outline: string,
  mermaid: string,
  deployedText: string,
  deployedFile: string,
  overrides: readonly string[],
  name: string,
): Promise<boolean> {
  const result =
    source === 'outline'
      ? await openDescribed(outline, overrides, name)
      : source === 'mermaid'
        ? await openDescribedMermaid(mermaid, overrides, name)
        : await openDescribedDeployed(deployedText, deployedFile, name)
  if (result === 'refused') return false
  useUi.getState().setDescribing(false)
  return true
}

function DescribeForm() {
  const [source, setSource] = useState<Source>('outline')
  const [outline, setOutline] = useState(STARTER)
  const [mermaid, setMermaid] = useState(MERMAID_STARTER)
  const [deployedText, setDeployedText] = useState('')
  const [deployedFile, setDeployedFile] = useState('')
  const deployedInput = useRef<HTMLInputElement>(null)
  const [name, setName] = useState('Described system')
  const [overrides, setOverrides] = useState<string[]>([])
  const [checking, setChecking] = useState(false)
  const [trouble, setTrouble] = useState<string | null>(null)
  const [working, setWorking] = useState(false)

  const text = source === 'outline' ? outline : source === 'mermaid' ? mermaid : deployedText
  const lines = source === 'outline' ? outlineKinds(outline) : source === 'mermaid' ? mermaidKinds(mermaid) : []

  const write = (text: string) => {
    if (source === 'outline') setOutline(text)
    else setMermaid(text)
    // The kinds were shown for the words as they were; the words have changed, so they are asked for again.
    setChecking(false)
    setOverrides([])
    setTrouble(null)
  }

  const take = (source: Source) => {
    setSource(source)
    setChecking(false)
    setOverrides([])
    setTrouble(null)
  }

  const draw = async () => {
    // The first press shows what was guessed; the second draws what was confirmed. With nothing guessed there is nothing to
    // confirm, so what the drawing says about the text is said at once.
    if (!checking && lines.length > 0) {
      setChecking(true)
      return
    }
    setWorking(true)
    try {
      const done = await submitDescribed(source, outline, mermaid, deployedText, deployedFile, overrides, name)
      if (!done) setWorking(false)
    } catch (caught) {
      setTrouble(caught instanceof Error ? caught.message : String(caught))
      setWorking(false)
    }
  }

  return (
    <Dialog title="Describe your system" onClose={() => useUi.getState().setDescribing(false)}>
      <div className="describe">
        <p className="dialog__text">
          Write one thing a line, and put what it hands its work to on a deeper line — or paste a flowchart in Mermaid's words, and its boxes
          become blocks and its arrows connections. Draw it shows the kind guessed for each name — a store, a cache, a queue, a gateway — and
          they are shown before anything is drawn, so each can be changed there. What cannot be told is a service. The review then asks what the
          drawing is missing.
        </p>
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
          <button
            type="button"
            role="tab"
            id="describe-tab-outline"
            aria-selected={source === 'outline'}
            className={`describe__tab${source === 'outline' ? ' is-chosen' : ''}`}
            onClick={() => take('outline')}
          >
            Outline
          </button>
          <button
            type="button"
            role="tab"
            id="describe-tab-mermaid"
            aria-selected={source === 'mermaid'}
            className={`describe__tab${source === 'mermaid' ? ' is-chosen' : ''}`}
            onClick={() => take('mermaid')}
          >
            Paste Mermaid
          </button>
          <button
            type="button"
            role="tab"
            id="describe-tab-deployed"
            aria-selected={source === 'deployed'}
            className={`describe__tab${source === 'deployed' ? ' is-chosen' : ''}`}
            onClick={() => take('deployed')}
          >
            From deployed file
          </button>
        </div>
        {source === 'outline' ? (
          <textarea
            name="outline"
            className="text-input text-area describe__outline"
            rows={9}
            aria-label="Your system, one thing a line"
            value={outline}
            onChange={(event) => write(event.target.value)}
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
        {checking && (
          <DescribePreview
            lines={lines}
            overrides={overrides}
            onKind={(at, kind) => setOverrides(withKindAt(overrides, at, kind))}
          />
        )}
        {trouble && (
          <p className="form__notice is-warning" role="status">
            {trouble}
          </p>
        )}
        <button type="button" className="button" disabled={working || text.trim() === ''} onClick={() => void draw()}>
          {working ? 'Drawing…' : 'Draw it'}
        </button>
      </div>
    </Dialog>
  )
}
