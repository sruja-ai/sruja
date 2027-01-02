import { endOwnedShare, endTeamShare } from '../io/ownedShares.ts'
import { Check, ChevronDown, ChevronUp, Link2 } from 'lucide-react'
import { Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { fetchTeamShare, linkTo, shareRefusalReason } from '../io/share.ts'
import { firebaseAuth, ownerOf } from '../io/firebaseAuth.ts'
import { copyText } from '../io/systemClipboard.ts'
import { forgetShareOfShare } from '../io/shareRecords.ts'
import { forgetOrigin, forgetTeamLinkRecord, originOf, ownedRecordOf } from '../state/teamLinks.ts'
import { useDiagrams } from '../state/diagrams.ts'
import './link-settings.css'
import { Dialog } from './Dialog.tsx'
import { lazyPart } from './lazyPart.ts'
import type { ReactNode } from 'react'
import type { LinkAccessState } from './useLinkAccess.ts'
import { teamPublishPrefs, setTeamPublishPrefs } from './teamPublishPrefs.ts'
import type { TeamPublishPrefs } from './teamPublishPrefs.ts'
import { DirectoryListingControl } from './DirectoryListingControl.tsx'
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
const LinkAccess = lazyPart(() => import('./LinkAccessControl.tsx').then((module) => ({ default: module.LinkAccess })))

const HOOK_HELP_ID = 'settings-hook-help'
const HOOK_GUIDE_ID = 'settings-hook-guide'

/** The channels a publish is told on (W.4). The owner sets them, on their own link only; the url of
   a channel is a secret the service keeps, so a channel is named by its host and last four alone. */
export function HooksBlock({
  hooks,
  paused,
  onUrl,
  onAdd,
  onTest,
  onRemove,
}: {
  hooks: TeamHooks
  paused?: boolean
  onUrl: (url: string) => void
  onAdd: () => void
  onTest: (n: number) => void
  onRemove: (n: number) => void
}) {
  const group = useRef<HTMLDivElement>(null)
  const [guideOpen, setGuideOpen] = useState(false)
  return (
    <div className="share__hooks share__mine" ref={group} tabIndex={-1}>
      <p className="share__note">
        <strong>Tell a channel</strong>
      </p>
      {paused ? (
        <>
          <p className="share__note">Channels are paused while this link is for named people.</p>
          <p className="share__note">
            Channels post publish announcements only, not personal review requests, and grant no diagram access.
          </p>
        </>
      ) : (
        <>
          <p className="share__note" id={HOOK_HELP_ID}>
            Post publish updates (title, publisher email, optional note, changes, and link — never the diagram body) to
            Slack, Microsoft Teams Workflows, Google Chat, or Azure Logic Apps (up to 3 channels). Announcements are not
            personal review requests and grant no diagram access.
          </p>
          <label className="field">
            <span className="field__label">Incoming webhook URL</span>
            <input
              id="settings-hook-url" className="text-input" type="url" autoComplete="off" spellCheck={false}
              aria-describedby={HOOK_HELP_ID} placeholder="https://hooks.slack.com/services/…"
              value={hooks.url} onChange={(event) => onUrl(event.target.value)}
            />
          </label>
          <div className="share__row">
            <button type="button" className="button" disabled={hooks.adding === true} onClick={onAdd}>
              {hooks.adding === true ? 'Adding…' : 'Add'}
            </button>
            <button type="button" className="button" aria-expanded={guideOpen} aria-controls={HOOK_GUIDE_ID} onClick={() => setGuideOpen((open) => !open)}>
              {guideOpen ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
              Setup and what gets sent
            </button>
          </div>
          {guideOpen && (
            <ul id={HOOK_GUIDE_ID} className="share__list share__note">
              <li><strong>Slack:</strong> Create an incoming webhook for the channel and paste its <code>hooks.slack.com</code> URL.</li>
              <li><strong>Microsoft Teams Workflows and Azure Logic Apps:</strong> For an HTTPS trigger on a <code>.logic.azure.com</code> host, configure the workflow to accept JSON <code>{'{ "text": "..." }'}</code>. Current Teams Workflows URLs may use another host or payload format and are not guaranteed to work. If the URL is refused or the test message doesn’t arrive, copy and share the diagram link instead.</li>
              <li><strong>Google Chat:</strong> Add a webhook to the space and paste its <code>chat.googleapis.com</code> URL.</li>
              <li><strong>Privacy:</strong> Only HTTPS URLs on supported hosts are accepted. Full URLs stay on the server; only the host and last four characters appear here.</li>
              <li><strong>What gets sent:</strong> After a new version is saved (not the first publish), Sruja posts JSON <code>{'{ "text": "..." }'}</code> with the title, version, publisher email, optional note, up to 20 change-summary lines (plus a count of remaining lines), and a link to open where it changed.</li>
              <li><strong>Tests and pauses:</strong> <strong>Send a test</strong> posts <code>Test from Sruja. Updates to {'<title>'} will be told here.</code> right away. Three missed publish updates in a row turn a channel off; remove and re-add it to turn it back on.</li>
            </ul>
          )}
        </>
      )}
      {hooks.list.map((hook, index) => (
        <div key={hook.n} className="share__hook share__row">
          <span className="share__hook-name">
            {hook.host} ····{hook.last4}
          </span>
          {!paused && <button type="button" className="button" onClick={() => onTest(hook.n)}>
            Send a test
          </button>}
          <button type="button" className="button" onClick={() => {
            const rows = group.current?.querySelectorAll('.share__hook')
            const next = rows?.[index + 1] ?? rows?.[index - 1]
            const target = next?.querySelector('button') ?? group.current?.querySelector('input') ?? group.current
            target?.focus()
            onRemove(hook.n)
          }}>
            Remove
          </button>
          {hook.disabled && <p className="share__note is-warning">Turned off after three missed updates. Remove and add a working URL again to turn it back on.</p>}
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
  if (row.mode !== 'team') return <LinkSettingsBody row={row} onClose={onClose} />
  return (
    <Suspense fallback={null}>
      <LinkAccess id={row.id} renderUnavailable={(notice) => <LinkSettingsBody row={row} onClose={onClose} controls={notice} />}>
        {(access, controls) => <LinkSettingsBody row={row} onClose={onClose} access={access} controls={controls} />}
      </LinkAccess>
    </Suspense>
  )
}

export function LinkSettingsBody({ row, onClose, access, controls }: {
  row: LinkSettingsRow; onClose: () => void; access?: LinkAccessState; controls?: ReactNode
}) {
  const isTeam = row.mode === 'team'
  const owner = access?.access?.part === 'owner'
  const uid = access?.uid ?? null
  const signIn = access?.signIn ?? null
  const record = owner ? ownedRecordOf(row.id) : null
  const [draft, setDraft] = useState<{ id: string; uid: string; prefs: TeamPublishPrefs } | null>(null)
  const prefs = draft?.id === row.id && draft.uid === uid ? draft.prefs : uid ? teamPublishPrefs(row.id, uid) : {}
  const updatePrefs = (edit: TeamPublishPrefs) => {
    if (!owner || uid === null) return
    const next = { ...prefs, ...teamPublishPrefs(row.id, uid), ...edit }
    setDraft({ id: row.id, uid, prefs: next })
    setTeamPublishPrefs(row.id, uid, next)
  }
  // What the service says of a team link: how far it has come, and when it stops. Read where it can be.
  const [details, setDetails] = useState<{ id: string; signIn: string; info?: { expiresAt: string; title: string; version?: number }; trouble?: string } | null>(null)
  const shownDetails = details?.id === row.id && details.signIn === signIn ? details : null
  const info = access?.denied ? null : shownDetails?.info ?? null
  const [trouble, setTrouble] = useState<string | null>(null)
  const [channels, setChannels] = useState<{ id: string; signIn: string | null; hooks: TeamHooks } | null>(null)
  const hooks = channels?.id === row.id && channels.signIn === signIn ? channels.hooks : null
  const retryAccess = useRef(access?.retry)
  useEffect(() => { retryAccess.current = access?.retry }, [access?.retry])
  const onAccessLost = useCallback(() => {
    setDetails(null)
    setChannels(null)
    retryAccess.current?.('access-lost')
  }, [])
  // The stop asks first: it cannot be undone.
  const [stoppingFor, setStoppingFor] = useState<string | null>(null)
  const stopKey = isTeam ? signIn : row.id
  const stopping = stopKey !== null && stoppingFor === stopKey
  const stopButton = useRef<HTMLButtonElement>(null)
  const focusKeep = useCallback((button: HTMLButtonElement | null) => { button?.focus() }, [])
  const [ending, setEnding] = useState(false)
  const [copied, setCopied] = useState<'idle' | 'copied' | 'refused'>('idle')
  // The asks of the channels, counted: the newest ask is the one whose answer lands, so a slow load
  // cannot set down a list older than a mutation just applied, however late its answer comes.
  const asks = useRef(0)

  /** Makes one ask of the channels: its answer lands only while it is still the newest one, and the
      field is cleared only while it still holds what the ask sent. */
  const askHooks = useCallback((run: (say: HooksSaid) => Promise<void>) => {
    const at = ++asks.current
    void run((said, refusal) => {
      if (at !== asks.current || signIn !== ownerOf(firebaseAuth().current())) return
      if (refusal === 'restricted') {
        onAccessLost()
        return
      }
      setChannels((previous) => {
        const current = previous?.signIn === signIn && previous.id === row.id ? previous.hooks : null
        return { id: row.id, signIn, hooks: current === null ? said : { ...said, url: said.url === '' && current.url !== '' ? current.url : said.url } }
      })
    })
  }, [onAccessLost, row.id, signIn])

  const invalidateHooks = useCallback(() => { asks.current++ }, [])

  useEffect(() => {
    let live = true
    if (isTeam && signIn && !access?.denied) {
      void (async () => {
        const token = await firebaseAuth().idToken()
        if (!token || !live) return
        const heard = await fetchTeamShare(row.id, token)
        if (!live || signIn !== ownerOf(firebaseAuth().current())) return
        if (!heard.ok && heard.reason === 'restricted') onAccessLost()
        else setDetails({ id: row.id, signIn, ...(heard.ok ? { info: heard.value } : { trouble: shareRefusalReason(heard.reason, 'open') }) })
      })()
    }
    return () => {
      live = false
    }
  }, [access?.denied, isTeam, onAccessLost, row.id, signIn])

  useEffect(() => {
    if (owner) askHooks((say) => loadTeamHooks(row.id, say))
    return invalidateHooks
  }, [askHooks, invalidateHooks, owner, row.id])

  useEffect(() => {
    if (copied !== 'copied') return
    const timer = setTimeout(() => setCopied('idle'), COPIED_FOR)
    return () => clearTimeout(timer)
  }, [copied])

  const url = row.mode === 'team' ? linkTo(window.location.href, { id: row.id, key: null }) : null
  const until = info?.expiresAt ?? row.expiresAt

  const stop = async () => {
    setEnding(true)
    setTrouble(null)
    const diagramId = useDiagrams.getState().id
    const ownOrigin = isTeam && originOf(diagramId)?.share === row.id
    const stoppingOwner = ownerOf(firebaseAuth().current())
    // A check of the sign-in that throws must not leave the sheet saying Stopping… for good: say what
    // happened instead, and let another press try.
    let token: string | null
    try {
      token = await firebaseAuth().idToken()
    } catch {
      setEnding(false)
      if (stoppingOwner === ownerOf(firebaseAuth().current())) {
        setTrouble('Your sign-in could not be checked, so this link was not stopped. Check the connection, then try again.')
      }
      return
    }
    if (stoppingOwner !== ownerOf(firebaseAuth().current())) {
      setEnding(false)
      if (firebaseAuth().current() === null) {
        setTrouble(ownOrigin ? 'Sign in to stop this team link.' : 'Sign in to stop this link.')
      }
      return
    }
    if (!token) {
      setEnding(false)
      setTrouble(ownOrigin ? 'Sign in to stop this team link.' : 'Sign in to stop this link.')
      return
    }
    const ended = isTeam ? await endTeamShare(row.id, token) : await endOwnedShare(row.id, token)
    if (!ended.ok) {
      setEnding(false)
      if (isTeam && ended.status === 403 && signIn === ownerOf(firebaseAuth().current())) {
        setStoppingFor(null)
        onAccessLost()
      } else setTrouble(shareRefusalReason(ended.reason, 'stop'))
      return
    }
    // The note this browser kept of the link goes too, so neither the line under the name nor the
    // Share sheet can offer to bring back what was stopped.
    if (isTeam && uid) forgetTeamLinkRecord(row.id, uid)
    if (ownOrigin) forgetOrigin(diagramId)
    else forgetShareOfShare(row.id)
    onClose()
  }

  const copy = async () => {
    if (url === null) return
    const ok = await copyText(url)
    setCopied(ok ? 'copied' : 'refused')
  }

  return (
    <Dialog title="Link settings" onClose={onClose}>
      <div className="share link-settings">
        <div className="link-settings__info">
          {(!isTeam || owner || info) && <strong>{info?.title || row.title}</strong>}
          <p className="share__note">
            {worksUntil(until)} {info?.version !== undefined && <>Version {info.version} is what your team opens.</>}
          </p>
        </div>
        {!isTeam && <p className="share__note">Anyone with the original link can open the diagram while the link is active. You’ll need the original link to share it again.</p>}
        {controls}
        {owner && (
          <details className="link-settings__more">
            <summary>Publishing settings</summary>
            <div className="share">
              <label className="field">
                <span className="field__label">Title</span>
                <input id="settings-title" className="text-input" maxLength={200} value={prefs.title ?? (record?.title || info?.title || row.title)} onChange={(event) => updatePrefs({ title: event.target.value })} />
              </label>
              <label className="field">
                <span className="field__label">How long the link works</span>
                <select id="settings-days" className="text-input" value={prefs.days ?? ''} onChange={(event) => updatePrefs({ days: event.target.value ? Number(event.target.value) as 30 | 90 | 365 : undefined })}>
                  <option value="">Keep current lifetime</option>
                  <option value={30}>30 days</option>
                  <option value={90}>90 days</option>
                  <option value={365}>365 days</option>
                </select>
              </label>
              <p className="share__note">A change to the title or the lifetime takes effect on the next publish.</p>
              {!access?.access?.owned?.personalTeam && hooks !== null && (
                <HooksBlock
                  paused={access?.access?.owned?.audience === 'named'}
                  hooks={hooks}
                  onUrl={(url) => setChannels((current) => current ? { ...current, hooks: { ...current.hooks, url } } : current)}
                  onAdd={() => hooks && askHooks((say) => addChannel({ id: row.id, hooks }, say))}
                  onTest={(n) => hooks && askHooks((say) => testChannel({ id: row.id, n, hooks }, say))}
                  onRemove={(n) => hooks && askHooks((say) => removeChannel({ id: row.id, n, hooks }, say))}
                />
              )}
            </div>
          </details>
        )}

        {owner && !access?.access?.owned?.personalTeam && <DirectoryListingControl key={`directory:${signIn}`} id={row.id} onAccessLost={onAccessLost} />}

        {(!isTeam || owner) && (
          <button ref={stopButton} type="button" className="button button--quiet link-settings__stop" aria-disabled={stopping} onClick={() => setStoppingFor(stopKey)}>
            Stop sharing
          </button>
        )}
      </div>
      <div className="link-settings__footer">
        {!access?.denied && (trouble ?? shownDetails?.trouble) && (
          <p className="share__note is-warning" role="status">
            {trouble ?? shownDetails?.trouble}
          </p>
        )}

        {/* Anonymous links require a key that the Library does not have. */}
        {url !== null && copied === 'refused' && (
          <input id="settings-link" aria-label="The link" className="text-input share__link" readOnly value={url} onFocus={(event) => event.currentTarget.select()} />
        )}
        {copied !== 'idle' && (
          <span className={copied === 'refused' ? 'share__note is-warning' : 'visually-hidden'} role="status">
            {copied === 'copied' && 'The link is on the clipboard. Paste it anywhere.'}
            {copied === 'refused' && 'The browser would not let the link be copied. Select it in the box and copy it yourself.'}
          </span>
        )}
        <div className="dialog__actions">
          {stopping && (!isTeam || owner) ? (
            <>
              <p className="share__note" role="status">
                {isTeam
                  ? 'Stop this team link? Teammates and watchers will no longer be able to open it.'
                  : 'Stop this link? Anyone who has it will no longer be able to open the diagram.'}
              </p>
              <button type="button" className="button" ref={focusKeep} onClick={() => { stopButton.current?.focus(); setStoppingFor(null) }}>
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
                  {copied === 'copied' ? <Check size={14} aria-hidden="true" /> : <Link2 size={16} aria-hidden="true" />}
                  {copied === 'copied' ? 'Copied' : 'Copy link'}
                </button>
              )}
              <button type="button" className="button button--primary" onClick={onClose}>Done</button>
            </>
          )}
        </div>
      </div>
    </Dialog>
  )
}
