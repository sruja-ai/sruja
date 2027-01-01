import { useEffect, useState } from 'react'
import { firebaseAuth, ownerOf } from './io/firebaseAuth.ts'
import { restrictedImage } from './io/restricted.ts'
import './restrictedViewer.css'

type Picture = Awaited<ReturnType<typeof restrictedImage>>

/** The viewer never imports the picture into the Library or starts editor navigation. */
export function RestrictedViewer({ id }: { id: string }) {
  const auth = firebaseAuth()
  const [account, setAccount] = useState(ownerOf(auth.current()))
  const [attempt, setAttempt] = useState(0)
  useEffect(() => auth.whenChanged(who => setAccount(ownerOf(who))), [auth])
  return <Viewer key={JSON.stringify([id, account, attempt])} id={id} account={account} retry={() => setAttempt(n => n + 1)} />
}

function Viewer({ id, account, retry }: { id: string; account: string | null; retry: () => void }) {
  const auth = firebaseAuth()
  const [picture, setPicture] = useState<Picture>()
  const [busy, setBusy] = useState(!!account)
  const [problem, setProblem] = useState(false)
  const [large, setLarge] = useState(false)
  useEffect(() => {
    const changed = () => location.reload()
    window.addEventListener('hashchange', changed)
    return () => window.removeEventListener('hashchange', changed)
  }, [])
  useEffect(() => {
    if (!account) return
    let active = true
    void restrictedImage(id).then(value => {
      if (active) setPicture(value)
    }).catch(() => {
      if (active) setProblem(true)
    }).finally(() => {
      if (active) setBusy(false)
    })
    return () => { active = false }
  }, [id, account])

  async function signIn() {
    setBusy(true)
    try {
      if (await auth.signInWithGoogle()) retry()
    } catch {
      setProblem(true)
    } finally {
      setBusy(false)
    }
  }
  return <main className="restricted-view">
    <header>
      <strong>Sruja · Restricted drawing</strong>
      {picture && <button onClick={() => setLarge(!large)}>{large ? 'Fit drawing' : 'Actual size'}</button>}
      {auth.available && <button disabled={busy} onClick={() => void signIn()}>{account ? 'Switch Google account' : 'Sign in with Google'}</button>}
    </header>
    {picture ? <>
      <h1>{picture.title}</h1>
      <div><img src={picture.image} alt={picture.title || 'Shared architecture drawing'} className={large ? '' : 'fit'} /></div>
    </> : <section aria-live="polite">
      <h1>{busy ? 'Opening drawing…' : 'Only invited viewers can open this drawing'}</h1>
      {!busy && <p>{!auth.available ? 'Google sign-in is unavailable here.' : problem
        ? 'Check your connection and use the Google account that was invited. The link may have expired or access may have ended.'
        : 'Sign in with the Google account that was invited.'}</p>}
      {problem && account && <button disabled={busy} onClick={retry}>Try again</button>}
    </section>}
  </main>
}
