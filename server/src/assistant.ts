import { createHmac } from 'node:crypto'
import { isIP } from 'node:net'
import { assistantMessage, assistantPrompt, type AssistantIntent } from '../../src/io/assistantPrompt.ts'
import { drawingAdapter, type DrawingAdapter } from './drawingAdapters.ts'
import { drawingAgent, drawingResult, revisionMessage } from './drawingAgent.ts'
import { editorDraft, unsafeText } from './mcp/editorDrawing.ts'
import { counted, DAY, proves, readToLimit, reply, signedIn } from './http.ts'
import { jsonOf } from './mcp/oauth.ts'
import { signInIsFresh } from './routes/reader.ts'
import type { Env } from './service.ts'
import type { ShareDb } from './shareDb.ts'

type Provider = { id: DrawingAdapter['provider']; key: string; model: string }
type Budget = { providers: Provider[]; daily: number; perAddress: number }
type Policy = { daily: number; temporary?: Budget; drawing?: Budget; workspaces: Map<string, Budget> }
type Input = { question: string; context: string; intent: AssistantIntent; previous?: import('../../src/io/hostedDraft.ts').HostedDraft }

// Explicit opt-in only. The named preset does not enable the general assistant.
const drawingLimits = { daily: 100, perAddress: 20 }
const testingLimits = { daily: 200, perAccount: 100 }
const drawingOnly = { daily: drawingLimits.daily, drawing: drawingLimits }

const positive = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0

// All paid access requires explicit budgets and credentials. A partially configured
// environment must never enable a provider for an unintended audience.
function policy(config: NodeJS.ProcessEnv, adapter: DrawingAdapter | undefined): Policy | undefined {
  if (!config.ASSISTANT_POLICY || !config.LIMIT_HASH_KEY) return
  try {
    const { daily, temporary, drawing, workspaces = {} } = config.ASSISTANT_POLICY === 'drawing-only'
      ? drawingOnly : JSON.parse(config.ASSISTANT_POLICY)
    if (!positive(daily) || !workspaces || typeof workspaces !== 'object' || Array.isArray(workspaces)) return
    function budget(raw: unknown, modelSetting?: string): Budget {
      const { providers, daily, perAddress } = raw as Record<string, unknown>
      if (!Array.isArray(providers) || !providers.length || new Set(providers).size !== providers.length
        || !positive(daily) || !positive(perAddress)) throw new Error('Invalid assistant budget')
      return { daily, perAddress, providers: providers.map(id => {
        if (id !== 'anthropic' && id !== 'openai') throw new Error('Unknown provider')
        const prefix = 'ASSISTANT_' + id.toUpperCase()
        const key = config[prefix + '_KEY']
        const model = config[modelSetting ?? prefix + '_MODEL']
        if (!key?.trim() || !model || !/^[a-zA-Z0-9._:-]{1,128}$/.test(model)) throw new Error('Missing provider configuration')
        return { id, key, model }
      }) }
    }
    const domains = new Map<string, Budget>()
    for (const [domain, raw] of Object.entries(workspaces)) {
      if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(domain)) return
      domains.set(domain, budget(raw))
    }
    let drawingBudget: Budget | undefined
    if (drawing !== undefined && adapter) {
      if (!drawing || Object.keys(drawing).some(k => k !== 'daily' && k !== 'perAddress')) return
      drawingBudget = budget({ ...drawing, providers: [adapter.provider] }, 'ASSISTANT_DRAWING_MODEL')
      if (drawingBudget.daily > drawingLimits.daily) return
      drawingBudget.perAddress = Math.min(drawingBudget.perAddress, drawingLimits.perAddress)
    }
    return { daily, drawing: drawingBudget, temporary: temporary === undefined ? undefined : budget(temporary), workspaces: domains }
  } catch { return }
}

function utcStart(value?: string) {
  if (!value || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)) return NaN
  const start = Date.parse(value)
  // Reject calendar rollover, including 24:00 and impossible days of the month.
  const canonical = value.includes('.') ? value : value.replace(/Z$/, '.000Z')
  return Number.isFinite(start) && new Date(start).toISOString() === canonical ? start : NaN
}

// This optional window is anchored to a fixed deployment setting, never process start.
// Seven 24-hour buckets share no counters with the ordinary UTC-day pool.
function testingWindow(start: number, at: number) {
  const index = Math.floor((at - start) / DAY)
  return index >= 0 && index < 7 ? start + index * DAY : undefined
}

// Reserve atomically before sending. Never refund or retry an uncertain provider result.
async function reserve(db: ShareDb, at: number, hashKey: string, scope: string, subject: string, daily: number, budget: Budget, testWindow?: number) {
  const day = Math.floor(at / DAY)
  const stamp = (parts: string[]) => createHmac('sha256', hashKey).update(JSON.stringify(parts)).digest('hex')
  const limits = testWindow !== undefined ? [testingLimits.daily, testingLimits.perAccount] : [daily, budget.daily, budget.perAddress]
  const audience = scope === 'drawing' ? scope : stamp([scope])
  const ids = testWindow !== undefined
    ? ['team', stamp(['drawing-test', subject])].map(id => 'assistant-test-' + testWindow + '-' + id)
    : ['all', audience, stamp([scope, subject])].map(id => 'assistant-' + day + '-' + id)
  const docs = ids.map(id => db.collection('uploadCounts').doc(id))
  return db.runTransaction(async tx => {
    const snapshots = await Promise.all(docs.map(doc => tx.get(doc)))
    const counts = snapshots.map(s => s.exists ? s.data?.()?.count : 0)
    if (!counts.every((n, i): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n < limits[i]!)) return false
    for (const [i, doc] of docs.entries()) {
      await tx.set(doc, { count: counts[i]! + 1, expireAt: new Date((day + 2) * DAY) })
    }
    return true
  })
}

// Upstream errors can echo credentials or entire inputs. Only report fixed
// categories and numeric status, never the response, message or request ID.
async function drawingFailure(response: Response) {
  let category = 'other'
  try {
    const body = await readToLimit(response, 8192)
    if (body.ok) {
      const error = JSON.parse(new TextDecoder().decode(body.bytes))?.error
      const known = ['model_not_found', 'invalid_api_key', 'insufficient_quota', 'rate_limit_exceeded',
        'invalid_function_parameters', 'unsupported_parameter', 'unsupported_value', 'invalid_request_error',
        'permission_denied', 'invalid_model', 'access_denied', 'billing_hard_limit_reached']
      category = known.find(label => label === error?.code) ?? known.find(label => label === error?.type) ?? category
      if (response.status === 400 && typeof error?.message === 'string') {
        if (/not supported.*chat.completions|only supported.*responses|not a chat model/i.test(error.message)) category = 'endpoint'
        else if (/invalid schema/i.test(error.message)) category = 'schema'
      }
    }
  } catch { /* Never log a decoding or transport error. */ }
  console.warn('drawing upstream', response.status, category)
}

async function complete({ id, key, model }: Provider, { question, context, intent, previous }: Input, signal: AbortSignal, adapter?: DrawingAdapter) {
  const tokens = intent === 'ask' ? 1200 : 3200
  const content = previous ? revisionMessage(question, previous) : assistantMessage(question, context)
  const headers = new Headers({ 'Content-Type': 'application/json' })
  const anthropic = id === 'anthropic'
  let endpoint: string
  let body: object
  if (adapter) {
    endpoint = adapter.endpoint
    adapter.authorize(headers, key)
    body = adapter.body(drawingAgent(), model, content, tokens)
  } else {
    const user = { role: 'user', content }
    const system = assistantPrompt(intent)
    if (anthropic) {
      endpoint = 'https://api.anthropic.com/v1/messages'
      headers.set('x-api-key', key)
      headers.set('anthropic-version', '2023-06-01')
      body = { model, max_tokens: tokens, system, messages: [user] }
    } else {
      endpoint = 'https://api.openai.com/v1/chat/completions'
      headers.set('Authorization', 'Bearer ' + key)
      body = { model, max_completion_tokens: tokens, store: false, messages: [{ role: 'system', content: system }, user] }
    }
  }
  const response = await fetch(endpoint, {
    method: 'POST', headers, credentials: 'omit', redirect: 'error', cache: 'no-store',
    signal: AbortSignal.any([signal, AbortSignal.timeout(35_000)]),
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    if (adapter) await drawingFailure(response)
    else await response.body?.cancel()
    return
  }
  const result = await readToLimit(response, 192_000)
  if (!result.ok) return
  const data = JSON.parse(new TextDecoder().decode(result.bytes))
  if (adapter) return drawingResult(adapter.call(data), key, question, !!previous) ?? null
  const answer: unknown = anthropic
    ? data.stop_reason === 'end_turn' && data.content?.find((part: { type: string }) => part.type === 'text')?.text
    : data.choices?.[0]?.finish_reason === 'stop' && data.choices[0].message?.content
  if (typeof answer === 'string' && answer.trim() && answer.length <= 32000 && !answer.includes(key)) return answer.trim()
}

function drawingInput(body: Record<string, unknown>): Input | null {
  const { message, previous, approved } = body
  if (approved !== true || Object.keys(body).some(k => !['message', 'previous', 'approved', 'proof'].includes(k))
    || typeof message !== 'string' || !message.trim() || message.length > 2000) return null
  if (unsafeText(message)) return null
  if (previous === undefined) return { intent: 'draft', question: message, context: '' }
  if (!editorDraft(previous) || previous.checks) return null
  return { intent: 'draft', question: message, context: '', previous }
}

export function assistant(db: ShareDb, config: NodeJS.ProcessEnv): NonNullable<Env['ASSISTANT']> {
  const adapter = drawingAdapter(config.ASSISTANT_DRAWING_AGENT)
  const settings = policy(config, adapter)
  // Missing or mispackaged drawing resources must not consume quota or disable other audiences.
  if (settings?.drawing) {
    try { drawingAgent() } catch { settings.drawing = undefined }
  }
  const testStart = utcStart(config.ASSISTANT_DRAWING_TEST_START)
  const hashKey = config.LIMIT_HASH_KEY
  return async (request, env, allowed, at) => {
    if (!allowed || allowed.origin !== env.APP_ORIGIN || !allowed.origin.startsWith('https://')) return reply(403, null)
    if (request.method !== 'GET' && request.method !== 'POST') return reply(405, allowed)
    const drawing = new URL(request.url).pathname === '/assistant/draw'
    const authenticated = request.headers.has('Authorization')
    const mode = authenticated ? (drawing ? 'signed-in' : 'workspace') : 'temporary'
    const disabled = () => request.method === 'GET' ? reply(200, allowed, drawing ? { mode, enabled: false } : { mode, providers: [] }) : reply(403, allowed)
    if (!settings || !hashKey || !env.UPLOADS) return disabled()
    const from = env.clientAddress(request)
    if (!isIP(from)) return reply(403, allowed)
    const address = counted(from)
    const limited = () => reply(429, allowed, { error: 'rate_limit' })
    try {
      if (!(await env.UPLOADS.limit({ key: 'assistant:' + address })).success) return limited()
      let scope = drawing ? 'drawing' : 'temporary'
      let budget = drawing ? settings.drawing : settings.temporary
      let subject = address
      let testWindow: number | undefined
      if (authenticated) {
        const who = await signedIn(request, env)
        if (!who || who === 'refused') return reply(401, allowed)
        if (drawing) {
          if (!who.uid || who.needsSession) return reply(401, allowed)
          subject = 'account:' + who.uid
          if (who.signInProvider === 'google.com' && who.hd === 'sruja.ai' && who.emailVerified &&
              who.email?.toLowerCase().endsWith('@sruja.ai') && signInIsFresh(who, at)) {
            testWindow = testingWindow(testStart, at)
          }
        } else {
          if (who.signInProvider !== 'google.com' || !who.hd || !signInIsFresh(who, at)) return disabled()
          scope = who.hd
          budget = settings.workspaces.get(scope)
        }
      } else if (!env.TURNSTILE_SITE_KEY || !env.TURNSTILE_SECRET_KEY) return disabled()
      if (!budget) return disabled()
      if (request.method === 'GET') return reply(200, allowed, {
        mode, ...(drawing ? { enabled: true } : { providers: budget.providers.map(({ id, model }) => ({ id, model })) }),
        ...(!authenticated && { turnstile: env.TURNSTILE_SITE_KEY }),
        ...(drawing && authenticated && { limit: testWindow !== undefined ? testingLimits.perAccount : budget.perAddress }),
      })

      const body = await jsonOf(request, drawing ? 80000 : 120_000)
      const { proof } = body
      const target = drawing ? budget.providers[0] : budget.providers.find(p => p.id === body.provider)
      if (!target) return reply(400, allowed)
      let input: Input
      if (drawing) {
        if (authenticated && proof !== undefined) return reply(403, allowed)
        const draft = drawingInput(body)
        if (!draft) return reply(400, allowed)
        input = draft
      } else {
        const { question, context, intent } = body
        if (Object.keys(body).some(k => !['provider', 'question', 'context', 'intent', 'proof'].includes(k))
          || typeof question !== 'string' || !question.trim() || question.length > 2000
          || typeof context !== 'string' || context.length > 16000
          || (intent !== 'ask' && intent !== 'draft')) return reply(400, allowed)
        input = { question, context, intent }
      }
      if (!authenticated && (typeof proof !== 'string' || proof.length > 2048 ||
        !await proves(proof, from, env.TURNSTILE_SECRET_KEY!, new URL(allowed.origin).hostname, drawing ? 'drawing' : 'assistant'))) return reply(403, allowed)
      if (!await reserve(db, at, hashKey, scope, subject, settings.daily, budget, testWindow)) return limited()
      const answer = await complete(target, input, request.signal, drawing ? adapter : undefined)
      if (answer === null) return reply(422, allowed, { error: 'drawing_only' })
      return answer ? reply(200, allowed, { answer }) : reply(502, allowed)
    } catch {
      // Provider and storage failures may contain credentials or request bodies.
      return reply(503, allowed)
    }
  }
}
