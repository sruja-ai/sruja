import type { DriveConfig } from './driveProvider.ts'
import { GSI_SCRIPT, loadScript } from './scripts.ts'

/*
 * Google Identity Services token client for Google Drive. Only the narrow `drive.file` scope is
 * requested, and the access token stays in this closure in memory — never in browser storage, a
 * URL, or a log.
 */

export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file'

const RENEW_BUFFER_MS = 60_000

type TokenResponse = {
  access_token?: string
  expires_in?: number | string
  error?: string
}

type TokenError = {
  type?: string
}

type TokenClient = {
  requestAccessToken: (overrideConfig?: { prompt?: string }) => void
}

type GoogleOAuth2 = {
  initTokenClient: (config: {
    client_id: string
    scope: string
    callback: (response: TokenResponse) => void
    error_callback?: (error?: TokenError) => void
  }) => TokenClient
}

function googleOAuth2(): GoogleOAuth2 | undefined {
  return (globalThis as { google?: { accounts?: { oauth2?: GoogleOAuth2 } } }).google?.accounts?.oauth2
}

/** Holds an in-memory Google Drive access token and renews it on demand. */
export function driveAuth(config: DriveConfig): {
  token: () => Promise<string | null>
  renew: () => Promise<string | null>
  /** True when the last sign-in attempt ended because the person closed the Google sign-in window. */
  closed: () => boolean
} {
  let held: { value: string; expiresAt: number } | null = null
  let closedByPerson = false

  const ask = (oauth2: GoogleOAuth2, quiet: boolean): Promise<string | null> =>
    new Promise((resolve) => {
      closedByPerson = false
      let settled = false
      const finish = (value: string | null) => {
        if (settled) return
        settled = true
        resolve(value)
      }
      const client = oauth2.initTokenClient({
        client_id: config.clientId,
        scope: DRIVE_FILE_SCOPE,
        callback: (response) => {
          closedByPerson = false
          if (response.error || !response.access_token) {
            finish(null)
            return
          }
          const seconds = Number(response.expires_in)
          const ttlMs = (Number.isFinite(seconds) && seconds > 0 ? seconds : 3600) * 1000
          held = { value: response.access_token, expiresAt: Date.now() + ttlMs }
          finish(response.access_token)
        },
        error_callback: (error) => {
          closedByPerson = error?.type === 'popup_closed'
          finish(null)
        },
      })
      client.requestAccessToken(quiet ? { prompt: '' } : {})
    })

  const request = (quiet: boolean): Promise<string | null> => {
    // When warmed ahead of the click, start the popup synchronously inside the click handler.
    const ready = googleOAuth2()
    if (ready) return ask(ready, quiet)
    return loadScript(GSI_SCRIPT).then(() => {
      const oauth2 = googleOAuth2()
      if (!oauth2) throw new Error('Google sign-in is unavailable.')
      return ask(oauth2, quiet)
    })
  }

  return {
    token: () => {
      if (held && Date.now() < held.expiresAt - RENEW_BUFFER_MS) {
        closedByPerson = false
        return Promise.resolve(held.value)
      }
      return request(false)
    },
    renew: () => {
      held = null
      return request(true)
    },
    closed: () => closedByPerson,
  }
}
