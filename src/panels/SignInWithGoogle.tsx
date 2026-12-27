import { useState } from 'react'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { signInErrorMessage } from '../io/signInError.ts'
import { keepDialogFocus } from './keepDialogFocus.ts'
import { scrollMessageIntoView } from './scrollMessageIntoView.ts'

/** Google's mark, in its four colours, as its sign-in branding asks. Nothing in the app reads it; it is a picture. */
function GoogleG() {
  return (
    <svg className="share__google-g" width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  )
}

/**
 * Google's branded sign-in button, with the reason below it when a sign-in did not finish. `then` runs only after a
 * sign-in, because the callers reload with it and that would remove the reason. `quiet` uses Google's dark button on a
 * dark sheet, for a sign-in that is not the sheet's main action.
 */
export function SignInWithGoogle({ then, quiet = false }: { then?: () => void; quiet?: boolean }) {
  const [pending, setPending] = useState(false)
  const [trouble, setTrouble] = useState<string | null>(null)

  const signIn = async () => {
    if (pending) return
    setPending(true)
    setTrouble(null)
    try {
      if (await firebaseAuth().signInWithGoogle()) then?.()
    } catch (error) {
      setTrouble(signInErrorMessage(error))
    } finally {
      setPending(false)
    }
  }

  // Spans, because the Share sheet puts this inside a label.
  return (
    <span className="share__sign-in" ref={keepDialogFocus}>
      {/* `aria-disabled`, because a `disabled` button would lose the focus while Google's window is open. */}
      <button
        type="button"
        className={quiet ? 'share__google is-quiet' : 'share__google'}
        data-testid="sign-in"
        aria-disabled={pending}
        onClick={() => void signIn()}
      >
        <GoogleG />
        {pending ? 'Signing in…' : 'Sign in with Google'}
      </button>
      {trouble !== null && <span className="share__note is-warning" role="alert" ref={scrollMessageIntoView}>{trouble}</span>}
    </span>
  )
}
