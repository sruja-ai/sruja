import { InputError } from './readInput.ts'

export type ContextArgs = {
  path: string
  system?: string
  diagram?: string
  component?: string
  impact?: string
  scope?: 'file'
  flow?: string
  links?: string
  offset?: number
  revision?: string
}

const options = ['system', 'diagram', 'component', 'impact', 'scope', 'flow', 'links', 'offset', 'revision']

/** Only absolute HTTP(S) URLs without credentials qualify for link lookup. */
export function webLink(value: string): boolean {
  if (!/^https?:\/\/[^/?#@]+(?:[/?#]|$)/i.test(value) || /[\s\p{Cc}\\]/u.test(value)) return false
  try {
    const url = new URL(value)
    return !url.username && !url.password && url.hostname !== ''
  } catch {
    return false
  }
}

export function contextArgs(input: Record<string, unknown>): ContextArgs {
  for (const [key, value] of Object.entries(input)) {
    if (key === 'offset') {
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new InputError('offset must be a non-negative integer')
    } else {
      if (key !== 'path' && !options.includes(key)) throw new InputError('unknown context argument: ' + key)
      if (typeof value !== 'string' || !value.trim()) throw new InputError(key + ' needs a non-empty string')
      if (key === 'links' && value !== 'all' && !webLink(value)) throw new InputError('links needs all or an HTTP(S) URL without credentials')
    }
  }
  if (!input.path) throw new InputError('context needs a file path')
  if (input.scope !== undefined && (input.scope !== 'file' || !input.impact || input.system)) {
    throw new InputError('scope must be file and requires impact without a system filter')
  }
  if (input.impact && (input.component || input.flow || input.links)) throw new InputError('impact takes a component ID and cannot be combined with component, flow or links')
  if (input.component && input.flow) throw new InputError('choose one component or flow')
  if (input.offset && !input.revision) throw new InputError('continue with the revision of the first page')
  if (input.revision && !/^sha256:[0-9a-f]{64}$/.test(String(input.revision))) throw new InputError('invalid source revision')
  return input as ContextArgs
}

export function parseContextCommand(args: readonly string[]): ContextArgs {
  const input: Record<string, unknown> = {}
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!
    if (arg === '--json') continue
    if (!arg.startsWith('-')) {
      if ('path' in input) throw new InputError('context takes one file')
      input.path = arg
      continue
    }
    const equals = arg.indexOf('=')
    const key = arg.slice(2, equals < 0 ? undefined : equals)
    if (!arg.startsWith('--') || !options.includes(key) || key in input) throw new InputError('unknown or repeated option: ' + arg)
    const value = equals < 0 ? args[++i] : arg.slice(equals + 1)
    if (!value || (equals < 0 && value.startsWith('--'))) throw new InputError('missing value for ' + arg)
    input[key] = key === 'offset' && /^\d+$/.test(value) ? Number(value) : value
  }
  return contextArgs(input)
}
