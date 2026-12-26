/** A command could not run: a usage error, or input that is unreadable, oversized or not a diagram. */
export class InputError extends Error {
  readonly lines: readonly string[]

  readonly format?: 'json' | 'utf8'

  constructor(message: string | readonly string[], format?: 'json' | 'utf8') {
    const lines = typeof message === 'string' ? [message] : message
    super(lines.join('\n'))
    this.lines = lines
    this.format = format
  }
}
