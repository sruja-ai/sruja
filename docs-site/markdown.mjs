/*
 * Zero-dependency block Markdown-to-HTML renderer for the curated Sruja docs.
 * Supports headings with anchored IDs, fenced code blocks, GFM tables,
 * blockquotes, ordered/unordered lists (including nesting), horizontal rules
 * and paragraphs. Inline formatting and link rewriting live in inline.mjs.
 */

import { escapeHtml, renderInline, slugifyHeading, stripInlineMarkdown } from './inline.mjs'

export { escapeHtml, resolveDocLink, slugifyHeading, stripInlineMarkdown } from './inline.mjs'

function splitTableRow(line) {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  const cells = []
  let current = ''
  let inCode = false
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i]
    if (ch === '\\' && trimmed[i + 1] === '|') {
      current += '|'
      i++
    } else if (ch === '`') {
      inCode = !inCode
      current += ch
    } else if (ch === '|' && !inCode) {
      cells.push(current.trim())
      current = ''
    } else {
      current += ch
    }
  }
  cells.push(current.trim())
  return cells
}

function isTableSeparator(line) {
  if (!line || !line.includes('|')) return false
  const cells = splitTableRow(line)
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell))
}

function isListLine(line) {
  return /^(\s*)([-*+]|\d+\.)\s+(.*)$/.exec(line)
}

function isBlockStart(lines, index) {
  const line = lines[index]
  if (!line.trim()) return true
  if (/^(`{3,}|~{3,})/.test(line.trimStart())) return true
  if (/^#{1,6}\s+/.test(line)) return true
  if (/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)) return true
  if (/^>\s?/.test(line)) return true
  if (isListLine(line)) return true
  if (line.includes('|') && isTableSeparator(lines[index + 1])) return true
  return false
}

function renderCodeBlock(code, lang) {
  const safeLang = lang ? lang.replace(/[^a-zA-Z0-9_-]/g, '') : ''
  const classAttr = safeLang ? ` class="language-${escapeHtml(safeLang)}"` : ''
  const langLabel = safeLang ? `<span class="docs-code__lang">${escapeHtml(safeLang)}</span>` : ''
  return `<div class="docs-code" data-code-wrap>${langLabel}<pre><code${classAttr}>${escapeHtml(code)}</code></pre></div>`
}

function parseList(lines, startIndex, sourceFile, context, images) {
  const firstMatch = isListLine(lines[startIndex])
  const baseIndent = firstMatch[1].length
  const ordered = /^\d+\.$/.test(firstMatch[2])
  const tag = ordered ? 'ol' : 'ul'
  const items = []
  let i = startIndex

  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) {
      let next = i + 1
      while (next < lines.length && !lines[next].trim()) next++
      const nextMatch = next < lines.length ? isListLine(lines[next]) : null
      if (nextMatch && nextMatch[1].length >= baseIndent) {
        i = next
        continue
      }
      break
    }
    const match = isListLine(line)
    if (!match || match[1].length < baseIndent) break
    if (match[1].length === baseIndent) {
      if (/^\d+\.$/.test(match[2]) !== ordered) break
      const bodyParts = [match[3]]
      i++
      const nestedHtml = []
      while (i < lines.length) {
        const cont = lines[i]
        if (!cont.trim()) {
          let next = i + 1
          while (next < lines.length && !lines[next].trim()) next++
          const nextMatch = next < lines.length ? isListLine(lines[next]) : null
          if (nextMatch && nextMatch[1].length > baseIndent) {
            i = next
            continue
          }
          if (next < lines.length && /^(\s+)/.exec(lines[next])?.[1].length > baseIndent) {
            i = next
            continue
          }
          break
        }
        const subMatch = isListLine(cont)
        if (subMatch && subMatch[1].length > baseIndent) {
          const nested = parseList(lines, i, sourceFile, context, images)
          nestedHtml.push(nested.html)
          i = nested.nextIndex
          continue
        }
        if (subMatch && subMatch[1].length <= baseIndent) break
        if (/^(`{3,}|~{3,})/.test(cont.trimStart())) {
          const fenceMatch = /^(\s*)(`{3,}|~{3,})(.*)$/.exec(cont)
          const marker = fenceMatch[2]
          const lang = fenceMatch[3].trim()
          const codeLines = []
          i++
          while (i < lines.length && !lines[i].trimStart().startsWith(marker)) {
            codeLines.push(lines[i].slice(Math.min(fenceMatch[1].length, lines[i].search(/\S|$/))))
            i++
          }
          if (i < lines.length) i++
          nestedHtml.push(renderCodeBlock(codeLines.join('\n'), lang))
          continue
        }
        const indent = /^(\s*)/.exec(cont)[1].length
        if (indent > baseIndent || !isBlockStart(lines, i)) {
          bodyParts.push(cont.trim())
          i++
          continue
        }
        break
      }
      const itemContent = renderInline(bodyParts.join(' '), sourceFile, context, images)
      items.push(`<li>${itemContent}${nestedHtml.join('')}</li>`)
    } else {
      const nested = parseList(lines, i, sourceFile, context, images)
      if (items.length > 0) {
        items[items.length - 1] = items[items.length - 1].replace(/<\/li>$/, () => `${nested.html}</li>`)
      } else {
        items.push(`<li>${nested.html}</li>`)
      }
      i = nested.nextIndex
    }
  }
  return { html: `<${tag}>${items.join('\n')}</${tag}>`, nextIndex: i }
}

/**
 * Renders Markdown to HTML and extracts heading metadata, search sections and local images.
 * @param {string} markdown
 * @param {string} sourceFile - repo-relative path like 'docs/cli.md'
 * @param {{ isDirectory?: (repoPath: string) => boolean }} [context]
 */
export function renderMarkdown(markdown, sourceFile, context = {}) {
  const lines = String(markdown ?? '').replace(/\r\n/g, '\n').split('\n')
  const blocks = []
  const headings = []
  const slugCounts = new Map()
  const images = new Map()
  const sections = []
  let currentSection = { id: '', heading: '', text: [] }
  let docTitle = ''

  const pushSection = () => {
    const joined = currentSection.text.join(' ').replace(/\s+/g, ' ').trim()
    if (joined || currentSection.heading) {
      sections.push({ id: currentSection.id, heading: currentSection.heading, text: joined })
    }
  }

  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) {
      i++
      continue
    }

    const fence = /^(`{3,}|~{3,})(.*)$/.exec(line.trimStart())
    if (fence) {
      const marker = fence[1]
      const lang = fence[2].trim()
      const codeLines = []
      i++
      while (i < lines.length && !lines[i].trimStart().startsWith(marker)) {
        codeLines.push(lines[i])
        i++
      }
      if (i < lines.length) i++
      const codeText = codeLines.join('\n')
      blocks.push(renderCodeBlock(codeText, lang))
      currentSection.text.push(codeText)
      continue
    }

    const headingMatch = /^(#{1,6})\s+(.*)$/.exec(line)
    if (headingMatch) {
      const level = headingMatch[1].length
      const rawHeading = headingMatch[2].replace(/\s+#+\s*$/, '').trim()
      const plain = stripInlineMarkdown(rawHeading)
      const baseSlug = slugifyHeading(rawHeading) || 'section'
      const seen = slugCounts.get(baseSlug) ?? 0
      slugCounts.set(baseSlug, seen + 1)
      const id = seen === 0 ? baseSlug : `${baseSlug}-${seen}`

      if (level === 1 && !docTitle) docTitle = plain
      if (level >= 2 && level <= 3) headings.push({ level, id, text: plain })
      if (level <= 3) {
        pushSection()
        currentSection = { id: level === 1 ? '' : id, heading: plain, text: [] }
      }
      const inner = renderInline(rawHeading, sourceFile, context, images)
      if (level === 1) {
        blocks.push(`<h1 id="${escapeHtml(id)}">${inner}</h1>`)
      } else {
        const anchor = `<a class="docs-anchor" href="#${escapeHtml(id)}" aria-label="Link to ${escapeHtml(plain)}">#</a>`
        blocks.push(`<h${level} id="${escapeHtml(id)}">${inner}${anchor}</h${level}>`)
      }
      i++
      continue
    }

    if (/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
      blocks.push('<hr />')
      i++
      continue
    }

    if (line.includes('|') && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(line)
      i += 2
      const rows = []
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitTableRow(lines[i]))
        i++
      }
      const thead = `<thead role="rowgroup"><tr role="row">${headers.map((h) => `<th role="columnheader" scope="col">${renderInline(h, sourceFile, context, images)}</th>`).join('')}</tr></thead>`
      const tbodyRows = rows.map((row) => {
        const cells = headers.map((h, idx) => {
          const value = renderInline(row[idx] ?? '', sourceFile, context, images)
          const label = escapeHtml(stripInlineMarkdown(h))
          return `<td role="cell"><span class="docs-cell-label" aria-hidden="true">${label}</span>${value}</td>`
        }).join('')
        return `<tr role="row">${cells}</tr>`
      })
      // Preserve the accessible table structure when a compact layout stacks cells.
      blocks.push(`<div class="docs-table-wrap"><table role="table">${thead}<tbody role="rowgroup">${tbodyRows.join('')}</tbody></table></div>`)
      currentSection.text.push(headers.map(stripInlineMarkdown).join(' '))
      for (const row of rows) currentSection.text.push(row.map(stripInlineMarkdown).join(' '))
      continue
    }

    if (/^>\s?/.test(line)) {
      const quoteLines = []
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^>\s?/, ''))
        i++
      }
      const inner = renderMarkdown(quoteLines.join('\n'), sourceFile, context)
      for (const [k, v] of inner.images) images.set(k, v)
      blocks.push(`<blockquote>${inner.html}</blockquote>`)
      currentSection.text.push(quoteLines.map(stripInlineMarkdown).join(' '))
      continue
    }

    if (isListLine(line)) {
      const list = parseList(lines, i, sourceFile, context, images)
      blocks.push(list.html)
      currentSection.text.push(lines.slice(i, list.nextIndex).map(stripInlineMarkdown).join(' '))
      i = list.nextIndex
      continue
    }

    const paraLines = []
    while (i < lines.length && !isBlockStart(lines, i)) {
      paraLines.push(lines[i].trim())
      i++
    }
    const paraText = paraLines.join(' ')
    blocks.push(`<p>${renderInline(paraText, sourceFile, context, images)}</p>`)
    currentSection.text.push(stripInlineMarkdown(paraText))
  }

  pushSection()
  return {
    html: blocks.join('\n'),
    title: docTitle,
    headings,
    sections,
    images,
  }
}
