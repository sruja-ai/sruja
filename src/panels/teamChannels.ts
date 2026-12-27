import { firebaseAuth } from '../io/firebaseAuth.ts'
import { addTeamHook, listTeamHooks, removeTeamHook, testTeamHook } from '../io/teamPublish.ts'
import { shareRefusalReason } from '../io/share.ts'
import type { Refusal } from '../io/share.ts'
import type { TeamHooks } from './share.ts'

const SIGN_IN_FIRST = 'Sign in with Google to make a team link.'

/** What is said where the address pasted for a channel is not one the service may send to: the channel's own incoming webhook url is what is wanted there. */
const NOT_A_WEBHOOKS = 'That is not a webhooks address Sruja may send to. Use the channel\'s own incoming webhook URL.'

/** The owner's channels block as it stands before anything is heard back: an empty list, an empty field, nothing said. */
export const emptyHooks = (): TeamHooks => ({ list: [], adding: false, url: '', trouble: null })

/** How the channels block hears of each step: the block as it now stands, with why an ask came to nothing said in it. */
export type HooksSaid = (hooks: TeamHooks, refusal?: Refusal) => void

/**
 * Brings the channels the owner's team link is told on onto the sheet. Asked once, where the owner's block is
 * shown; without a sign-in nothing can be asked of the service, and that is said where the block is — the block
 * itself is on the sheet already, put there beside the link, so the field takes typing whatever became of the ask.
 */
export async function loadTeamHooks(id: string, say: HooksSaid): Promise<void> {
  const token = await firebaseAuth().idToken()
  if (!token) {
    say({ ...emptyHooks(), trouble: SIGN_IN_FIRST })
    return
  }
  const heard = await listTeamHooks(id, token)
  say(
    heard.ok
      ? { list: heard.value, adding: false, url: '', trouble: null }
      : { list: [], adding: false, url: '', trouble: shareRefusalReason(heard.reason, 'publish') },
    heard.ok ? undefined : heard.reason,
  )
}

/**
 * Tells the team link on one more channel, the webhook url taken from the field. On ok the channel joins the list
 * and the field is cleared. Where the service would not take the address, that is said where the block is, and the
 * field keeps what was pasted so it can be set right.
 */
export async function addChannel(what: { id: string; hooks: TeamHooks }, say: HooksSaid): Promise<void> {
  const url = what.hooks.url
  say({ ...what.hooks, adding: true, trouble: null })
  const token = await firebaseAuth().idToken()
  if (!token) {
    say({ ...what.hooks, adding: false, trouble: SIGN_IN_FIRST })
    return
  }
  const made = await addTeamHook(what.id, url, token)
  if (made.ok) {
    say({ list: [...what.hooks.list, made.value], adding: false, url: '', trouble: null })
    return
  }
  say({ ...what.hooks, adding: false, trouble: made.reason === 'word' ? NOT_A_WEBHOOKS : shareRefusalReason(made.reason, 'publish') }, made.reason)
}

/** Sends the test message to one channel, so its url can be tried without a publish. */
export async function testChannel(what: { id: string; n: number; hooks: TeamHooks }, say: HooksSaid): Promise<void> {
  const token = await firebaseAuth().idToken()
  if (!token) {
    say({ ...what.hooks, trouble: SIGN_IN_FIRST })
    return
  }
  const back = await testTeamHook(what.id, what.n, token)
  say(back.ok ? { ...what.hooks, trouble: null } : { ...what.hooks, trouble: shareRefusalReason(back.reason, 'publish') }, back.ok ? undefined : back.reason)
}

/** Takes one channel away, and brings the list back to what the service keeps now. */
export async function removeChannel(what: { id: string; n: number; hooks: TeamHooks }, say: HooksSaid): Promise<void> {
  const token = await firebaseAuth().idToken()
  if (!token) {
    say({ ...what.hooks, trouble: SIGN_IN_FIRST })
    return
  }
  const gone = await removeTeamHook(what.id, what.n, token)
  if (!gone.ok) {
    say({ ...what.hooks, trouble: shareRefusalReason(gone.reason, 'publish') }, gone.reason)
    return
  }
  const heard = await listTeamHooks(what.id, token)
  say(heard.ok ? { ...what.hooks, list: heard.value, trouble: null } : { ...what.hooks, trouble: shareRefusalReason(heard.reason, 'publish') }, heard.ok ? undefined : heard.reason)
}
