/*
 * Checks a running share service against every protection the security review asked for. Run it against the address
 * the service is put out on:
 *
 *   SHARE_SERVICE=https://sruja-share-xxxxx-uc.a.run.app node --experimental-strip-types scripts/smoke.ts
 *
 * A check that holds prints a line and the next one runs. A check that does not hold stops the script with a message.
 * The checks that need a signed-in person — most of the team section, since the script holds no Firebase account —
 * are listed at the end for a person.
 */

const service = (process.env.SHARE_SERVICE ?? '').replace(/\/$/, '')
if (!service) {
  console.error('Set SHARE_SERVICE to the address of the deployed share service.')
  process.exit(1)
}

const WORD = 's'.repeat(43)
const ID = 'abcdefghijklmnop'
const BYTES = new Uint8Array([1, ...Array.from({ length: 29 }, (_, at) => (at * 37) % 256)])
const MOST = 512 * 1024

let held = 0

function holds(name: string, yes: boolean, said = ''): void {
  if (!yes) {
    console.error(`FAIL  ${name}${said ? ` — ${said}` : ''}`)
    process.exit(1)
  }
  held += 1
  console.log(`ok    ${name}`)
}

async function ask(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${service}${path}`, init)
}

const put = (init: RequestInit = {}, path = `/s/${ID}`) => {
  const headers = new Headers(init.headers)
  headers.set('X-Sruja-Edit', WORD)
  return ask(path, {
    method: 'PUT',
    ...init,
    headers,
    body: init.body ?? BYTES,
  })
}

console.log(`Checking ${service}\n`)

// The process is up, and it says what it asks for.
const health = await ask('/health')
holds('/health answers', health.status === 200 && (await health.text()) === 'ok')

const config = await ask('/config')
const said = (await config.json()) as { turnstile: string | null; maxBytes: number; days: number }
holds(
  '/config gives the site key, the size cap and the days',
  config.status === 200 && typeof said.turnstile === 'string' && said.turnstile !== '' && said.maxBytes === MOST && said.days >= 1,
  JSON.stringify(said),
)

// A browser on a page that was not named may not write.
const noOrigin = await put({ headers: { Origin: 'https://somewhere-else.example' } })
holds('a put from a page that was not named is refused', noOrigin.status === 403 && ((await noOrigin.json()) as { error: string }).error === 'origin')

// No proof of a person is refused where a check is set up.
if (said.turnstile) {
  const noProof = await put({ headers: { Origin: 'https://sruja.ai' } })
  holds('a put without the proof is refused', noProof.status === 403 && ((await noProof.json()) as { error: string }).error === 'proof')
} else {
  console.log('note  no Turnstile site key is set up, so the proof check is not tried')
}

// Too much is refused before it is read.
const tooBig = await put({ body: new Uint8Array(MOST + 1), headers: { 'Content-Length': String(MOST + 1) } })
holds('a body over 512 kB is refused', tooBig.status === 413 && ((await tooBig.json()) as { error: string }).error === 'size')

// A name nothing was kept under is said so.
const none = await ask('/s/abcdefghijklmnop')
holds('a get of an unknown id says none', none.status === 404 && ((await none.json()) as { error: string }).error === 'none')

// Spoofed X-Forwarded-For names do not make new rate-limit keys: twenty-one puts from this machine still meet 429.
// Wait until the top of a minute so the run does not straddle two windows and look like a pass.
const now = Date.now()
await new Promise((resolve) => setTimeout(resolve, 60_000 - (now % 60_000) + 200))
let limited = 0
for (let at = 0; at < 21; at++) {
  const made = await put({ headers: { 'X-Forwarded-For': `198.51.100.${at}` } })
  if (made.status === 429) limited += 1
}
holds(
  'twenty-one puts from one machine meet 429, whatever the spoofed address says',
  limited >= 1,
  `only ${limited} of 21 were limited`,
)

// The bucket is not readable without credentials.
const bucket = process.env.BUCKET
if (bucket) {
  const open = await fetch(`https://storage.googleapis.com/${bucket}/s/${ID}`)
  holds('the bucket cannot be read without credentials', open.status === 401 || open.status === 403, `got ${open.status}`)
} else {
  console.log('note  set BUCKET to check that the bucket is not open to the world')
}

// Team links need a real Firebase user. Check the shapes that need no account first.
const teamId = 'teamsmoke0000001'
const noToken = await ask(`/s/${teamId}`)
holds('a bare get of a team id says none (it does not leak that it is a team link)', noToken.status === 404)

// The head and the history of a team link give the same answer to someone with no sign-in at all: none, like a name
// nothing was kept under, so neither path says a team link is there.
const noTokenHead = await ask(`/s/${teamId}/head`)
holds(
  'a bare get of a team head says none (it does not leak that it is a team link)',
  noTokenHead.status === 404 && ((await noTokenHead.json()) as { error: string }).error === 'none',
)

const noTokenVersions = await ask(`/s/${teamId}/versions`)
holds(
  'a bare get of a team history says none (it does not leak that it is a team link)',
  noTokenVersions.status === 404 && ((await noTokenVersions.json()) as { error: string }).error === 'none',
)

// A get with a bad token looks like an anonymous get (404). A team put is the path that must refuse the token.
const badToken = await ask(`/s/${teamId}`, {
  method: 'PUT',
  headers: { Authorization: 'Bearer not-a-token', 'Content-Type': 'application/json' },
  body: JSON.stringify({ title: 'no', diagram: {} }),
})
holds('a bad Firebase token is refused on a team put', badToken.status === 401)

const session = await ask('/me/session', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ googleIdToken: 'not-a-token' }),
})
// 401, not 404: the endpoint is configured and refusing. 404 would mean GOOGLE_CLIENT_ID is unset.
holds('a bad Google id token is refused on /me/session', session.status === 401)

console.log(`\n${held} checks held.`)
console.log(`
Still for a person, in a browser:
  1. Open Share on the live site (sruja.ai). Confirm **Sign in** appears. If it does not, the build is missing
     VITE_FIREBASE_* and team mode will never show — that is the check this script cannot make.
  2. Make a sealed link under More → Share. Open it in a private window. Bring it up to date. Stop it.
  3. Sign in with a Workspace account. Make a team link (90 days).
  4. Open that team link in another browser signed in to the **same** Workspace. It must open.
  5. Open it signed in to a **different** Workspace. It must say the team is for one Workspace (403 team). From that
     browser, ask for the head and the history of the link (GET /s/<id>/head, GET /s/<id>/versions) and ask to watch
     it (PUT /s/<id>/watch). Each must say the same (403 team).
  6. Open it signed out. It must say to sign in, not that the sign-in is too old.
  7. Publish the team link again from a second browser while the first still shows the version before. The first must
     be told someone published a newer version (409 version), not quietly replace it.
  8. Sign in as a teammate of the same Workspace who is not the maker, open the link, and offer a channel under
     **Tell a channel** (PUT /s/<id>/hooks). It must be refused: the channels are the maker's alone (403).
  9. As the maker, offer a channel on https://evil.example/x. It must be refused: only the incoming-webhook hosts of
     the named chat services are taken (400).
 10. Stop the team link. The second browser must no longer open it.
`)
