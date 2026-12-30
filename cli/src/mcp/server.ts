// The version is read from the root package.json, the same place scripts/build-cli.mjs reads it, so
// the server cannot claim a version the package has already left behind.
import pkg from '../../../package.json' with { type: 'json' }
import { isRecord } from '../../../src/model/guards.ts'
import { projectTools } from './projectContext.ts'
import { TOOLS } from './contract.ts'
import { callLinkTool, linkToolsFor } from './linkTools.ts'
import { callTool } from './tools.ts'
import type { McpContext } from './tools.ts'

/** What this server says it speaks: the MCP revision it was written against. */
export const PROTOCOL_VERSION = '2025-06-18'
export const SERVER_INFO = { name: 'sruja-review', version: pkg.version }

/** The most one JSON-RPC message may be, so a request cannot arrive larger than a file may be. */
export const MAX_MESSAGE_BYTES = 8 * 1024 * 1024

type Id = string | number | null

function idOf(message: unknown): Id {
  if (!isRecord(message)) return null
  const id = message.id
  return typeof id === 'string' || typeof id === 'number' ? id : null
}

function said(id: Id, result: unknown): string {
  return JSON.stringify({ jsonrpc: '2.0', id, result })
}

function complained(id: Id, code: number, message: string): string {
  return JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } })
}

/** One method's answer, or a thrown reason that becomes a JSON-RPC error. */
async function dispatch(method: string, params: unknown, context: McpContext): Promise<unknown> {
  switch (method) {
    case 'initialize':
      return { protocolVersion: PROTOCOL_VERSION, capabilities: { tools: {} }, serverInfo: SERVER_INFO }
    case 'ping':
      return {}
    case 'tools/list':
      return { tools: [...projectTools(context), ...TOOLS, ...linkToolsFor(context)] }
    case 'tools/call': {
      const name = isRecord(params) && typeof params.name === 'string' ? params.name : ''
      if (name === '') throw new RpcError(-32602, 'Invalid params: a tool call needs a name')
      // The link's tools exist only where a link is on or can be opened. Elsewhere their names are unknown.
      const linked = linkToolsFor(context).some((tool) => tool.name === name)
      if (!linked && ![...projectTools(context), ...TOOLS].some((tool) => tool.name === name)) throw new RpcError(-32602, `Invalid params: there is no tool named "${name}"`)
      const args = isRecord(params) && isRecord(params.arguments) ? params.arguments : {}
      return linked ? await callLinkTool(name, args, context) : await callTool(name, args, context)
    }
    default:
      throw new RpcError(-32601, `Method not found: ${method}`)
  }
}

class RpcError extends Error {
  readonly code: number
  constructor(code: number, message: string) {
    super(message)
    this.code = code
  }
}

/**
 * Answers one newline-delimited JSON-RPC message, or returns null for a notification, which has
 * no id and takes no answer. Malformed input is answered with a JSON-RPC error, never thrown.
 */
export async function handleMessage(raw: string, context: McpContext): Promise<string | null> {
  let message: unknown
  try {
    message = JSON.parse(raw)
  } catch {
    return complained(null, -32700, 'Parse error')
  }
  if (!isRecord(message) || typeof message.method !== 'string') return complained(idOf(message), -32600, 'Invalid Request')
  const id = idOf(message)
  const isNotification = message.id === undefined
  try {
    const result = await dispatch(message.method, message.params, context)
    return isNotification ? null : said(id, result)
  } catch (error) {
    if (isNotification) return null
    if (error instanceof RpcError) return complained(id, error.code, error.message)
    return complained(id, -32603, error instanceof Error ? error.message : String(error))
  }
}

/**
 * Reads newline-delimited messages until the input ends, writing each answer. This is the stdio
 * transport of MCP: nothing is fetched, and the only files reachable are under the granted roots.
 */
export async function serveMcp(context: McpContext, input: AsyncIterable<string>, write: (line: string) => void): Promise<void> {
  for await (const line of input) {
    if (line.trim() === '') continue
    if (Buffer.byteLength(line) > MAX_MESSAGE_BYTES) {
      write(complained(null, -32600, 'Invalid Request: the message is too large'))
      continue
    }
    const answer = await handleMessage(line, context)
    if (answer !== null) write(answer)
  }
}
