import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/*
 * The rules that keep a browser out of `shares/*`. The emulator can load them; this suite at least holds the file
 * itself to deny-all. A live check is in docs/sharing-deploy.md: look at Firestore → Rules in the console.
 */

describe('firestore rules', () => {
  it('deny every client read and write', () => {
    const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8')
    expect(rules).toContain('service cloud.firestore')
    expect(rules).toContain('allow read, write: if false')
  })
})
