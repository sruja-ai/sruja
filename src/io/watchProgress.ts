import { firebaseAuth, onSignInChange } from './firebaseAuth.ts'
import { sharingOn } from './shareRequest.ts'

/** Restore pending edits even when the comparison sheet is closed. */
export function watchProgress() {
  let timer: ReturnType<typeof setTimeout> | undefined
  function schedule(delay: number) {
    clearTimeout(timer)
    timer = setTimeout(retry, delay)
  }
  function retry() {
    if (!sharingOn() || !navigator.onLine) return
    const uid = firebaseAuth().current()?.uid
    if (!uid) return
    void import('./resumeProgress.ts').then(module => module.resumeProgress(uid)).then(again => {
      if (again && firebaseAuth().current()?.uid === uid) schedule(60_000)
    }).catch(() => {})
  }
  navigator.serviceWorker?.addEventListener('message', event => {
    if (event.data === 'sruja-progress') retry()
  })
  onSignInChange(retry)
  window.addEventListener('online', retry)
  window.addEventListener('pageshow', retry)
  window.addEventListener('sruja-resume-progress', () => schedule(1200))
  retry()
}
