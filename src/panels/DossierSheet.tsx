import { useMemo, useState } from 'react'
import { Copy, Download } from 'lucide-react'
import { packRegistry } from '../packs/appRegistry.ts'
import { LEVEL_LABEL } from '../model/levels.ts'
import { dossierMarkdown, dossierOf, filterDossier } from '../io/dossier.ts'
import type { Dossier } from '../io/dossier.ts'
import { downloadBlob } from '../io/importExport.ts'
import { diagramsKeptWithLive, useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'
import { TextField } from './fields.tsx'
import { ResponsibleNames } from './ResponsibleNames.tsx'

/**
 * The system dossier (roadmap #164): the whole system on show, diagram by diagram from the top, each
 * block with its resolved owner, its safe links and its open questions — and the same reading as
 * Markdown, to copy or download into a wiki or a pull request. Nothing posts anywhere by itself.
 */
export function DossierSheet() {
  const dossier = useUi((state) => state.dossier)
  const model = useDiagram((state) => state.model)
  const openId = useDiagrams((state) => state.id)
  const read = useMemo(() => dossierOf(diagramsKeptWithLive(openId, model), openId, (one) => packRegistry.activeFor(one.packs).packs, openId), [openId, model])
  const [needle, setNeedle] = useState('')
  const shown = useMemo(() => filterDossier(read, needle), [read, needle])
  const [copied, setCopied] = useState(false)

  if (!dossier) return null
  const close = () => {
    useUi.getState().setDossier(false)
    setCopied(false)
  }

  return (
    <Dialog title="System dossier" onClose={close} wide>
      {read.diagrams.length === 0 ? (
        <p className="dossier__empty">Nothing to read yet. Keep a diagram, and its system is read here — owners, links and open questions.</p>
      ) : (
        <>
          <div className="dossier__actions">
            <button
              type="button"
              className="button"
              onClick={() => {
                void navigator.clipboard.writeText(dossierMarkdown(read)).then(() => {
                  setCopied(true)
                  useUi.getState().toast('info', 'The dossier is on the clipboard as Markdown.')
                })
              }}
            >
              <Copy size={14} aria-hidden="true" />
              Copy as Markdown
            </button>
            <button type="button" className="button" onClick={() => downloadDossier(read)}>
              <Download size={14} aria-hidden="true" />
              Download .md
            </button>
            {copied && <span role="status">The Markdown is on the clipboard.</span>}
          </div>
          <TextField
            label="Filter the dossier"
            value={needle}
            placeholder="A name, a type, a team…"
            onChange={(next) => setNeedle(next)}
          />
          <DossierBody dossier={shown} />
        </>
      )}
    </Dialog>
  )
}

/** Saves the dossier beside the downloads, named for the system it read. */
function downloadDossier(dossier: Dossier): void {
  downloadBlob(new Blob([dossierMarkdown(dossier)], { type: 'text/markdown' }), `${fileStemOf(dossier.name) || 'system'}-dossier.md`)
}

function fileStemOf(name: string): string {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
}

/** The dossier itself: a heading per diagram, an entry per block, empty fields left out. */
function DossierBody({ dossier }: { dossier: Dossier }) {
  return (
    <div className="dossier">
      {dossier.diagrams.map((diagram) => (
        <section key={diagram.id} className="dossier__diagram">
          <h3 className="dossier__diagram-name">
            {diagram.name}
            {diagram.level !== undefined && <span className="dossier__level"> · {LEVEL_LABEL[diagram.level]}</span>}
          </h3>
          {diagram.checked && (
            <p className={diagram.stale ? 'dossier__checked is-stale' : 'dossier__checked'}>
              Checked by {diagram.checked.by} on {diagram.checked.at}
              {diagram.stale ? ' (over 90 days ago)' : ''}
            </p>
          )}
          <ResponsibleNames responsibilities={diagram.responsibilities} />
          <ul className="dossier__blocks">
            {diagram.blocks.map((entry) => (
              <li key={entry.id} className="dossier__block">
                <span className="dossier__block-name">
                  {entry.name} · <span className="dossier__block-type">{entry.type}</span>
                </span>
                {entry.owner !== undefined && (
                  <span className="dossier__owner">
                    Owner: {entry.owner}
                    {entry.ownerFrom !== undefined && <span className="dossier__owner-from"> (from {entry.ownerFrom})</span>}
                  </span>
                )}
                {entry.links.map((link) => (
                  <a key={link.key} className="dossier__link" href={link.href} target="_blank" rel="noopener noreferrer">
                    {link.label}
                  </a>
                ))}
                {entry.views?.map((view) => (
                  <button
                    key={view.diagramId}
                    type="button"
                    className="dossier__view text-button"
                    onClick={() => {
                      useUi.getState().setDossier(false)
                      void useDiagrams.getState().open(view.diagramId)
                    }}
                  >
                    View: {view.label}
                    {view.diagramName !== undefined ? ` → ${view.diagramName}` : ''}
                  </button>
                ))}
                {entry.questions > 0 && (
                  <span className="dossier__questions">
                    {entry.questions} open question{entry.questions === 1 ? '' : 's'}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
