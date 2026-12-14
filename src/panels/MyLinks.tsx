import { useCallback, useEffect, useState } from 'react'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import type { SignedIn } from '../io/firebaseAuth.ts'
import { endTeamShare, whyNot } from '../io/share.ts'

/*
 * The list of shares this person made on any device, once they sign in. Anonymous notes kept only in this browser
 * stay under `sruja:shares` and are not listed here.
 */

export type Listed = { id: string; title: string; mode: 'link' | 'team'; expiresAt: string; updatedAt: string }

export function MyLinks({ onOpen }: { onOpen?: (id: string) => void }) {
  const [who, setWho] = useState<SignedIn | null>(() => firebaseAuth().current())
  const [rows, setRows] = useState<Listed[]>([])
  const [said, setSaid] = useState<string | null>(null)

  useEffect(() => firebaseAuth().whenChanged(setWho), [])

  const load = useCallback(async () => {
    if (!who) {
      setRows([])
      return
    }
    const token = await firebaseAuth().idToken()
    if (!token) return
    const response = await fetch(`${(import.meta.env.VITE_SHARE_SERVICE as string | undefined) ?? ''}/me/shares`, {
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => null)
    if (!response?.ok) {
      setRows([])
      return
    }
    const body = (await response.json().catch(() => null)) as { shares?: Listed[] } | null
    setRows(body?.shares ?? [])
  }, [who])

  useEffect(() => {
    void load()
  }, [load])

  if (!who) {
    return (
      <p className="dialog__text" data-testid="my-links-signed-out">
        Sign in to see the links you made on any device. Links in this browser stay under the diagram list.
      </p>
    )
  }

  return (
    <div className="share__mine" data-testid="my-links">
      <p className="dialog__text">
        Signed in as {who.email ?? who.uid}
        {who.hd ? ` (Workspace ${who.hd})` : ''}. Team links are stored so signed-in teammates can open them — we can read those.
      </p>
      {rows.length === 0 ? (
        <p className="share__note">No links yet.</p>
      ) : (
        <ul className="share__list">
          {rows.map((one) => (
            <li key={one.id}>
              <button type="button" className="text-button" onClick={() => onOpen?.(one.id)}>
                {one.title || one.id}
              </button>{' '}
              <span className="share__note">
                {one.mode === 'team' ? 'team' : 'anyone with the link'} · until {one.expiresAt.slice(0, 10)}
              </span>{' '}
              <button
                type="button"
                className="text-button"
                onClick={async () => {
                  const token = await firebaseAuth().idToken()
                  if (!token) return
                  const back = await endTeamShare(one.id, token)
                  setSaid(back.ok ? 'Stopped.' : whyNot(back.reason, 'stop'))
                  if (back.ok) await load()
                }}
              >
                Stop
              </button>
            </li>
          ))}
        </ul>
      )}
      {said && (
        <p className="share__note" role="status">
          {said}
        </p>
      )}
    </div>
  )
}
