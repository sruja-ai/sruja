import { useCallback, useEffect, useRef, useState } from 'react'
import { ConflictError, SignInNeeded, type requestsFor, type TeamAccess, type WorkspacePolicy } from './request.ts'

const ACCESS_OPTIONS: { value: TeamAccess; label: string; description: string }[] = [
  { value: 'owners', label: 'Owners', description: 'Only link owners can connect their diagrams.' },
  { value: 'delegated', label: 'Delegated', description: 'Link owners can also enable individual listed diagrams for existing readers.' },
  { value: 'readers', label: 'Readers', description: 'Existing readers can connect listed team diagrams.' },
  { value: 'off', label: 'Off', description: 'Nobody can connect team diagrams, including link owners.' },
]

const labelFor = (value: TeamAccess) => ACCESS_OPTIONS.find(option => option.value === value)?.label ?? value
const isAbort = (error: unknown) => error instanceof Error && error.name === 'AbortError'

type Props = {
  api: ReturnType<typeof requestsFor>
  disabled: boolean
  onSaved?: () => void
}

export function WorkspacePolicy({ api, disabled, onSaved }: Props) {
  const mounted = useRef(true)
  const [policy, setPolicy] = useState<WorkspacePolicy>()
  const [access, setAccess] = useState<TeamAccess>('off')
  const [decisions, setDecisions] = useState(false)
  const [proposals, setProposals] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [stale, setStale] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [status, setStatus] = useState('')
  const [problem, setProblem] = useState('')

  const apply = useCallback((next: WorkspacePolicy) => {
    setPolicy(next)
    setAccess(next.access)
    setDecisions(next.decisions)
    setProposals(next.proposals)
    setConfirming(false)
    setStale(false)
  }, [])

  useEffect(() => {
    mounted.current = true
    let live = true
    void api.policy().then(next => {
      if (!live) return
      apply(next)
      setLoading(false)
    }, error => {
      if (!live || isAbort(error)) return
      setProblem(error instanceof SignInNeeded
        ? 'Your session expired. Sign out and sign in again.'
        : 'Could not load Workspace policy. Reload to try again.')
      setLoading(false)
    })
    return () => {
      live = false
      mounted.current = false
    }
  }, [api, apply, reloadKey])

  const reload = () => {
    setLoading(true)
    setProblem('')
    setStatus('')
    setReloadKey(value => value + 1)
  }

  const dirty = !!policy && (access !== policy.access || decisions !== policy.decisions || proposals !== policy.proposals)
  const locked = disabled || saving || loading

  const edit = (change: () => void) => {
    setConfirming(false)
    setStatus('')
    change()
  }

  const save = async () => {
    if (!policy || !policy.canManage || !dirty || stale || locked) return
    setSaving(true)
    setProblem('')
    setStatus('')
    try {
      const saved = await api.updatePolicy({ access, decisions, proposals, revision: policy.revision })
      if (!mounted.current) return
      apply(saved)
      onSaved?.()
      try {
        const fresh = await api.policy()
        if (!mounted.current) return
        apply(fresh)
        setStatus('Workspace policy saved. Existing team grants and per-diagram delegation were invalidated.')
      } catch (error) {
        if (!mounted.current || isAbort(error)) return
        setStatus('Workspace policy saved. Existing team grants and per-diagram delegation were invalidated.')
        setProblem('Could not reload the latest policy. Reload to verify.')
      }
    } catch (error) {
      if (!mounted.current || isAbort(error)) return
      setConfirming(false)
      if (error instanceof ConflictError) {
        setStale(true)
        setProblem('Policy changed elsewhere. Your update was not saved. Reload the latest policy before saving again.')
      } else if (error instanceof SignInNeeded) {
        setProblem('Your session expired. Sign out and sign in again.')
      } else {
        setProblem('Could not save Workspace policy. Reload to check the current policy and try again.')
      }
    } finally {
      if (mounted.current) setSaving(false)
    }
  }

  return (
    <section>
      <h2>Workspace MCP policy</h2>
      {loading && !policy && <p role="status">Loading Workspace policy…</p>}
      {problem && (
        <p role="alert">
          {problem}{' '}
          <button type="button" className="link-button" disabled={disabled || saving || loading} onClick={reload}>
            Reload policy
          </button>
        </p>
      )}
      {status && <p role="status">{status}</p>}
      {policy && (
        <>
          <p>Workspace · <strong><bdi>{policy.domain}</bdi></strong></p>
          {!policy.canManage ? (
            <>
              <p>Access · <strong>{labelFor(policy.access)}</strong> — {ACCESS_OPTIONS.find(option => option.value === policy.access)?.description}</p>
              <p>Decisions · <strong>{policy.decisions && policy.access !== 'off' ? 'Allowed' : 'Off'}</strong> · Draft proposals · <strong>{policy.proposals && policy.access !== 'off' ? 'Allowed' : 'Off'}</strong></p>
              <p>Only Workspace admins can change this policy.</p>
            </>
          ) : (
            <fieldset className="draft-checks" disabled={locked}>
              <legend>Manage team access</legend>
              <label>Team diagram access
                <select id="mcp-policy-access" value={access} onChange={event => edit(() => setAccess(event.target.value as TeamAccess))}>
                  {ACCESS_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </label>
              {ACCESS_OPTIONS.map(option => (
                <p key={option.value} className="draft-reason"><strong>{option.label}</strong> · {option.description}</p>
              ))}
              <label>
                <span>
                  <input id="mcp-policy-decisions" type="checkbox" checked={decisions} onChange={event => edit(() => setDecisions(event.target.checked))} />{' '}
                  Allow selected accepted decisions
                </span>
                <span className="draft-reason">{access === 'readers' ? 'Owners and authorized readers can select individual statements to share.' : 'Only owners can select individual statements to share.'}</span>
              </label>
              <label>
                <span>
                  <input id="mcp-policy-proposals" type="checkbox" checked={proposals} onChange={event => edit(() => setProposals(event.target.checked))} />{' '}
                  Allow draft proposals with team context
                </span>
                <span className="draft-reason">Allows draft and proposal tools when team diagrams are included.</span>
              </label>
              <p className="draft-reason">All changes invalidate existing team grants and per-diagram delegation.</p>
              {confirming ? (
                <div className="draft-checks" role="region" aria-label="Confirm Workspace policy change">
                  <p>
                    Save <strong>{labelFor(access)}</strong> access, decisions <strong>{decisions ? 'on' : 'off'}</strong>, and proposals <strong>{proposals ? 'on' : 'off'}</strong>?
                    This will immediately invalidate existing team grants and per-diagram delegation.
                  </p>
                  <div className="mcp-actions">
                    <button type="button" className="button" disabled={locked} onClick={() => setConfirming(false)}>Cancel</button>
                    <button type="button" className="button button--primary" disabled={locked || stale} onClick={() => void save()}>
                      {saving ? 'Saving…' : 'Confirm and save'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mcp-actions">
                  {dirty && <button type="button" className="button" disabled={locked} onClick={() => { apply(policy); setStatus('') }}>Reset</button>}
                  <button type="button" className="button button--primary" disabled={locked || !dirty || stale} onClick={() => setConfirming(true)}>
                    Review and save
                  </button>
                </div>
              )}
            </fieldset>
          )}
        </>
      )}
    </section>
  )
}
