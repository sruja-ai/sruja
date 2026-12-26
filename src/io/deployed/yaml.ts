/*
 * A fast, dependency-free YAML subset parser for docker-compose.yml and multi-document
 * Kubernetes manifests (spec 19, N.6). Runs entirely in the browser with no external dependency.
 */

type Line = { indent: number; text: string }

/** Splits YAML text into trimmed-right lines with indentation, stripping comments outside quotes. */
function tokenize(input: string): Line[] {
  const raw = input.replace(/\r\n?/g, '\n').split('\n')
  const out: Line[] = []
  for (const line of raw) {
    const cleaned = stripComment(line)
    if (cleaned.trim() === '') continue
    // Tabs at indent start are treated as two spaces so slightly messy files still parse.
    // `indent` is that visual width, but the text must be sliced at the character offset of
    // the first non-whitespace character — the two diverge whenever a tab is present.
    let indent = 0
    let offset = 0
    while (offset < cleaned.length && (cleaned[offset] === ' ' || cleaned[offset] === '\t')) {
      indent += cleaned[offset] === '\t' ? 2 : 1
      offset++
    }
    out.push({ indent, text: cleaned.slice(offset).trimEnd() })
  }
  return out
}

function stripComment(line: string): string {
  let quote: '"' | "'" | null = null
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!
    if (quote === "'") {
      if (ch === "'") quote = null
      continue
    }
    if (quote === '"') {
      if (ch === '\\') i++
      else if (ch === '"') quote = null
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
    } else if (ch === '#' && (i === 0 || line[i - 1] === ' ' || line[i - 1] === '\t')) {
      return line.slice(0, i)
    }
  }
  return line
}

/** Parses one or more YAML documents (separated by `---`) into plain JS values. */
export function parseYamlDocuments(input: string): unknown[] {
  const lines = tokenize(input)
  const docs: Line[][] = []
  let current: Line[] = []
  for (const line of lines) {
    if (line.indent === 0 && (line.text === '---' || line.text.startsWith('--- '))) {
      if (current.length > 0) docs.push(current)
      current = []
      const rest = line.text.slice(3).trim()
      if (rest !== '') current.push({ indent: 0, text: rest })
      continue
    }
    if (line.indent === 0 && line.text === '...') {
      if (current.length > 0) docs.push(current)
      current = []
      continue
    }
    current.push(line)
  }
  if (current.length > 0) docs.push(current)
  return docs.map((doc) => parseNode(doc, 0, new Map()).value)
}

export function parseYaml(input: string): unknown {
  return parseYamlDocuments(input)[0]
}

function parseNode(lines: readonly Line[], index: number, anchors: Map<string, unknown>): { value: unknown; next: number } {
  if (index >= lines.length) return { value: null, next: index }
  const line = lines[index]!
  if (line.text === '-' || line.text.startsWith('- ')) {
    return parseSequence(lines, index, line.indent, anchors)
  }
  if (line.text.startsWith('{') || line.text.startsWith('[')) {
    return { value: parseFlow(line.text), next: index + 1 }
  }
  if (splitKeyVal(line.text) !== null) {
    return parseMapping(lines, index, line.indent, anchors)
  }
  return { value: parseScalar(line.text, anchors), next: index + 1 }
}

function parseSequence(lines: readonly Line[], start: number, indent: number, anchors: Map<string, unknown>): { value: unknown[]; next: number } {
  const items: unknown[] = []
  let i = start
  while (i < lines.length) {
    const line = lines[i]!
    if (line.indent < indent) break
    if (line.indent > indent) break
    if (!(line.text === '-' || line.text.startsWith('- '))) break

    const after = line.text.slice(1).trim()
    i++
    if (after === '') {
      if (i < lines.length && lines[i]!.indent > indent) {
        const nested = parseNode(lines, i, anchors)
        items.push(nested.value)
        i = nested.next
      } else {
        items.push(null)
      }
      continue
    }

    // Inline mapping item inside a sequence (`- name: api`).
    // One in braces (`- { name: api }`) is read whole, below.
    const kv = /^[{[]/.test(after) ? null : splitKeyVal(after)
    if (kv !== null) {
      const itemIndent = indent + 2
      const synthetic: Line[] = [{ indent: itemIndent, text: after }]
      while (i < lines.length && lines[i]!.indent >= itemIndent) {
        synthetic.push(lines[i]!)
        i++
      }
      items.push(parseMapping(synthetic, 0, itemIndent, anchors).value)
      continue
    }

    if (after === '|' || after === '>') {
      const block = readBlockScalar(lines, i, indent)
      items.push(block.value)
      i = block.next
      continue
    }

    items.push(parseScalar(after, anchors))
  }
  return { value: items, next: i }
}

function parseMapping(lines: readonly Line[], start: number, indent: number, anchors: Map<string, unknown>): { value: Record<string, unknown>; next: number } {
  const obj: Record<string, unknown> = {}
  let i = start
  while (i < lines.length) {
    const line = lines[i]!
    if (line.indent < indent) break
    if (line.indent > indent) {
      i++
      continue
    }
    if (line.text === '-' || line.text.startsWith('- ')) break
    const kv = splitKeyVal(line.text)
    if (!kv) break

    const key = unquote(kv.key)
    const rest = kv.val.trim()
    i++

    // Merge key `<<: *anchor`
    if (key === '<<') {
      const merged = parseScalar(rest, anchors)
      if (merged && typeof merged === 'object' && !Array.isArray(merged)) {
        Object.assign(obj, merged)
      }
      continue
    }

    if (rest === '|' || rest === '>') {
      const block = readBlockScalar(lines, i, indent)
      obj[key] = block.value
      i = block.next
      continue
    }

    let anchorName: string | null = null
    let effective = rest
    if (rest.startsWith('&')) {
      const space = rest.indexOf(' ')
      if (space === -1) {
        anchorName = rest.slice(1)
        effective = ''
      } else {
        anchorName = rest.slice(1, space)
        effective = rest.slice(space + 1).trim()
      }
    }

    let value: unknown
    if (effective === '') {
      if (i < lines.length && (lines[i]!.indent > indent || (lines[i]!.indent === indent && (lines[i]!.text === '-' || lines[i]!.text.startsWith('- '))))) {
        const nested = parseNode(lines, i, anchors)
        value = nested.value
        i = nested.next
      } else {
        value = null
      }
    } else {
      value = parseScalar(effective, anchors)
    }
    if (anchorName) anchors.set(anchorName, value)
    obj[key] = value
  }
  return { value: obj, next: i }
}

function readBlockScalar(lines: readonly Line[], start: number, parentIndent: number): { value: string; next: number } {
  const parts: string[] = []
  let i = start
  while (i < lines.length && lines[i]!.indent > parentIndent) {
    parts.push(lines[i]!.text)
    i++
  }
  return { value: parts.join('\n'), next: i }
}

function splitKeyVal(text: string): { key: string; val: string } | null {
  let quote: '"' | "'" | null = null
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    if (quote === "'") {
      if (ch === "'") quote = null
      continue
    }
    if (quote === '"') {
      if (ch === '\\') i++
      else if (ch === '"') quote = null
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === ':' && (i + 1 === text.length || text[i + 1] === ' ')) {
      return { key: text.slice(0, i).trim(), val: text.slice(i + 1) }
    }
  }
  return null
}

function parseScalar(raw: string, anchors: Map<string, unknown>): unknown {
  const text = raw.trim()
  if (text === '' || text === 'null' || text === '~') return null
  if (text.startsWith('*')) return anchors.get(text.slice(1)) ?? null
  if (text === 'true') return true
  if (text === 'false') return false
  if (text.startsWith('[') || text.startsWith('{')) return parseFlow(text)
  if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"))) {
    return unquote(text)
  }
  if (/^-?\d+(\.\d+)?$/.test(text)) return Number(text)
  return text
}

function parseFlow(text: string): unknown {
  const trimmed = text.trim()
  if (trimmed.startsWith('[')) {
    const inner = trimmed.slice(1, trimmed.lastIndexOf(']')).trim()
    if (inner === '') return []
    return splitFlow(inner).map((item) => parseScalar(item, new Map()))
  }
  if (trimmed.startsWith('{')) {
    const inner = trimmed.slice(1, trimmed.lastIndexOf('}')).trim()
    if (inner === '') return {}
    const out: Record<string, unknown> = {}
    for (const part of splitFlow(inner)) {
      const kv = splitKeyVal(part)
      if (kv) out[unquote(kv.key)] = parseScalar(kv.val, new Map())
    }
    return out
  }
  return trimmed
}

function splitFlow(inner: string): string[] {
  const parts: string[] = []
  let depth = 0
  let quote: '"' | "'" | null = null
  let start = 0
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]!
    if (quote) {
      if (ch === '\\' && quote === '"') i++
      else if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'") quote = ch
    else if (ch === '[' || ch === '{') depth++
    else if (ch === ']' || ch === '}') depth--
    else if (ch === ',' && depth === 0) {
      parts.push(inner.slice(start, i).trim())
      start = i + 1
    }
  }
  const tail = inner.slice(start).trim()
  if (tail !== '') parts.push(tail)
  return parts
}

function unquote(text: string): string {
  if (text.length >= 2 && ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'")))) {
    return text.slice(1, -1).replace(/\\"/g, '"').replace(/\\n/g, '\n')
  }
  return text
}
