import { useState } from 'react'

/** Text that is being typed, committed on demand. The draft follows the value if it changes from elsewhere. */
export function useDraft(value: string) {
  const [draft, setDraft] = useState(value)
  const [followed, setFollowed] = useState(value)
  // The value changed from elsewhere (an undo, for example): let the draft follow it.
  if (followed !== value) {
    setFollowed(value)
    setDraft(value)
  }
  return {
    draft,
    setDraft,
    /** True when the draft is something other than the value it started from. */
    changed: draft !== value,
  }
}
