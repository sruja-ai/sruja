import { useEffect, useMemo, useRef, useState } from 'react'
import { aboutOf, compareDesigns, otherPacksOf } from '../io/compare.ts'
import { applyDeployedChanges, confirmAmbiguous, deployedRecordOf, diffDeployed, normalizeResourceName, toggleIgnoredIdentity } from '../io/deployed/diff.ts'
import type { DeployedSource } from '../io/deployed/shared.ts'
import type { AcceptedDeployed } from '../io/deployed/diff.ts'
import type { ModelNode } from '../model/types.ts'
import { readDeployedFile } from '../io/deployed/readDeployed.ts'
import { loadSaved, pageStorage } from '../io/storage.ts'
import type { Model } from '../model/types.ts'
import { packRegistry, packsOfModel } from '../packs/registry.ts'
import { core } from '../packs/core/manifest.ts'
import type { PackManifest } from '../packs/types.ts'
import { severityLabel } from '../rules/severity.ts'
import { questionKey } from '../rules/engine.ts'
import type { Question } from '../rules/engine.ts'
import { useDiagram } from '../state/store.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'
import type { DiagramSummary } from '../io/storage.ts'
import { Dialog } from './Dialog.tsx'

/**
 * The case for a change, said by the review itself (story 7): the open design against another one in
 * this browser, which is where the proposed design is drawn. The questions the change settles, the
 * ones both designs are asked, and the ones the change takes on — each with its strength and what it
 * is about.
 */

export function CompareDialog() {
  const open = useUi((state) => state.comparing)
  if (!open) return null
  return <CompareForm />
}

function CompareForm() {
  const mine = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const openId = useDiagrams((state) => state.id)
  const listing = useDiagrams((state) => state.listing)
  const mode = useUi((state) => state.compareMode)
  const others = listing.filter((diagram) => diagram.id !== openId)
  // The design picked to compare against: its summary while it is only a name, its drawing once read back.
  const [picked, setPicked] = useState<DiagramSummary | null>(null)
  const [other, setOther] = useState<Model | null>(null)

  const pick = (summary: DiagramSummary) => {
    const saved = loadSaved(pageStorage()).saved
    const found = saved?.diagrams.find((diagram) => diagram.id === summary.id)
    setPicked(summary)
    setOther(found?.model ?? null)
  }

  return (
    <Dialog title="Compare designs" onClose={() => useUi.getState().setComparing(false)}>
      <div className="compare">
        <div className="describe__tabs" role="tablist" aria-label="What to compare against">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'diagrams'}
            className={`describe__tab${mode === 'diagrams' ? ' is-chosen' : ''}`}
            onClick={() => useUi.getState().setComparing(true, 'diagrams')}
          >
            Another diagram
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'deployed'}
            className={`describe__tab${mode === 'deployed' ? ' is-chosen' : ''}`}
            onClick={() => useUi.getState().setComparing(true, 'deployed')}
          >
            What is deployed
          </button>
        </div>

        {mode === 'deployed' ? (
          <CompareDeployed mine={mine} packs={packs} />
        ) : others.length === 0 ? (
          <p className="dialog__text">
            There is no other diagram here yet. Draw the proposed design as its own diagram, and compare against it from here.
          </p>
        ) : (
          <>
            <p className="dialog__text">Pick the design to compare against. The review runs on both, and says what the change settles, keeps and adds.</p>
            <ul className="compare__picker">
              {others.map((diagram) => (
                <li key={diagram.id}>
                  <button type="button" className={picked?.id === diagram.id ? 'compare__choice is-picked' : 'compare__choice'} onClick={() => pick(diagram)}>
                    {diagram.name}
                  </button>
                </li>
              ))}
            </ul>
            {/* A pick of its own is a result of its own: brought into view from the first, and again for the next pick. */}
            {picked && other && <ComparisonResult key={picked.id} mine={mine} other={other} packs={packs} otherName={picked.name} />}
          </>
        )}
      </div>
    </Dialog>
  )
}

function CompareDeployed({ mine, packs }: { mine: Model; packs: readonly PackManifest[] }) {
  const fileInput = useRef<HTMLInputElement>(null)
  const [filename, setFilename] = useState('')
  const [deployed, setDeployed] = useState<Model | null>(null)
  const [deployedPacks, setDeployedPacks] = useState<readonly PackManifest[]>([])
  const [error, setError] = useState<string | null>(null)
  const [warnings, setWarnings] = useState<string[]>([])
  const [source, setSource] = useState<DeployedSource | null>(null)
  const [scopeName, setScopeName] = useState('')
  const [chosen, setChosen] = useState<Record<string, string>>({})

  const readFile = async (file: File) => {
    setError(null)
    setWarnings([])
    const text = await file.text()
    await packRegistry.whenLoaded()
    const allPacks = (await packRegistry.list()).flatMap((entry) => (entry.pack ? [entry.pack] : []))
    const known = [core, ...allPacks.filter((p) => p.id !== core.id)]
    const res = readDeployedFile(text, file.name, known)
    if (!res.ok) {
      setDeployed(null)
      setDeployedPacks([])
      setError(res.error)
      return
    }
    setFilename(file.name)
    setDeployed(res.model)
    setDeployedPacks(known.filter((pack) => res.model.packs.some((ref) => ref.id === pack.id)))
    setWarnings(res.warnings)
    setSource(res.source)
    setScopeName(res.source)
  }

  const applyPacks = useMemo(
    () => [...packs, ...deployedPacks.filter((pack) => !packs.some((own) => own.id === pack.id))],
    [packs, deployedPacks],
  )
  const scope = scopeName.trim() === '' ? (source ?? 'deployed') : `${source ?? 'deployed'}:${scopeName.trim()}`
  const memory = mine.deployed
  const diff = useMemo(() => {
    if (!deployed) return null
    const raw = diffDeployed(mine, deployed, applyPacks, memory, scope)
    return Object.entries(chosen).reduce((read, [deployedName, currentId]) => confirmAmbiguous(read, deployedName, currentId), raw)
  }, [mine, deployed, applyPacks, memory, scope, chosen])
  const hasChanges = diff ? diff.addedNodes.length + diff.addedEdges.length + diff.missingNodes.length + diff.missingEdges.length + diff.renameOptions.length + diff.ambiguous.length > 0 : false

  // One accepted batch is one change to the drawing and one record of what the import saw (roadmap #171).
  const applyAccepted = (accepted: AcceptedDeployed) => {
    if (!diff) return
    const next = applyDeployedChanges(mine, diff, accepted, applyPacks)
    const recorded = deployedRecordOf(diff, accepted, memory, { scope, at: new Date().toISOString().slice(0, 10) })
    void useDiagram.getState().replace({ ...next, deployed: recorded })
  }

  const acceptAll = () => {
    if (!diff) return
    applyAccepted({
      addNodes: new Set(diff.addedNodes.map((n) => n.id)),
      addEdges: new Set(diff.addedEdges.map((e) => e.edge.id)),
      removeNodes: new Set(diff.missingNodes.map((n) => n.id)),
      removeEdges: new Set(diff.missingEdges.map((e) => e.edge.id)),
      renames: new Set(diff.renameOptions.map((option) => option.deployed.name)),
    })
  }

  const putAside = (dep: ModelNode) => {
    if (!memory || memory.scope !== scope) {
      void useDiagram.getState().replace({ ...mine, deployed: toggleIgnoredIdentity({ scope, mappings: {}, ignored: [] }, `${scope}:${dep.type}:${normalizeResourceName(dep.name)}`) })
      return
    }
    void useDiagram.getState().replace({ ...mine, deployed: toggleIgnoredIdentity(memory, `${scope}:${dep.type}:${normalizeResourceName(dep.name)}`) })
  }

  return (
    <div className="compare__deployed">
      <p className="dialog__text">
        Choose a <code>docker-compose.yml</code>, Kubernetes manifest, or <code>terraform show -json</code> file. Nothing leaves this browser and nothing changes until you accept it.
      </p>
      <div className="compare__file-bar">
        <input
          ref={fileInput}
          id="compare-deployed-file"
          type="file"
          accept=".yml,.yaml,.json"
          className="visually-hidden"
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void readFile(file)
            event.target.value = ''
          }}
        />
        <button type="button" className="button" onClick={() => fileInput.current?.click()}>
          {filename ? `Choose another file… (${filename})` : 'Choose a file…'}
        </button>
        {diff && hasChanges && (
          <button type="button" className="button button--primary" onClick={acceptAll}>
            Accept all differences
          </button>
        )}
      </div>

      {source && (
        <label className="field">
          <span className="field__label">Which environment is this?</span>
          <input
            id="compare-deployed-scope"
            className="text-input"
            value={scopeName}
            placeholder="production, staging, the cluster's namespace…"
            onChange={(event) => setScopeName(event.target.value)}
          />
          <span className="field__hint">A rename confirmed here is remembered for this environment only, so another one is never matched by mistake.</span>
        </label>
      )}

      {error && (
        <p className="form__notice is-warning" role="status">
          {error}
        </p>
      )}
      {warnings.map((w, i) => (
        <p key={i} className="form__notice" role="status">
          {w}
        </p>
      ))}

      {diff && (
        <>
          {!hasChanges ? (
            <p className="dialog__text">This diagram matches every block and connection in {filename}.</p>
          ) : (
            <div className="compare__diffs">
              {diff.renameOptions.length > 0 && (
                <section className="compare__group" aria-label="Possible renames">
                  <h3 className="compare__group-title">
                    Might be a rename <span className="compare__group-count">{diff.renameOptions.length}</span>
                  </h3>
                  <ul className="compare__diff-list">
                    {diff.renameOptions.map((option) => (
                      <li key={option.deployed.id} className="compare__diff-row">
                        <span>
                          <strong>{option.deployed.name}</strong> might be a rename of {option.current.name}
                        </span>
                        <button type="button" className="button" onClick={() => applyAccepted({ renames: new Set([option.deployed.name]) })}>
                          Rename {option.current.name}
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {diff.ambiguous.length > 0 && (
                <section className="compare__group" aria-label="Ambiguous names">
                  <h3 className="compare__group-title">
                    Could be any of these <span className="compare__group-count">{diff.ambiguous.length}</span>
                  </h3>
                  <ul className="compare__diff-list">
                    {diff.ambiguous.map((one) => (
                      <li key={one.deployed.id} className="compare__diff-row">
                        <span>
                          <strong>{one.deployed.name}</strong> could be any of these; nothing is chosen for you:
                        </span>
                        <span className="compare__options">
                          {one.options.map((option) => (
                            <button key={option.id} type="button" className="button" onClick={() => setChosen({ ...chosen, [one.deployed.name]: option.id })}>
                              This is {option.name}
                            </button>
                          ))}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {diff.ignored.length > 0 && (
                <section className="compare__group" aria-label="Put aside for this environment">
                  <h3 className="compare__group-title">
                    Put aside for this environment <span className="compare__group-count">{diff.ignored.length}</span>
                  </h3>
                  <ul className="compare__diff-list">
                    {diff.ignored.map((dep) => (
                      <li key={dep.id} className="compare__diff-row">
                        <span>
                          <strong>{dep.name}</strong> ({dep.type}) — put aside on purpose
                        </span>
                        <button
                          type="button"
                          className="button"
                          onClick={() => {
                            if (memory && memory.scope === scope) void useDiagram.getState().replace({ ...mine, deployed: toggleIgnoredIdentity(memory, `${scope}:${dep.type}:${normalizeResourceName(dep.name)}`) })
                          }}
                        >
                          Bring back
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {(diff.addedNodes.length > 0 || diff.addedEdges.length > 0) && (
                <section className="compare__group" aria-label="In deployed, missing from diagram">
                  <h3 className="compare__group-title">
                    In {filename}, missing from diagram <span className="compare__group-count">{diff.addedNodes.length + diff.addedEdges.length}</span>
                  </h3>
                  <ul className="compare__diff-list">
                    {diff.addedNodes.map((n) => (
                      <li key={n.id} className="compare__diff-row">
                        <span>
                          <strong>{n.name}</strong> ({n.type})
                        </span>
                        <button
                          type="button"
                          className="button"
                          onClick={() => applyAccepted({ addNodes: new Set([n.id]) })}
                        >
                          Add
                        </button>
                        <button type="button" className="button" onClick={() => putAside(n)}>
                          Put aside
                        </button>
                      </li>
                    ))}
                    {diff.addedEdges.map((item) => (
                      <li key={item.edge.id} className="compare__diff-row">
                        <span>
                          {item.fromName} → {item.toName}
                        </span>
                        {item.fromKey.startsWith('cur:') && item.toKey.startsWith('cur:') && (
                          <button
                            type="button"
                            className="button"
                            onClick={() => applyAccepted({ addEdges: new Set([item.edge.id]) })}
                          >
                            Add
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {(diff.missingNodes.length > 0 || diff.missingEdges.length > 0) && (
                <section className="compare__group" aria-label="In diagram, missing from deployed">
                  <h3 className="compare__group-title">
                    In diagram, absent from this input <span className="compare__group-count">{diff.missingNodes.length + diff.missingEdges.length}</span>
                  </h3>
                  <ul className="compare__diff-list">
                    {diff.missingNodes.map((n) => (
                      <li key={n.id} className="compare__diff-row">
                        <span>
                          <strong>{n.name}</strong> ({n.type})
                        </span>
                        <button
                          type="button"
                          className="button"
                          onClick={() => applyAccepted({ removeNodes: new Set([n.id]) })}
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                    {diff.missingEdges.map((item) => (
                      <li key={item.edge.id} className="compare__diff-row">
                        <span>
                          {item.fromName} → {item.toName}
                        </span>
                        <button
                          type="button"
                          className="button"
                          onClick={() => applyAccepted({ removeEdges: new Set([item.edge.id]) })}
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}

          {deployed && <ComparisonResult key={filename} mine={mine} other={deployed} packs={packs} otherName={filename} />}
        </>
      )}
    </div>
  )
}

/** One group of the comparison: its heading says what the group means for the change, and its questions are said in the names of the design the review asked them of — this one for what it settles and keeps, the other for what it adds. */
function ComparisonGroup({ title, questions, names, empty }: { title: string; questions: readonly Question[]; names: Model; empty: string }) {
  return (
    <section className="compare__group" aria-label={title}>
      <h3 className="compare__group-title">
        {title} <span className="compare__group-count">{questions.length === 0 ? 'nothing' : questions.length}</span>
      </h3>
      {questions.length === 0 ? (
        <p className="compare__empty">{empty}</p>
      ) : (
        <ul className="compare__list">
          {questions.map((question) => (
            <li key={questionKey(question)} className="compare__row">
              <span className={`compare__severity is-${question.severity}`}>{severityLabel(question.severity)}</span>
              <span className="compare__question">
                {question.question}
                <span className="compare__about"> — {aboutOf(names, question)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function ComparisonResult({ mine, other, packs, otherName }: { mine: Model; other: Model; packs: readonly PackManifest[]; otherName: string }) {
  // The other design is asked with the packs it reads — those of its list, and one made up for the block types it
  // defines. The packs of the build are read the first time something asks for one, so they are asked for here: the
  // drawing on screen may never have asked, and the other design is still read as it lists its packs.
  const [otherPacks, setOtherPacks] = useState<readonly PackManifest[]>(() => packsOfModel(other))
  useEffect(() => {
    let live = true
    void otherPacksOf(other)
      .then((read) => {
        if (live) setOtherPacks(read)
      })
      .catch(() => {
        // The packs of the build could not be read: the comparison stands on what this drawing can name, which is core alone.
      })
    return () => {
      live = false
    }
  }, [other])
  const said = useMemo(() => compareDesigns(mine, other, packs, otherPacks), [mine, other, packs, otherPacks])
  const at = useRef<HTMLDivElement>(null)
  // The result is drawn below the list, out of sight once the list fills the sheet: a pick brings it into view,
  // and the focus stays in the list, so whoever picked with the keys keeps their place in it.
  useEffect(() => {
    const shown = at.current
    if (!shown) return
    shown.scrollIntoView({ block: 'nearest' })
  }, [])
  return (
    <div className="compare__result" ref={at}>
      <ComparisonGroup title={`Settled by ${otherName}`} questions={said.settled} names={mine} empty="Nothing is settled: every question this design is asked, the other is asked too." />
      <ComparisonGroup title="Asked by both designs" questions={said.kept} names={mine} empty="The change answers none of the questions that stay." />
      <ComparisonGroup title={`Added by ${otherName}`} questions={said.added} names={other} empty="The change asks nothing new." />
    </div>
  )
}
