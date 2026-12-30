import { useEffect, useState } from 'react'
import { OptionRow } from './OptionRow.tsx'
import { MAX_DECISIONS, MAX_RELATED, type Choices, type DiagramSelection, type requestsFor, type Snapshot } from './request.ts'

type Access = { api: ReturnType<typeof requestsFor>; links: Choices['links']; disabled: boolean }

function useSnapshot({ api, links }: Access, selected: DiagramSelection[] = []) {
  const [link, setLink] = useState('')
  const [loaded, setLoaded] = useState<Snapshot>()
  const [unavailable, setUnavailable] = useState(false)
  const existing = selected.find(item => item.snapshot.link === link)?.snapshot
  const delegated = !!links.find(item => item.id === link)?.delegated
  useEffect(() => {
    if (!link || existing) return
    let live = true
    void api.diagrams(link).then(snapshot => {
      if (!live) return
      if (!!snapshot.delegated !== delegated) setUnavailable(true)
      else setLoaded(snapshot)
    }, () => { if (live) setUnavailable(true) })
    return () => { live = false }
  }, [api, link, existing, delegated])
  const choose = (id: string) => {
    setLoaded(undefined)
    setUnavailable(false)
    setLink(id)
  }
  const snapshot = existing ?? (loaded?.link === link ? loaded : undefined)
  const status = unavailable ? <p role="alert">Access may have changed. Choose a different link or reload to try again.</p>
    : link && !snapshot && <p role="status">Loading diagrams…</p>
  return { link, choose, snapshot, status }
}

export function LinkOptions({ links }: Pick<Access, 'links'>) {
  // The ID tells apart links that share a title.
  return links.map(item => <option key={item.id} value={item.id}>{item.title}{links.some(other => other !== item && other.title === item.title) && ' (' + item.id + ')'}{item.delegated ? ' · Reader' : ''}</option>)
}

export function Decisions({ selection, count, disabled, change }: {
  selection: DiagramSelection; count: number; disabled: boolean; change: (keys: string[]) => void
}) {
  const { snapshot, diagram, decisionKeys } = selection
  if (snapshot.delegated && !snapshot.readerDecisions) return <p>Reader access shares blocks and connections only. Decisions stay private.</p>
  const options = snapshot.diagrams.find(item => item.id === diagram)?.decisions
  if (!options?.length) return null
  return <fieldset className="mcp-options" disabled={disabled}>
    <legend>Include accepted decisions</legend>
    <p>Optional. The tool receives the target and text of each decision you check. Leave out sensitive information.</p>
    {options.map(({ key, target, label, statement }) => {
      const checked = decisionKeys.includes(key)
      return <OptionRow key={key} name="share-decision" title={<bdi>{label} ({target})</bdi>} checked={checked} disabled={!checked && count >= MAX_DECISIONS}
        onChange={() => change(checked ? decisionKeys.filter(value => value !== key) : [...decisionKeys, key])}>
        <bdi style={{ whiteSpace: 'pre-wrap' }}>{statement}</bdi>
      </OptionRow>
    })}
    <p>{count} of {MAX_DECISIONS} decisions selected across all diagrams</p>
  </fieldset>
}

function AddDiagram({ access, selected, add, cancel }: {
  access: Access; selected: DiagramSelection[]; add: (value: DiagramSelection) => void; cancel: () => void
}) {
  const { link, choose, snapshot, status } = useSnapshot(access, selected)
  const [diagram, setDiagram] = useState('')
  const available = snapshot?.diagrams.filter(item => !selected.some(other => other.snapshot.link === link && other.diagram === item.id))
  const chosen = available?.find(item => item.id === diagram)
  return <fieldset className="draft-checks" disabled={access.disabled}>
    <legend>Add context</legend>
    <label>Related team link
      <select id="mcp-related-link" value={link} onChange={event => { setDiagram(''); choose(event.target.value) }}>
        <option value="">Choose a link</option>
        <LinkOptions links={access.links} />
      </select>
    </label>
    {status}
    {snapshot && (available?.length ? <label>Related diagram in version {snapshot.version}
      <select id="mcp-related-diagram" value={diagram} onChange={event => setDiagram(event.target.value)}>
        <option value="">Choose one diagram</option>
        {available.map(item => <option key={item.id} value={item.id}>{item.name} (#{Number(item.id) + 1})</option>)}
      </select>
    </label> : <p>All diagrams from this link are already selected.</p>)}
    <div className="mcp-actions">
      <button type="button" className="button" onClick={cancel}>Cancel</button>
      <button type="button" className="button" disabled={!chosen} onClick={() => {
        if (snapshot && chosen) add({ snapshot, diagram, decisionKeys: [] })
      }}>Add diagram</button>
    </div>
  </fieldset>
}

export function RelatedDiagrams({ access, primary, related, count, change, adding, toggle }: {
  access: Access; primary: DiagramSelection; related: DiagramSelection[]; count: number; change: (items: DiagramSelection[]) => void
  adding: boolean; toggle: (value: boolean) => void
}) {
  if (access.links.length === 1 && primary.snapshot.diagrams.length === 1) return null
  return <>
    <h3>Related diagrams</h3>
    <p>Choose up to {MAX_RELATED} more diagrams for context only. The tool will see explicit references between selected diagrams.</p>
    {related.map((item, index) => {
      const { snapshot, diagram } = item
      const choice = snapshot.diagrams.find(value => value.id === diagram)!
      const link = access.links.find(value => value.id === snapshot.link)
      return <fieldset key={JSON.stringify([snapshot.link, diagram])} className="draft-checks" disabled={access.disabled}>
        <legend><bdi>{choice.name}</bdi> · version {snapshot.version}</legend>
        <p><bdi>{link?.title}</bdi> ({snapshot.link}) · #{Number(diagram) + 1} · {choice.blocks} blocks · {choice.connections} connections</p>
        {snapshot.proposalsAllowed === false && <p>Team policy · Read only</p>}
        <Decisions selection={item} count={count} disabled={access.disabled} change={decisionKeys => change(
          related.map(candidate => candidate === item ? { ...item, decisionKeys } : candidate)
        )} />
        <button type="button" className="link-button" disabled={adding} onClick={() => change(related.filter((_, position) => position !== index))}>Remove diagram</button>
      </fieldset>
    })}
    {adding ? <AddDiagram access={access} selected={[primary, ...related]} add={item => { change([...related, item]); toggle(false) }} cancel={() => toggle(false)} />
      : related.length < MAX_RELATED && <button type="button" className="button" disabled={access.disabled} onClick={() => toggle(true)}>Add related diagram</button>}
  </>
}

export function ReaderAccess({ api, links, disabled }: Access) {
  const owned = links.filter(item => !item.delegated)
  const { link, choose, snapshot, status } = useSnapshot({ api, links: owned, disabled })
  const [diagram, setDiagram] = useState('')
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const eligible = typeof snapshot?.accessRevision === 'string' && !snapshot.delegated ? snapshot.diagrams.filter(item => typeof item.readersEnabled === 'boolean') : []
  const selected = eligible?.find(item => item.id === diagram)
  if (!owned.length) return null
  const save = async () => {
    if (!snapshot || !selected || saving) return
    setSaving(true)
    try {
      await api.delegate(snapshot, diagram, !selected.readersEnabled)
      setMessage(selected.readersEnabled ? 'Reader access through MCP revoked.' : 'Readers can now connect this diagram.')
    } catch { setMessage('Could not confirm the change. Select the link again to check access.') }
    finally {
      choose('')
      setDiagram('')
      setSaving(false)
    }
  }
  return <section>
    <h2>Let readers connect a diagram</h2>
    <p>For systems listed in the Workspace directory, you can let existing readers share a diagram’s name, blocks, connections and references to other selected diagrams with their own AI tools. Each reader must connect a tool and select the diagram. This grants no new readers access.</p>
    <p>Decisions stay private. Readers can request private proposals when team policy allows. Access ends if permissions change, you publish another version, unlist the system or revoke access. Tools may retain data already received.</p>
    <label>Team link you own
      <select id="mcp-owner-link" disabled={disabled || saving} value={link} onChange={event => {
        setMessage(''); setDiagram(''); choose(event.target.value)
      }}>
        <option value="">Choose a link</option>
        <LinkOptions links={owned} />
      </select>
    </label>
    {status}
    {message && <p role="status">{message}</p>}
    {snapshot && (eligible?.length ? <label>Manage readers for version {snapshot.version}
      <select id="mcp-owner-diagram" disabled={disabled || saving} value={diagram} onChange={event => setDiagram(event.target.value)}>
        <option value="">Choose one diagram</option>
        {eligible.map(item => <option key={item.id} value={item.id}>{item.name} (#{Number(item.id) + 1}) · {item.readersEnabled ? 'Enabled' : 'Off'}</option>)}
      </select>
    </label> : <p>No diagrams on this link are eligible for reader access through MCP.</p>)}
    {selected && <button className="button" type="button" disabled={disabled || saving} onClick={() => void save()}>
      {saving ? 'Saving…' : selected.readersEnabled ? 'Revoke MCP access for all readers of this version' : 'Allow all current readers to connect this version'}
    </button>}
  </section>
}
