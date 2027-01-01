/*
 * Cloudflare's Turnstile: the check a share service can ask for, that a person and not a script is asking for a link.
 * Its script is read once for a page, the first time a sheet needs it.
 */

export type PersonCheck = {
  /** Draws the check into `into` and gives back its id. The names are Cloudflare's own. */
  render(
    into: HTMLElement,
    options: {
      action?: string
      size?: 'compact'
      sitekey: string
      theme: 'light' | 'dark'
      /** Given the proof when there is one. */
      callback: (proof: string) => void
      /** Called when the proof has run out. */
      'expired-callback'?: () => void
      /** Called when the check itself goes wrong. */
      'error-callback'?: () => void
    },
  ): string
  /** Asks for the check again. A proof is good for one ask of the service. */
  reset(widget: string): void
  /** Takes the check off the page. */
  remove(widget: string): void
}

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

let reading: Promise<PersonCheck> | null = null

/** The check, once its script has been read. A second ask waits for the same reading. */
export function personCheck(): Promise<PersonCheck> {
  reading ??= new Promise((resolve, reject) => {
    const present = () => (globalThis as { turnstile?: PersonCheck }).turnstile
    const already = present()
    if (already) {
      resolve(already)
      return
    }
    const script = document.createElement('script')
    script.src = SCRIPT
    script.async = true
    // A script that did not load is not left as read: the next ask can try again.
    const giveUp = () => {
      reading = null
      script.remove()
      reject(new Error('The check could not be loaded.'))
    }
    script.addEventListener('error', giveUp)
    script.addEventListener('load', () => {
      const loaded = present()
      if (loaded) resolve(loaded)
      else giveUp()
    })
    document.head.append(script)
  })
  return reading
}
