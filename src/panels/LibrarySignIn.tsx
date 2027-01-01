import { Suspense, useState } from 'react'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import type { Account } from '../state/account.ts'
import { keepDialogFocus } from './keepDialogFocus.ts'
import { lazyPart, PART_UNAVAILABLE_MSG } from './lazyPart.ts'

const SignInButtons = lazyPart(() => import('./SignInButtons.tsx').then(part => ({ default: part.SignInButtons })))

/** Keep the provider click free of downloads so the browser can open its popup immediately. */
export function LibrarySignIn({ account, checkAgain }: { account: Account; checkAgain: () => void }) {
  const [step, setStep] = useState<'idle' | 'loading' | 'ready' | 'failed'>('idle')
  if (account.state === 'checking' || account.state === 'unknown') return <p role="status">Checking your sign-in…</p>
  if (account.state === 'unreachable') return (
    <p className="share__note is-warning" role="alert">
      We could not check whether you are signed in. Check the connection.{' '}
      <button type="button" className="text-button" onClick={checkAgain}>Try again</button>
    </p>
  )

  const prepare = async () => {
    if (step === 'loading') return
    setStep('loading')
    try {
      await firebaseAuth().prepareSignIn?.()
      setStep('ready')
    } catch {
      setStep('failed')
    }
  }

  return (
    <div className="share__mine" data-testid="my-links-signed-out" ref={keepDialogFocus}>
      <p className="dialog__text">Sign in to see your links and your team’s Workspace directory.</p>
      <button type="button" className="button" aria-expanded={step === 'ready'} aria-disabled={step === 'loading'}
        onClick={() => step === 'ready' ? setStep('idle') : void prepare()}>
        {step === 'loading' ? 'Preparing sign-in…' : 'Sign in'}
      </button>
      {step === 'failed' && <p className="share__note is-warning" role="alert">{PART_UNAVAILABLE_MSG}</p>}
      {step === 'ready' && <Suspense fallback={<p role="status">Loading sign-in…</p>}><SignInButtons /></Suspense>}
    </div>
  )
}
