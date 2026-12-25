/*
 * Serves the app with team discussions and version reviews on, for trying them by hand: `node scripts/try-discussion.mjs`. Two made-up people
 * share one link of the real service code. Everything is in memory and goes when this stops.
 */
import { createServer } from 'vite'
import { DOMAIN, fixture, LINK, SERVICE, startService } from './smoke-discussion.mjs'
import { listCheckout } from './smoke-linked-system.mjs'

process.env.VITE_TEAM_DISCUSSION = '1'
process.env.VITE_DISCUSSION_NOTICES = '1'
process.env.VITE_VERSION_REVIEW = '1'
let service

/** Answers the share service's requests, and the two addresses that take Ben's access away and give it back. */
async function answerRequest(request, response) {
  const { method, headers, originalUrl } = request
  if (originalUrl === '/try/remove-ben' || originalUrl === '/try/add-ben') {
    await service.access(originalUrl === '/try/add-ben' ? 'add-reader' : 'remove-reader')
    return response.end('Done. Go back to the tab of Ben and choose Check again.')
  }
  const chunks = await Array.fromAsync(request)
  const answer = await service.request(SERVICE + originalUrl.replace('/test-share', ''), {
    method, headers: { Authorization: headers.authorization ?? '' }, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}),
  })
  response.writeHead(answer.status, { 'Content-Type': 'application/json' })
  response.end(Buffer.from(await answer.arrayBuffer()))
}

const requests = {
  name: 'try-discussion',
  // Runs before the module that signs in: `?as=ben` signs this tab in as Ben.
  transformIndexHtml: () => [{ tag: 'script', children: `{ const as = new URLSearchParams(location.search).get('as'); if (as) sessionStorage.setItem('smoke-user', as) }`, injectTo: 'head-prepend' }],
  configureServer: ({ middlewares }) => {
    middlewares.use((request, response, next) => {
      if (!/^\/(test-share|try)\//.test(request.originalUrl)) return next()
      answerRequest(request, response).catch(next)
    })
  },
}

const vite = await createServer({ plugins: [fixture, requests], server: { port: 5199, host: '127.0.0.1' }, logLevel: 'error' })
await vite.listen()
service = await startService(vite)
await listCheckout(vite, service)
const [at] = vite.resolvedUrls.local
console.log(`Ana, the owner:  ${at}?as=ana#s=${LINK}
Ben, a reader:   ${at}?as=ben#s=${LINK}   (use a private window)
Then choose More, Team discussion, or More, Version review. As Ana, ask ben@${DOMAIN} to review a version.
Ben finds it in the Library, under Waiting for your review. Ana publishes the next version from Share.
What one says in the discussion waits for the other in the Library, under Discussions waiting for you, once their page is loaded again.
Link a block to another team's system, Checkout: select a block, then Properties, Another team’s system.
Take Ben's access away: ${at}try/remove-ben   Give it back: ${at}try/add-ben
Lose the network: set the browser's developer tools to Offline. Stop with Ctrl+C.`)
