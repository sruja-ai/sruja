import { firebaseAuth, onSignInChange } from './firebaseAuth.ts'
import { sharingOn } from './shareRequest.ts'

/** Restore pending edits even when the comparison sheet is closed. */
export function watchProgress() {
  const retry = () => {
    if (!sharingOn() || !navigator.onLine) return
    const uid = firebaseAuth().current()?.uid
    if (uid) void import('./resumeProgress.ts').then(module => module.resumeProgress(uid)).catch(() => {})
  }
  onSignInChange(retry)
  window.addEventListener('online', retry)
  window.addEventListener('pageshow', retry)
  retry()
}
