#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

/** MCP protocol revision this helper negotiates with `sruja mcp`. */
export const EXPECTED_PROTOCOL_VERSION = '2025-06-18'

/** Default timeout in milliseconds for initialize and tools/list. */
export const DEFAULT_TIMEOUT_MS = 10_000

const USAGE = `Usage:
  node skills/sruja/scripts/capabilities.mjs --allow <dir> [--allow <dir>...]
    [--bin <executable>] [--require <tool>...] [--timeout-ms <ms>] [-- <command> [args...]]

Starts "<command> mcp --allow <dir>..." over stdio, negotiates MCP initialize,
lists the tools the server advertises, and checks every --require tool is present.
Exits 0 when ready, 1 when the executable, handshake, or a required tool fails,
and 2 on invalid arguments or an unsupported Node.js runtime.
`

/**
 * Parse CLI arguments for the capability probe.
 * Throws an Error with a user-facing message when an argument is invalid.
 */
export function parseCliArgs(argv) {
  const allowDirs = []
  const requiredTools = []
  let bin = 'sruja'
  let timeoutMs = DEFAULT_TIMEOUT_MS
  let commandOverride = null
  let help = false

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--') {
      commandOverride = argv.slice(i + 1)
      if (commandOverride.length === 0) {
        throw new Error('Expected a command after "--".')
      }
      break
    }
    if (arg === '--help' || arg === '-h') {
      help = true
      continue
    }
    if (arg === '--allow') {
      const value = argv[++i]
      if (!value) throw new Error('"--allow" requires a directory path.')
      allowDirs.push(value)
      continue
    }
    if (arg === '--bin') {
      const value = argv[++i]
      if (!value) throw new Error('"--bin" requires an executable path or name.')
      bin = value
      continue
    }
    if (arg === '--require') {
      const value = argv[++i]
      if (!value) throw new Error('"--require" requires a tool name.')
      requiredTools.push(value)
      continue
    }
    if (arg === '--timeout-ms') {
      const raw = argv[++i]
      const parsed = Number(raw)
      if (!raw || !Number.isInteger(parsed) || parsed <= 0) {
        throw new Error('"--timeout-ms" requires a positive integer.')
      }
      timeoutMs = parsed
      continue
    }
    throw new Error(`Unknown option: ${arg}`)
  }

  if (help) return { help: true }
  if (allowDirs.length === 0) {
    throw new Error('Provide at least one "--allow <dir>" directory.')
  }

  return {
    help: false,
    command: commandOverride ?? [bin],
    allowDirs,
    requiredTools,
    timeoutMs,
  }
}

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function failureResult(fullCommand, error, partial = {}) {
  return {
    ok: false,
    command: fullCommand,
    protocolVersion: partial.protocolVersion ?? null,
    serverInfo: partial.serverInfo ?? null,
    tools: partial.tools ?? [],
    missingTools: partial.missingTools ?? [],
    error,
  }
}

/**
 * Start a Sruja MCP server over stdio, run `initialize` and `tools/list`,
 * and report whether every required tool is advertised.
 * Never throws on subprocess or protocol failures; returns `{ ok: false, error }`.
 */
export async function probeCapabilities({
  command = ['sruja'],
  allowDirs,
  requiredTools = [],
  timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  if (!Array.isArray(command) || command.length === 0 || !command[0]) {
    return failureResult([], 'Command must be a non-empty array starting with an executable.')
  }
  if (!Array.isArray(allowDirs) || allowDirs.length === 0) {
    return failureResult([], 'Provide at least one granted directory in allowDirs.')
  }

  const executable = command[0]
  const args = [...command.slice(1), 'mcp', ...allowDirs.flatMap((dir) => ['--allow', dir])]
  const fullCommand = [executable, ...args]

  let child
  try {
    child = spawn(executable, args, { stdio: ['pipe', 'pipe', 'pipe'] })
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    return failureResult(fullCommand, `Failed to start "${executable}": ${detail}`)
  }

  let stderr = ''
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (chunk) => {
    if (stderr.length < 4096) stderr += chunk
  })

  const pending = new Map()
  let fatalError = null
  let settled = false

  const failPending = (reason) => {
    if (fatalError === null) fatalError = reason
    for (const entry of pending.values()) {
      clearTimeout(entry.timer)
      entry.reject(new Error(reason))
    }
    pending.clear()
  }

  const formatStderr = () => {
    const trimmed = stderr.trim()
    return trimmed ? ` (stderr: ${trimmed})` : ''
  }

  child.on('error', (error) => {
    const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined
    const detail = error instanceof Error ? error.message : String(error)
    if (code === 'ENOENT') {
      failPending(`Executable "${executable}" not found${formatStderr()}`)
      return
    }
    failPending(`Failed to run "${executable}": ${detail}${formatStderr()}`)
  })

  child.on('close', (code, signal) => {
    settled = true
    if (pending.size > 0) {
      const how = signal ? `signal ${signal}` : `exit code ${code}`
      failPending(`Server exited before answering (${how})${formatStderr()}`)
    }
  })

  const reader = createInterface({ input: child.stdout })
  reader.on('line', (line) => {
    const trimmed = line.trim()
    if (trimmed === '') return
    let message
    try {
      message = JSON.parse(trimmed)
    } catch {
      failPending(`Server wrote invalid JSON on stdout: ${trimmed.slice(0, 200)}`)
      return
    }
    if (!isPlainObject(message) || (typeof message.id !== 'number' && typeof message.id !== 'string')) {
      return
    }
    const entry = pending.get(message.id)
    if (!entry) return
    pending.delete(message.id)
    clearTimeout(entry.timer)
    if (isPlainObject(message.error)) {
      const messageText = typeof message.error.message === 'string' ? message.error.message : JSON.stringify(message.error)
      entry.reject(new Error(`JSON-RPC error ${String(message.error.code ?? 'unknown')}: ${messageText}`))
      return
    }
    entry.resolve(message.result)
  })

  const send = (message) => {
    if (child.stdin.destroyed || !child.stdin.writable) {
      throw new Error(fatalError ?? `Server stdin is not writable${formatStderr()}`)
    }
    child.stdin.write(`${JSON.stringify(message)}\n`)
  }

  const request = (id, method, params) =>
    new Promise((resolvePromise, rejectPromise) => {
      if (fatalError !== null) {
        rejectPromise(new Error(fatalError))
        return
      }
      const timer = setTimeout(() => {
        pending.delete(id)
        rejectPromise(new Error(`Timed out waiting for "${method}" after ${timeoutMs}ms${formatStderr()}`))
      }, timeoutMs)
      pending.set(id, { resolve: resolvePromise, reject: rejectPromise, timer })
      try {
        send({ jsonrpc: '2.0', id, method, params })
      } catch (error) {
        clearTimeout(timer)
        pending.delete(id)
        rejectPromise(error)
      }
    })

  let protocolVersion = null
  let serverInfo = null
  let tools = []

  try {
    const init = await request(1, 'initialize', {
      protocolVersion: EXPECTED_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: 'sruja-skill-capabilities', version: '1.0.0' },
    })

    if (!isPlainObject(init) || typeof init.protocolVersion !== 'string') {
      return failureResult(fullCommand, 'Server initialize response is missing protocolVersion.')
    }
    protocolVersion = init.protocolVersion
    serverInfo = isPlainObject(init.serverInfo) ? init.serverInfo : null

    if (protocolVersion !== EXPECTED_PROTOCOL_VERSION) {
      return failureResult(
        fullCommand,
        `Unsupported MCP protocolVersion "${protocolVersion}"; expected "${EXPECTED_PROTOCOL_VERSION}".`,
        { protocolVersion, serverInfo },
      )
    }

    if (!isPlainObject(init.capabilities) || !isPlainObject(init.capabilities.tools)) {
      return failureResult(fullCommand, 'Server does not advertise MCP tools capability.', {
        protocolVersion,
        serverInfo,
      })
    }

    send({ jsonrpc: '2.0', method: 'notifications/initialized' })

    const listed = await request(2, 'tools/list', {})
    if (!isPlainObject(listed) || !Array.isArray(listed.tools)) {
      return failureResult(fullCommand, 'Server tools/list response is missing a tools array.', {
        protocolVersion,
        serverInfo,
      })
    }

    tools = listed.tools
      .filter((tool) => isPlainObject(tool) && typeof tool.name === 'string' && tool.name !== '')
      .map((tool) => tool.name)

    const missingTools = [...new Set(requiredTools)].filter((name) => !tools.includes(name))
    if (missingTools.length > 0) {
      return failureResult(
        fullCommand,
        `Missing required tool(s): ${missingTools.join(', ')}`,
        { protocolVersion, serverInfo, tools, missingTools },
      )
    }

    return {
      ok: true,
      command: fullCommand,
      protocolVersion,
      serverInfo,
      tools,
      missingTools: [],
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    return failureResult(fullCommand, detail, { protocolVersion, serverInfo, tools })
  } finally {
    reader.close()
    if (!child.stdin.destroyed) child.stdin.end()
    if (!settled && child.exitCode === null) {
      const killer = setTimeout(() => {
        if (!settled && child.exitCode === null) child.kill('SIGKILL')
      }, 1000)
      killer.unref()
      child.kill('SIGTERM')
    }
  }
}

async function main() {
  let parsed
  try {
    parsed = parseCliArgs(process.argv.slice(2))
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    process.stderr.write(`${detail}\n\n${USAGE}`)
    process.exitCode = 2
    return
  }

  if (parsed.help) {
    process.stdout.write(USAGE)
    return
  }

  const result = await probeCapabilities(parsed)
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
  process.exitCode = result.ok ? 0 : 1
}

function invokedDirectly(meta, argv) {
  if (typeof meta.main === 'boolean') return meta.main
  if (typeof argv[1] !== 'string' || argv[1] === '') return false
  try {
    return realpathSync.native(argv[1]) === realpathSync.native(fileURLToPath(meta.url))
  } catch {
    return false
  }
}

if (invokedDirectly(import.meta, process.argv)) {
  if (typeof import.meta.main !== 'boolean') {
    process.stderr.write(`This capability helper needs import.meta.main (Node.js 22.18+ on 22.x, 24.2+ on 24.x, or 26+); this is Node.js ${process.versions.node}. Install a newer Node.js and run the command again.\n`)
    process.exitCode = 2
  } else {
    await main()
  }
}
