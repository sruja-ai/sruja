import { Check, Copy } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { fetchTeamShare, linkTo, shareRefusalReason, endOwnedShare, endTeamShare } from '../io/share.ts'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { copyText } from '../io/systemClipboard.ts'
import { forgetShareOfShare } from '../io/shareRecords.ts'
import { forgetOrigin, originOf, teamLinkRecordOf } from '../state/teamLinks.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { Dialog } from './Dialog.tsx'
import { worksUntil } from './share.ts'
import { addChannel, loadTeamHooks, removeChannel, testChannel } from './shareFlows.ts'
import type { HooksSaid } from './shareFlows.ts'
import type { TeamHooks } from './share.ts'

/**
 * The settings of one link, opened from a row of the Library or from Publish: when it stops working,
 * and the actions that link supports — its title and lifetime where this browser publishes from it,
 * the channels it is told on, and a stop that asks first. A change to the title or the lifetime takes
 * effect on the next publish, and the sheet says so.
 */

/** What the sheet is told of the link it opens. */
export type LinkSettingsRow = {
  id: string
  /** `team` for a team link, `link` for one made for anyone. */
  mode: 'team' | 'link'
  title: string
  expiresAt: string
}

const COPIED_FOR = 2000

/** The channels a publish is told on (W.4). The owner sets them, on their own link only; the url of
   a channel is a secret the service keeps, so a channel is named by its host and last four alone. */
export function HooksBlock({
  hooks,
  onUrl,
  onAdd,
  onTest,
  onRemove,
}: {
  hooks: TeamHooks
  onUrl: (url: string) => void
  onAdd: () => void
  onTest: (n: number) => void
  onRemove: (n: number) => void
}) {
  return (
    <div className="share__hooks">
      <p className="share__note">
        <strong>Tell a channel</strong>
      </p>
      <label className="field">
        <span className="field__label">Incoming webhook URL</span>
        <input id="settings-hook-url" className="text-input" value={hooks.url} onChange={(event) => onUrl(event.target.value)} />
      </label>
      <button type="button" className="button" disabled={hooks.adding === true} onClick={onAdd}>
        {hooks.adding === true ? 'Adding…' : 'Add'}
      </button>
      {hooks.list.map((hook) => (
        <div key={hook.n} className="share__hook">
          <span className="share__hook-name">
            {hook.host} ····{hook.last4}
          </span>
          <button type="button" className="button" onClick={() => onTest(hook.n)}>
            Send a test
          </button>
          <button type="button" className="button" onClick={() => onRemove(hook.n)}>
            Remove
          </button>
          {hook.disabled && <p className="share__note is-warning">A hook that misses three times in a row is switched off.</p>}
        </div>
      ))}
      {hooks.trouble != null && (
        <p className="share__note is-warning" role="status">
          {hooks.trouble}
        </p>
      )}
    </div>
  )
}

export function LinkSettings({ row, onClose }: { row: LinkSettingsRow; onClose: () => void }) {
  const isTeam = row.mode === 'team'
  // The record is read once, where the sheet opens: the sheet stands alone while it is open, and a
  // fresh one is made the next time it is asked for.
  const record = teamLinkRecordOf(row.id)
  const owner = record !== null
  // What the service says of a team link: how far it has come, and when it stops. Read where it can be.
  const [info, setInfo] = useState<{ expiresAt: string; title: string; version?: number } | null>(null)
  const [trouble, setTrouble] = useState<string | null>(null)
  // The title and lifetime of the owner's own link, as the next publish would send them: taken from
  // the record where the sheet opens, and the person's own from there on.
  const [title, setTitle] = useState(() => record?.title ?? '')
  const [days, setDays] = useState<30 | 90 | 365>(() => record?.days ?? 90)
  const [hooks, setHooks] = useState<TeamHooks | null>(null)
  // The stop asks first: it cannot be undone.
  const [stopping, setStopping] = useState(false)
  const [ending, setEnding] = useState(false)
  const [copied, setCopied] = useState<'idle' | 'copied' | 'refused'>('idle')
  // The asks of the channels, counted: the newest ask is the one whose answer lands, so a slow load
  // cannot set down a list older than a mutation just applied, however late its answer comes.
  const asks = useRef(0)

  /** Makes one ask of the channels: its answer lands only while it is still the newest one, and the
      field is cleared only while it still holds what the ask sent. */
  const askHooks = (run: (say: HooksSaid) => Promise<void>) => {
    const at = ++asks.current
    void run((said) => {
      if (at !== asks.current) return
      setHooks((current) => (current === null ? said : { ...said, url: said.url === '' && current.url !== '' ? current.url : said.url }))
    })
  }

  useEffect(() => {
    let live = true
    if (isTeam && firebaseAuth().available) {
      void (async () => {
        const token = await firebaseAuth().idToken()
        if (!token || !live) return
        const heard = await fetchTeamShare(row.id, token)
        if (!live) return
        if (heard.ok) setInfo(heard.value)
        else setTrouble(shareRefusalReason(heard.reason, 'open'))
        if (heard.ok && record === null) setTitle(heard.value.title || row.title)
      })()
      if (record !== null) askHooks((say) => loadTeamHooks(row.id, say))
    }
    return () => {
      live = false
    }
    // The record is read once, where the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [row.id])

  useEffect(() => {
    if (copied !== 'copied') return
    const timer = setTimeout(() => setCopied('idle'), COPIED_FOR)
    return () => clearTimeout(timer)
  }, [copied])

  const url = row.mode === 'team' ? linkTo(window.location.href, { id: row.id, key: null }) : null
  const until = info?.expiresAt ?? row.expiresAt
  const isThisDiagramsOwn = originOf(useDiagrams.getState().id)?.share === row.id

  const stop = async () => {
    setEnding(true)
    setTrouble(null)
    if (isThisDiagramsOwn && isTeam) {
      // This diagram's own link goes the way the Share sheet stops it: the origin this browser kept goes too.
      const token = await firebaseAuth().idToken()
      if (!token) {
        setEnding(false)
        setTrouble('Sign in with a Google Workspace account to stop a team link.')
        return
      }
      const ended = await endTeamShare(row.id, token)
      if (!ended.ok) {
        setEnding(false)
        setTrouble(shareRefusalReason(ended.reason, 'stop'))
        return
      }
      forgetOrigin(useDiagrams.getState().id)
      onClose()
      return
    }
    const token = await firebaseAuth().idToken()
    if (!token) {
      setEnding(false)
      setTrouble('Sign in to stop this link.')
      return
    }
    const ended = isTeam ? await endTeamShare(row.id, token) : await endOwnedShare(row.id, token)
    if (!ended.ok) {
      setEnding(false)
      setTrouble(shareRefusalReason(ended.reason, 'stop'))
      return
    }
    // The note this browser kept of the link goes too, so neither the line under the name nor the
    // Share sheet can offer to bring back what was stopped.
    forgetShareOfShare(row.id)
    onClose()
  }

  const copy = async () => {
    if (url === null) return
    const ok = await copyText(url)
    setCopied(ok ? 'copied' : 'refused')
  }

  return (
    <Dialog title="Link settings" onClose={onClose}>
      <div className="share">
        {/* A team link opens by its id, so it can be copied from here. An anonymous one opens by its
           key, which only the browser that made it has: a link without the key is a link nobody can
           open, so none is shown or copied from a row. */}
        {url !== null && (
          <label className="field">
            <span className="field__label">The link</span>
            {/* Selected as a whole on focus, so the usual keys copy it where the browser will not be asked to. */}
            <input id="settings-link" className="text-input share__link" readOnly value={url} onFocus={(event) => event.currentTarget.select()} />
          </label>
        )}
        <p className="share__note">{worksUntil(until)}</p>
        {info !== null && isTeam && info.version !== undefined && (
          <p className="share__note">Version {info.version} is what your team opens.</p>
        )}

        {isTeam && owner && (
          <>
            <label className="field">
              <span className="field__label">Title</span>
              <input id="settings-title" className="text-input" maxLength={200} value={title} onChange={(event) => setTitle(event.target.value)} />
            </label>
            <label className="field">
              <span className="field__label">How long the link works</span>
              <select id="settings-days" className="text-input" value={days} onChange={(event) => setDays(Number(event.target.value) as 30 | 90 | 365)}>
                <option value={30}>30 days</option>
                <option value={90}>90 days</option>
                <option value={365}>365 days</option>
              </select>
            </label>
            <p className="share__note">A change to the title or the lifetime takes effect on the next publish.</p>
            {hooks !== null && (
              <HooksBlock
                hooks={hooks}
                onUrl={(url) => setHooks((current) => (current ? { ...current, url } : current))}
                onAdd={() => hooks && askHooks((say) => addChannel({ id: row.id, hooks }, say))}
                onTest={(n) => hooks && askHooks((say) => testChannel({ id: row.id, n, hooks }, say))}
                onRemove={(n) => hooks && askHooks((say) => removeChannel({ id: row.id, n, hooks }, say))}
              />
            )}
          </>
        )}

        {trouble !== null && (
          <p className="share__note is-warning" role="status">
            {trouble}
          </p>
        )}

        <div className="dialog__actions">
          {stopping ? (
            <>
              <p className="share__note" role="status">
                {isTeam
                  ? 'Stop this team link? Teammates and watchers will no longer be able to open it.'
                  : 'Stop this link? Anyone who has it will no longer be able to open the diagram.'}
              </p>
              <button type="button" className="button" onClick={() => setStopping(false)}>
                Keep it
              </button>
              <span className="dialog__spacer" />
              <button type="button" className="button button--danger" disabled={ending} onClick={() => void stop()}>
                {ending ? 'Stopping…' : 'Stop the link'}
              </button>
            </>
          ) : (
            <>
              {url !== null && (
                <button type="button" className="button" onClick={() => void copy()}>
                  {copied === 'copied' ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                  {copied === 'copied' ? 'Copied' : 'Copy link'}
                </button>
              )}
              <span className="dialog__spacer" />
              <button type="button" className="button" onClick={() => setStopping(true)}>
                Stop sharing
              </button>
            </>
          )}
        </div>
        {copied !== 'idle' && (
          <span className={copied === 'refused' ? 'share__note is-warning' : 'share__note'} role="status">
            {copied === 'copied' && 'The link is on the clipboard. Paste it anywhere.'}
            {copied === 'refused' && 'The browser would not let the link be copied. Select it in the box and copy it yourself.'}
          </span>
        )}
      </div>
    </Dialog>
  )
}
