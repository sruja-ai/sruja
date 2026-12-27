export type MessageValues = Record<string, string | number>

export type MessagePart =
  | string
  | { type: 'arg'; name: string }
  | { type: 'plural' | 'select'; name: string; options: Record<string, MessagePart[]> }

/** Parses the small message syntax: values, plural and select expressions with nested branches. */
export function parseMessage(source: string): MessagePart[] {
  let at = 0
  const readWhile = (pattern: RegExp): string => {
    const start = at
    while (at < source.length && pattern.test(source[at]!)) at += 1
    return source.slice(start, at)
  }
  const skipSpace = () => {
    while (at < source.length && /\s/.test(source[at]!)) at += 1
  }
  const parseParts = (inside: boolean): MessagePart[] => {
    const parts: MessagePart[] = []
    let text = ''
    let closed = false
    const flush = () => {
      if (text) parts.push(text)
      text = ''
    }
    while (at < source.length) {
      const char = source[at]!
      if (char === '}') {
        if (!inside) {
          text += char
          at += 1
          continue
        }
        at += 1
        closed = true
        break
      }
      if (char !== '{') {
        text += char
        at += 1
        continue
      }
      const start = at
      at += 1
      const name = readWhile(/[a-zA-Z0-9_]/)
      if (!name) {
        text += '{'
        continue
      }
      skipSpace()
      if (source[at] === '}') {
        at += 1
        flush()
        parts.push({ type: 'arg', name })
        continue
      }
      if (source[at] !== ',') {
        text += source.slice(start, at)
        continue
      }
      at += 1
      skipSpace()
      const kind = readWhile(/[a-zA-Z]/)
      if (kind !== 'plural' && kind !== 'select') {
        text += source.slice(start, at)
        continue
      }
      skipSpace()
      if (source[at] !== ',') {
        text += source.slice(start, at)
        continue
      }
      at += 1
      const options: Record<string, MessagePart[]> = {}
      for (;;) {
        skipSpace()
        if (at >= source.length) throw new Error(`Unclosed ${kind} in message: ${source}`)
        if (source[at] === '}') {
          at += 1
          break
        }
        const selector = readWhile(/[a-zA-Z0-9_=]+/)
        if (!selector) throw new Error(`Missing ${kind} selector in message: ${source}`)
        skipSpace()
        if (source[at] !== '{') throw new Error(`Missing branch brace in message: ${source}`)
        at += 1
        options[selector] = parseParts(true)
      }
      flush()
      parts.push({ type: kind, name, options })
    }
    if (inside && !closed) throw new Error(`Unclosed branch in message: ${source}`)
    flush()
    return parts
  }
  return parseParts(false)
}

/** Formats a message for one locale. Missing values keep their placeholder; missing cases use other. */
export function formatMessage(source: string, values: MessageValues = {}, locale = 'en'): string {
  const parts = parseMessage(source)
  const render = (list: readonly MessagePart[], hash?: string): string =>
    list
      .map((part) => {
        if (typeof part === 'string') return hash === undefined ? part : part.replace(/#/g, hash)
        if (part.type === 'arg') {
          const value = values[part.name]
          return value === undefined ? `{${part.name}}` : String(value)
        }
        if (part.type === 'plural') {
          const value = values[part.name]
          const number = typeof value === 'number' ? value : Number(value ?? 0)
          const category = new Intl.PluralRules(locale).select(number)
          const branch = part.options[category] ?? part.options.other
          return branch ? render(branch, String(value ?? number)) : ''
        }
        const selected = String(values[part.name] ?? '')
        const branch = part.options[selected] ?? part.options.other
        return branch ? render(branch, hash) : ''
      })
      .join('')
  return render(parts)
}
