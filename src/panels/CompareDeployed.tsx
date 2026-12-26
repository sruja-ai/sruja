import { useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { requestRemoval } from '../canvas/remove.ts'
import { applyDeployedChanges, confirmAmbiguous, deployedRecordOf, diffDeployed, toggleIgnoredIdentity, valueChangeId } from '../io/deployed/diff.ts'
import type { AcceptedDeployed } from '../io/deployed/diff.ts'
import { normalizeResourceName } from '../io/deployed/resourceName.ts'
import type { DeployedSource } from '../io/deployed/shared.ts'
import { loadDeployedReader } from '../io/deployed/loadReader.ts'
import { childrenOfBlock } from '../io/systems.ts'
import { packRegistry } from '../packs/appRegistry.ts'
import { core } from '../packs/core/manifest.ts'
import type { Model, ModelNode } from '../model/types.ts'
import { calendarToday } from '../model/today.ts'
import type { PackManifest } from '../packs/types.ts'
import { diagramsKept, useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { DeployedValueChanges } from './DeployedValueChanges.tsx'
import { ComparisonResult } from './ComparisonResult.tsx'

/*
 * The deployed half of the comparison (spec 19, N.6, reconciled by roadmap #171): a snapshot read
 * here, matched against the drawing, and applied only where it is confirmed — renames remembered for
 * the environment they were confirmed in, differences put aside and brought back, one accepted batch
 * one undo step. Nothing is removed without a yes.
 */

export function CompareDeployed({ mine, packs }: { mine: Model; packs: readonly PackManifest[] }) {
  const canEdit = useUi((state) => !state.viewOnly)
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
    const readDeployedFile = await loadDeployedReader()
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
    // The field starts empty: its own word names the environment, and the scope then reads `compose:production`,
    // not `compose:compose` (the whole-PR review caught the doubled name).
    setScopeName('')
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
  const hasChanges = diff ? diff.addedNodes.length + diff.addedEdges.length + diff.missingNodes.length + diff.missingEdges.length + diff.renameOptions.length + diff.ambiguous.length + diff.changedValues.length > 0 : false

  // One accepted batch is one change to the drawing and one record of what the import saw (roadmap #171).
  const applyAccepted = (accepted: AcceptedDeployed) => {
    if (!diff) return
    const next = applyDeployedChanges(mine, diff, accepted, applyPacks)
    const recorded = deployedRecordOf(diff, accepted, memory, { scope, at: calendarToday() })
    void useDiagram.getState().replace({ ...next, deployed: recorded })
  }

  // A block with diagrams inside goes through the canvas delete, which asks first and takes them in the same step.
  // This dialog closes for it, since the question would open underneath.
  const removeMissingBlock = (blockId: string) => {
    if (childrenOfBlock(useDiagrams.getState().id, blockId, diagramsKept()).length === 0) {
      applyAccepted({ removeNodes: new Set([blockId]) })
      return
    }
    flushSync(() => useUi.getState().setComparing(false))
    requestRemoval([blockId], [])
  }

  // A connection can be added once both of its ends are in the diagram or are added with it. One that
  // waits on an unconfirmed rename cannot.
  const addableNodes = new Set(diff?.addedNodes.map((n) => n.id))
  const canPlace = (key: string) => key.startsWith('cur:') || addableNodes.has(key.slice('dep:'.length))
  const addableEdges = new Set(diff?.addedEdges.filter((e) => canPlace(e.fromKey) && canPlace(e.toKey)).map((e) => e.edge.id))

  // Only adds. The file does not list every connection and a rename is a guess, so removals and renames
  // are accepted one at a time.
  const addAllMissing = () => applyAccepted({ addNodes: addableNodes, addEdges: addableEdges })

  // The questions are compared with the diagram as it would be with everything the file gives. The file
  // alone would seem to settle each question about something it leaves out.
  const withFile = diff && applyDeployedChanges(mine, diff, { addNodes: addableNodes, addEdges: addableEdges, values: new Set(diff.changedValues.map(valueChangeId)) }, applyPacks)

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
            if (file) readFile(file).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'This file could not be read.'))
            event.target.value = ''
          }}
        />
        <button type="button" className="button" onClick={() => fileInput.current?.click()}>
          {filename ? `Choose another file… (${filename})` : 'Choose a file…'}
        </button>
        {canEdit && addableNodes.size + addableEdges.size > 0 && (
          <button type="button" className="button button--primary" onClick={addAllMissing}>
            Add all missing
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
          {!canEdit && <p className="form__notice" role="status">This diagram is view-only. You can review the comparison here.</p>}
          {!hasChanges ? (
            <p className="dialog__text">This diagram matches everything {filename} says.</p>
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
                        {canEdit && (
                          <button type="button" className="button" onClick={() => applyAccepted({ renames: new Set([option.deployed.name]) })}>
                            Rename {option.current.name}
                          </button>
                        )}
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
                          {canEdit && one.options.map((option) => (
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
                        {canEdit && (
                          <button
                            type="button"
                            className="button"
                            onClick={() => {
                              if (memory && memory.scope === scope) void useDiagram.getState().replace({ ...mine, deployed: toggleIgnoredIdentity(memory, `${scope}:${dep.type}:${normalizeResourceName(dep.name)}`) })
                            }}
                          >
                            Bring back
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <DeployedValueChanges changes={diff.changedValues} filename={filename} onUse={canEdit ? (id) => applyAccepted({ values: new Set([id]) }) : undefined} />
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
                        {canEdit && (
                          <button
                            type="button"
                            className="button"
                            onClick={() => applyAccepted({ addNodes: new Set([n.id]) })}
                          >
                            Add
                          </button>
                        )}
                        {canEdit && (
                          <button type="button" className="button" onClick={() => putAside(n)}>
                            Put aside
                          </button>
                        )}
                      </li>
                    ))}
                    {diff.addedEdges.map((item) => (
                      <li key={item.edge.id} className="compare__diff-row">
                        <span>
                          {item.fromName} → {item.toName}
                        </span>
                        {canEdit && item.fromKey.startsWith('cur:') && item.toKey.startsWith('cur:') && (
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
                  <p className="compare__empty">These files often leave things out. Remove something only if you know it is gone.</p>
                  <ul className="compare__diff-list">
                    {diff.missingNodes.map((n) => (
                      <li key={n.id} className="compare__diff-row">
                        <span>
                          <strong>{n.name}</strong> ({n.type})
                        </span>
                        {canEdit && (
                          <button
                            type="button"
                            className="button"
                            onClick={() => removeMissingBlock(n.id)}
                          >
                            Remove
                          </button>
                        )}
                      </li>
                    ))}
                    {diff.missingEdges.map((item) => (
                      <li key={item.edge.id} className="compare__diff-row">
                        <span>
                          {item.fromName} → {item.toName}
                        </span>
                        {canEdit && (
                          <button
                            type="button"
                            className="button"
                            onClick={() => applyAccepted({ removeEdges: new Set([item.edge.id]) })}
                          >
                            Remove
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}

          {withFile && <ComparisonResult key={filename} mine={mine} other={withFile} packs={applyPacks} otherName={filename} />}
        </>
      )}
    </div>
  )
}

