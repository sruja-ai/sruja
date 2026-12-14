/*
 * Loads external browser scripts on demand, once per address and document. Used for Google's
 * sign-in and Picker scripts, which are never fetched until the person asks for Google Drive.
 */

export const GSI_SCRIPT = 'https://accounts.google.com/gsi/client'
export const GAPI_SCRIPT = 'https://apis.google.com/js/api.js'

export type ScriptDoc = Pick<Document, 'createElement' | 'head'>

const loadedByDoc = new WeakMap<ScriptDoc, Map<string, Promise<void>>>()

/** Loads a script once per `src`. A second call for the same `src` returns the same promise. */
export function loadScript(src: string, doc: ScriptDoc = document): Promise<void> {
  let book = loadedByDoc.get(doc)
  if (!book) {
    book = new Map<string, Promise<void>>()
    loadedByDoc.set(doc, book)
  }
  const existing = book.get(src)
  if (existing) return existing

  const promise = new Promise<void>((resolve, reject) => {
    const script = doc.createElement('script')
    script.src = src
    script.async = true
    script.onload = () => resolve()
    // A script that did not load is dropped so a later attempt can try again.
    script.onerror = () => {
      book.delete(src)
      script.remove()
      reject(new Error(`Could not load script: ${src}`))
    }
    doc.head.appendChild(script)
  })
  book.set(src, promise)
  return promise
}
