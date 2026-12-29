import { afterEach, expect, it, vi } from 'vitest'
import { checkPolicyDismiss } from './smoke-policy-dismiss.mjs'

// The walk drives a browser; the unit suite has none. This page answers the way the app does in the
// states the walk must meet: a fetch that a dismissal stops with net::ERR_ABORTED, one that a route
// fulfils, an address field and an outcome that die with the dialog, and a choice and note that stay.
// It pins the walk's own choreography — widths, tap against Escape, the route held then swapped —
// so a change to the walk that skips a step fails here instead of only in a browser run.
const ACTIVE = { name: 'the address field' }

function fakePage() {
  const state = {
    ready: false, open: false, address: '', status: '', note: '', chosen: false,
    results: [], pending: null, abortError: null, routes: new Map(), failWaiters: [],
  }
  const startFetch = () => {
    if (!state.open || !state.address) throw new Error('a fetch outside an open dialog with an address')
    const routeWith = state.routes.get(state.address)
    if (routeWith) {
      let fulfilled = false
      routeWith({ fulfill: ({ json }) => { fulfilled = true; state.results.push({ text: json.name }); state.status = `1 check read from ${json.name}.` } })
      // A route that never fulfils holds the response: the read stays pending, as the held one does.
      if (fulfilled) return
    }
    const url = state.address
    const request = { url: () => url, failure: () => (state.abortError ? { errorText: state.abortError } : null) }
    state.pending = { fail: (error) => { state.abortError = error; for (const waiter of state.failWaiters) if (waiter.predicate(request)) waiter.resolve(request) } }
  }
  const dismiss = () => {
    if (!state.open) return
    state.open = false
    state.address = ''
    state.status = ''
    if (state.pending) { const read = state.pending; state.pending = null; read.fail('net::ERR_ABORTED') }
  }
  const byRole = (kind, { name }) => {
    if (kind === 'dialog') {
      return {
        waitFor: async (wait) => { if (wait?.state === 'detached' ? state.open : !state.open) throw new Error('the dialog is not in the waited state') },
        locator: () => ({ first: () => ({ fill: async (note) => { state.note = note } }) }),
        getByRole: (buttonKind, named) => byRole(buttonKind, named),
        innerText: async () => [state.note && `Question: ${state.note}`, ...state.results.map((one) => one.text)].join('\n'),
      }
    }
    if (name === 'Advanced tools') return { press: async () => {} }
    if (name === 'Orders example') return { click: async () => {} }
    if (name instanceof RegExp && name.source === '^More') return { first: () => ({ press: async () => {} }) }
    if (name instanceof RegExp && name.source === '^Fetch$') {
      return { tap: async () => startFetch(), evaluate: async (read) => read(ACTIVE) }
    }
    if (name === 'Reading…') return { waitFor: async () => { if (!state.pending) throw new Error('no read is pending') } }
    if (name === 'Close') return { tap: async () => dismiss() }
    if (name instanceof RegExp && name.source === '^Set aside') {
      return { first: () => ({ click: async () => { state.status = 'Question set aside.' } }) }
    }
    throw new Error(`the walk asked for a button the page does not hold: ${String(name)}`)
  }
  const page = {
    setDefaultTimeout: () => {},
    goto: async () => { state.ready = true },
    close: async () => {},
    reload: async () => {
      Object.assign(state, { ready: true, open: false, address: '', status: '', note: '', chosen: false, results: [], pending: null, abortError: null })
    },
    route: async (address, handler) => { state.routes.set(address, handler) },
    unroute: async (address) => { state.routes.delete(address) },
    waitForEvent: (event, { predicate }) => new Promise((resolve) => {
      if (event !== 'requestfailed') throw new Error(`the walk waits on ${event}`)
      state.failWaiters.push({ predicate, resolve })
    }),
    keyboard: { press: async (key) => { if (key === 'Escape') dismiss(); if (key === 'Enter') startFetch() } },
    waitForTimeout: async () => {},
    getByRole: byRole,
    getByText: (text) => ({
      first: () => ({ click: async () => { if (text === 'Check against a policy') state.open = true } }),
      waitFor: async () => { if (state.status !== text) throw new Error(`"${text}" is not on show`) },
    }),
    locator: (selector) => ({
      first: () => ({ waitFor: async () => { if (!state.ready) throw new Error('no example is on the canvas') } }),
      // The landing asks whether the overview stands: this page came up on the drawing, so it never does.
      count: async () => (selector.includes('.ovpage') ? 0 : state.results.length),
      nth: (index) => ({ innerText: async () => state.results[index].text }),
      fill: async (value) => { state.address = value },
      inputValue: async () => state.address,
      check: async () => { state.chosen = true; state.results.push({ text: 'Reliability basics' }) },
      isChecked: async () => state.chosen,
      getByRole: (kind, _named) => {
        if (selector !== '.policy__import' || kind !== 'status') throw new Error(`a status read from ${selector}`)
        return {
          innerText: async () => state.status,
          getByText: (pattern) => ({ waitFor: async () => { if (!pattern.test(state.status)) throw new Error(`no outcome on show: "${state.status}"`) } }),
        }
      },
    }),
  }
  return { page, state }
}

it.each([
  ['at the width and touch of a phone', { width: 320, touch: true }],
  ['at the width of a laptop', { width: 1440, touch: false }],
])('the dismissal walk holds together %s', async (_when) => {
  vi.stubGlobal('document', { activeElement: ACTIVE })
  const pages = []
  const browser = { newPage: async () => { const made = fakePage(); pages.push(made); return made.page } }
  await checkPolicyDismiss(browser, 'http://localhost:4173/')
  expect(pages).toHaveLength(2)
  for (const { state } of pages) {
    expect(state.pending).toBeNull()
    expect(state.results).toEqual([])
  }
})

afterEach(() => {
  vi.unstubAllGlobals()
})
