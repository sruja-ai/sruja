import { firebaseAuth } from '../io/firebaseAuth.ts'
import type { SignedIn } from '../io/firebaseAuth.ts'
import { GITHUB_EMAIL_NOTE, askGithubSignIn, isGithubSignInOn } from '../io/githubSignIn.ts'
import { signInErrorMessage } from '../io/signInError.ts'
import { useUi } from './ui.ts'
import { withInputWatched } from './watchForInput.ts'

const SIGN_IN_TO_OPEN_MSG = 'Sign in to open this team link.'
const WORKSPACE_NEEDS_GOOGLE_MSG = 'This team link is for a Google Workspace, which a GitHub account cannot open. Sign in with Google instead.'

export type SignInAsk = {
  openLink: (isHeard: () => boolean) => Promise<void>
  /** Set once the link is known to be a Workspace link, which a GitHub account cannot open. */
  googleOnly?: true
}

/**
 * Shows a toast that offers the sign-ins, then runs `openLink` once someone is signed in. Pressing a button dismisses the
 * toast, so a sign-in that did not finish shows it again. Otherwise the link could only be tried again by a reload.
 */
export function askToSignIn(ask: SignInAsk, trouble?: string): void {
  const signInWith = (signIn: () => Promise<SignedIn | null>) => () =>
    void withInputWatched(async (isHeard) => {
      let who: SignedIn | null
      try {
        who = await signIn()
      } catch (error) {
        askToSignIn(ask, signInErrorMessage(error))
        return
      }
      if (who) await ask.openLink(isHeard)
      else askToSignIn(ask)
    })
  const { toast } = useUi.getState()
  const message = trouble ?? (ask.googleOnly ? WORKSPACE_NEEDS_GOOGLE_MSG : SIGN_IN_TO_OPEN_MSG)
  const withGoogle = signInWith(() => firebaseAuth().signInWithGoogle())
  if (!ask.googleOnly && isGithubSignInOn()) {
    toast('error', `${message} ${GITHUB_EMAIL_NOTE}`, {
      stays: true,
      action: { label: 'Sign in with Google', run: withGoogle },
      otherAction: { label: 'Sign in with GitHub', run: signInWith(() => firebaseAuth().signInWithGithub()) },
    })
    return
  }
  toast('error', message, { stays: true, action: { label: ask.googleOnly ? 'Sign in with Google' : 'Sign in', run: withGoogle } })
  if (ask.googleOnly) return
  // The service may still have to say whether it accepts GitHub. The toast does not wait for that.
  void askGithubSignIn().then((isOn) => {
    const shown = useUi.getState().toasts.find((one) => one.action?.run === withGoogle)
    if (!isOn || !shown) return
    useUi.getState().dismissToast(shown.id)
    askToSignIn(ask, trouble)
  })
}
