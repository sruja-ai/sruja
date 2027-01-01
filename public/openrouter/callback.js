// A static page, independent of the editor, app analytics and credentials.
// Only the initiating tab holds the verifier needed to exchange this one-time code.
const query = new URLSearchParams(location.search)
history.replaceState(null, '', location.pathname)
const state = query.get('state')
if (window.top === window && state && /^[A-Za-z0-9_-]{43}$/.test(state) &&
    query.getAll('state').length === 1 && query.getAll('code').length === 1 && !query.has('error')) {
  const channel = new BroadcastChannel('sruja-openrouter-' + state)
  channel.postMessage({ state, code: query.get('code') })
  channel.close()
  window.close()
}
