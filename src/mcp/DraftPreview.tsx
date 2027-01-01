import { draftView, type EditorDraft } from './draftView.ts'
import { proposalReview } from '../io/proposalReview.ts'
import { example } from './example.ts'
import { ChangePreview } from './ChangePreview.tsx'
import type { ChangeReview } from './changeReview.ts'
import { temporaryPreview } from './temporary.ts'
import { browserDraftApi, inviteDraft } from './browserDraft.ts'
import { useEffect, useState } from 'react'
import { downloadDiagram, downloadBlob, fileStem } from '../io/importExport.ts'
import { coloursOf } from '../io/exportFile.ts'
import { svgOf } from '../io/exports.ts'
import { validDraft, type HostedDraft } from '../io/hostedDraft.ts'
import { buildDraft, matchingBlocks, relevantChecks } from '../model/draft.ts'
import { core } from '../packs/core/manifest.ts'
import { firebaseAuth, ownerOf, type SignedIn } from '../io/firebaseAuth.ts'
import { SignInButtons } from '../panels/SignInButtons.tsx'
import { requestsFor, SignInNeeded } from './request.ts'

export type OpenDraft = (draft: EditorDraft) => void

const prompt = 'Draft the architecture I describe as one JSON object for Sruja. Return JSON only. Use this example shape, replacing the content. Use up to 40 blocks with short unique letter-first IDs, 80 connections between different IDs and 5 questions. Use types service, client, user, database, cache, queue, job or externalSystem. Omit interaction if uncertain. No secrets or personal data.\n' + JSON.stringify(example) + '\nMy system: '

function parseGuest(text: string): HostedDraft | null {
  if (text.length > 16384) return null
  try {
    const draft: unknown = JSON.parse(text.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1'))
    return validDraft(draft) ? draft : null
  } catch {
    return null
  }
}

export function Preview({ draft, open, canKeep, inChat }: { inChat?: boolean; draft: HostedDraft; open: OpenDraft; canKeep?: () => Promise<boolean> }) {
  const references = [
    ...draft.blocks.flatMap(block => [
      block.source && [block.name, block.source],
      block.docsUrl && [block.name + ' documentation', block.docsUrl],
      block.schemaUrl && [block.name + ' schema', block.schemaUrl],
    ]),
    ...draft.connections.map(edge => edge.source && [edge.from + ' → ' + edge.to, edge.source]),
  ].filter((item): item is string[] => !!item)
  const [excluded, setExcluded] = useState<number[]>([])
  const checks = relevantChecks(draft)
  const reviewed = { ...draft, checks: checks.filter((_, index) => !excluded.includes(index)) }
  const model = buildDraft(reviewed)
  if ('teamContext' in draft && draft.teamContext === true) model.teamContext = true
  const [zoom, setZoom] = useState(false)
  const drawing = { ...model, nodes: model.nodes.filter(node => node.id !== 'note:proposal') }
  // A single chain fits a narrow conversation vertically. Keep the editor and
  // downloaded layout intact, and preserve the original spacing for branches.
  const vertical = inChat && new Set(drawing.nodes.map(n => model.layout[n.id]!.y)).size === 1
  if (vertical) {
    drawing.layout = { ...model.layout }
    const ordered = [...drawing.nodes].sort((a, b) => model.layout[a.id]!.x - model.layout[b.id]!.x)
    ordered.forEach(({ id }, index) => {
      const box = model.layout[id]!
      drawing.layout[id] = { ...box, x: 0, y: index * (box.h + 72) }
    })
  }
  const svg = svgOf(drawing, [core], { look: 'light', scale: 1, statedOnly: true }, coloursOf('light'))
  const openButton = <button type="button" className="button button--primary" onClick={async () => {
    if (!canKeep || await canKeep()) open({ title: draft.title, model, view: draftView })
  }}>Open in Sruja</button>
  const actions = <div className="mcp-actions">
      <button type="button" className="button" onClick={async () => {
        if (!canKeep || await canKeep()) downloadDiagram(model, draft.title)
      }}>Download JSON</button>
      <button type="button" className="button" onClick={async () => {
        if (!canKeep || await canKeep()) downloadBlob(new Blob([proposalReview(reviewed)], { type: 'text/markdown;charset=utf-8' }), fileStem(draft.title) + '-review.md')
      }}>Download review notes</button>
      {!inChat && openButton}
    </div>
  return <section>
    <h2>{draft.title}</h2>
    <p>{draft.proposal}</p>
    {inChat && <small>Opens a new system without changing your current one.</small>}
    {inChat && openButton}{' '}
    <button type="button" className="button" onClick={() => setZoom(!zoom)}>{zoom ? 'Fit diagram' : 'Zoom in'}</button>
    <div className="draft-frame" data-path={vertical ? drawing.nodes.length : undefined} tabIndex={0} role="region" aria-label="Architecture diagram">
      <img className={zoom ? 'draft-preview zoomed' : 'draft-preview'} alt={draft.blocks.map(b => b.name).join(', ')} src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)} />
    </div>
    {!!draft.questions?.length && <ul>{draft.questions.map((q, i) => <li key={i}>{q}</li>)}</ul>}
    {references.length > 0 && <details>
      <summary>Review sources and links ({references.length})</summary>
      <p>These references came from the assistant. Verify them before sharing the file.</p>
      <ul>{references.map(([label, value], index) => <li key={index}><strong>{label}</strong> — <bdi>{value}</bdi></li>)}</ul>
    </details>}
    {checks.length > 0 && <fieldset className="draft-checks">
      <legend>Suggested review questions</legend>
      <p>Keep the checks that fit. They follow the diagram as it changes and never block approval.</p>
      {checks.map((check, index) => <label key={index}>
        <span><input name="draft-check" type="checkbox" checked={!excluded.includes(index)} onChange={event => {
          setExcluded(event.target.checked ? excluded.filter(x => x !== index) : [...excluded, index])
        }} /> {check.question}</span>
        <small>Applies to {matchingBlocks(draft, check).map(block => block.name).join(', ')}</small>
        <span className="draft-reason">{check.why} {check.suggestion}</span>
      </label>)}
    </fieldset>}
    {!inChat && <>
      <p>This AI draft needs review. Opening it adds a new system to this browser’s library. Nothing is published.</p>
      <p>For team review, download the diagram and save it in your team’s proposal folder.</p>
    </>}
    {inChat ? <details><summary>Downloads</summary>{actions}</details> : actions}
  </section>
}

export function SampleDraft({ open }: { open: OpenDraft }) {
  const [text, setText] = useState('')
  const [copied, setCopied] = useState(false)
  const [manual, setManual] = useState(false)
  const [invitation, setInvitation] = useState<AbortController>()
  const [unavailable, setUnavailable] = useState(false)
  const api = browserDraftApi()
  useEffect(() => {
    if (!invitation || !api) return
    const stop = () => { invitation.abort(); setInvitation(undefined) }
    window.addEventListener('pagehide', stop)
    void inviteDraft(api, invitation, value => {
      setText(JSON.stringify(value))
      stop()
    }).catch(() => {
      if (!invitation.signal.aborted) { setUnavailable(true); stop() }
    })
    return () => { window.removeEventListener('pagehide', stop); invitation.abort() }
  }, [api, invitation])
  const draft = parseGuest(text)
  return <>
    <h1>Try an AI draft</h1>
    <p>Use Claude or Codex without connecting an account. Copy the prompt, add your design and paste the JSON reply here.</p>
    {api && !unavailable && <button type="button" className="button button--primary" onClick={() => setInvitation(invitation ? undefined : new AbortController())}>
      {invitation ? 'Stop waiting for a draft' : 'Allow one browser agent draft'}
    </button>}
    {invitation && <p role="status">Ask your browser agent to draw a system in Sruja. It can send one preview and cannot read your library.</p>}
    {unavailable && <p role="alert">Browser agent unavailable. Try the sample below.</p>}
    <div className="mcp-actions">
      <button type="button" className="button" onClick={() => setText(JSON.stringify(example, null, 2))}>Use sample</button>
    </div>
    <p>Keep secrets out of the chat.</p>
      <button type="button" className="button" onClick={async () => {
        try { await navigator.clipboard.writeText(prompt); setCopied(true) } catch { setManual(true) }
      }}>{copied ? 'Prompt copied' : 'Copy prompt'}</button>
    {manual && <textarea id="draft-prompt" aria-label="Prompt to copy" readOnly value={prompt} onFocus={event => event.target.select()} />}
    <label>AI reply<textarea id="draft-reply" rows={5} placeholder="Paste JSON here" value={text} onChange={event => setText(event.target.value)} /></label>
    {text.trim() && !draft && <p role="alert">Check the JSON, block types and connection IDs against the sample. Keep the reply under 16,384 characters.</p>}
    {draft && <Preview key={JSON.stringify(draft.checks)} draft={draft} open={open} />}
    <p>Sruja builds this preview in your browser. <a href="?mcp=1&connect=1#setup">Connect a tool for direct drafting</a></p>
  </>
}

function LoadDraft({ user, id, open }: { user: SignedIn; id: string; open: OpenDraft }) {
  const [draft, setDraft] = useState<HostedDraft | ChangeReview>()
  const [error, setError] = useState('')
  const auth = firebaseAuth()
  useEffect(() => {
    const session = new AbortController()
    void requestsFor(auth, user, session.signal).draft(id).then(value => {
      if (!session.signal.aborted) setDraft(value)
    }, reason => {
      if (!session.signal.aborted) setError(reason instanceof SignInNeeded ? 'Sign in again to open this draft.' : 'This draft is unavailable. Check your account and connection. A new publication or access change can invalidate a proposal. Links expire after 24 hours.')
    })
    return () => session.abort()
  }, [user, auth, id])
  const canKeep = () => ownerOf(auth.current()) === ownerOf(user)
  const verifyDrawing = async () => {
    if (!canKeep() || !draft) return false
    if (!('teamContext' in draft && draft.teamContext)) return true
    try {
      const current = await requestsFor(auth, user, new AbortController().signal).draft(id)
      if (canKeep() && 'teamContext' in current && current.teamContext) return true
    } catch { /* A changed publication or an unavailable service stops export. */ }
    setError('Could not verify team access. Reopen the draft to try again.')
    return false
  }
  const recheck = async () => {
    const value = await requestsFor(auth, user, new AbortController().signal).draft(id)
    return canKeep() && 'change' in value && !!draft && 'change' in draft && value.change.baseRevision === draft.change.baseRevision
  }
  return <>
    <p>Signed in as <bdi>{user.email ?? user.uid}</bdi> <button className="link-button" type="button" onClick={() => void auth.signOut()}>Sign out</button></p>
    {error ? <p role="alert">{error}</p> : draft ? 'change' in draft
      ? <ChangePreview review={draft} recheck={recheck} open={open} />
      : <Preview draft={draft} open={open} canKeep={verifyDrawing} /> : <p role="status">Opening draft…</p>}
  </>
}

export function PrivateDraft({ id, open }: { id: string; open: OpenDraft }) {
  const auth = firebaseAuth()
  const [user, setUser] = useState(() => auth.current())
  useEffect(() => auth.whenChanged(setUser), [auth])
  return <>
    <h1>Review your private draft</h1>
    {user ? <LoadDraft key={ownerOf(user)} user={user} id={id} open={open} />
      : <><p>Sign in with the account you connected. Only you can open this draft.</p><SignInButtons /></>}
  </>
}

export function TemporaryDraft({ id, open }: { id: string; open: OpenDraft }) {
  const [draft, setDraft] = useState<HostedDraft | ChangeReview>()
  const [unavailable, setUnavailable] = useState(false)
  useEffect(() => {
    let live = true
    void temporaryPreview(id).then(value => { if (live) setDraft(value) }, () => { if (live) setUnavailable(true) })
    return () => { live = false }
  }, [id])
  return <>
    <h1>Review your temporary draft</h1>
    {unavailable ? <p role="alert">This draft is unavailable. Open the original link in the browser profile that started the session, within 15 minutes.</p>
      : draft && 'change' in draft ? <ChangePreview review={draft} open={open} recheck={async () => {
        const current = await temporaryPreview(id)
        return 'change' in current && current.change.baseRevision === draft.change.baseRevision
      }} />
      : draft ? <Preview key={JSON.stringify(draft.checks)} draft={draft} open={open} /> : <p role="status">Opening draft…</p>}
    <p><a href="?mcp=1">Manage session</a></p>
  </>
}
