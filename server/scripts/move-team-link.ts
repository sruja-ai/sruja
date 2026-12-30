import { getApps, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { Firestore } from '@google-cloud/firestore'
import { moveByOperator } from '../src/accessRules.ts'
import { firestoreShareDb } from '../src/firestoreShareDb.ts'
import { isConfirmedIn, moveCode } from '../src/moveCode.ts'
import { shareRecords } from '../src/shareRecords.ts'

/*
 * Moves the team link of someone who has left to a colleague in the same Workspace. An operator runs it with their own
 * Google credentials, after a Workspace administrator has confirmed the request. See docs/sharing-deploy.md.
 *
 *   GOOGLE_CLOUD_PROJECT=<project> node scripts/move-team-link.ts <link id> <email of the new owner> [--confirm <code>]
 */

const [id, email, flag, confirmedCode] = process.argv.slice(2)

/** Moves the link when `confirmed` is the code of the first run, and otherwise only says what would happen. Returns what to tell the operator, and throws when the move is not possible. */
async function moveLink(linkId: string, address: string, confirmed: string | undefined): Promise<string> {
  if (getApps().length === 0) initializeApp()
  const records = shareRecords(firestoreShareDb(new Firestore()))
  const link = await records.get(linkId)
  if (link?.mode !== 'team' || link.expiresAt <= new Date()) throw new Error('No team link with this id is live.')
  if (link.personalTeam || !link.teamDomain?.trim()) throw new Error('Only a Workspace link can be moved by an operator.')
  const user = await getAuth().getUserByEmail(address)
  // The Workspace is on the account from its last sign-in, never taken from the address.
  if (!user.emailVerified) throw new Error('Google has not verified the address of this account.')
  if (user.disabled || !isConfirmedIn(link.teamDomain, user)) throw new Error(`This account is disabled, or has not signed in from ${link.teamDomain} with the Google account it has now.`)
  if (user.uid === link.ownerUid) throw new Error('This person already owns the link.')
  const code = moveCode(link, user.uid)
  if (confirmed === undefined) return `Would move the link to ${address} in ${link.teamDomain}. To do it, run it again with --confirm ${code}`
  if (confirmed !== code) throw new Error('The link, its owner or the account of this address has changed since the first run. Nothing was changed. Run it again without --confirm.')
  const outcome = await records.changeAccess(linkId, link, (now) => moveByOperator(now, link.ownerUid, { uid: user.uid, email: address }, Date.now()))
  if (outcome === 'gone') throw new Error('The link was stopped or has expired meanwhile. Nothing was changed.')
  if (!outcome.ok) throw new Error('The link got another owner meanwhile. Nothing was changed.')
  return `Moved the link to ${address}. The change is in the link’s own list of changes.`
}

if (!id || !email || (flag !== undefined && (flag !== '--confirm' || !confirmedCode))) {
  console.error('Give the id of the link and the email of the new owner. To confirm, add --confirm and the code the first run shows.')
  process.exit(1)
}
try {
  console.log(await moveLink(id, email, confirmedCode))
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
}
