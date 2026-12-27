import { useEffect, useState } from 'react'
import { askGithubSignIn, isGithubSignInOn } from '../io/githubSignIn.ts'

/** Whether to offer GitHub sign-in or word a screen for it. The service is asked only while `wanted`, and only once for the page. */
export function useGithubSignIn(wanted = true): boolean {
  const [isOn, setIsOn] = useState(isGithubSignInOn)
  useEffect(() => {
    if (!wanted || isGithubSignInOn()) return
    let live = true
    void askGithubSignIn().then((on) => {
      if (live && on) setIsOn(true)
    })
    return () => {
      live = false
    }
  }, [wanted])
  return wanted && isOn
}
