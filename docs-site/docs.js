/* Client-side progressive enhancement for /docs/.
 * External script (zero inline JS, zero eval, zero WASM) compatible with sruja-home CSP.
 */

const menuBtn = document.getElementById('docs-menu-btn')
const sidebar = document.getElementById('docs-sidebar')
const sidebarClose = document.getElementById('docs-sidebar-close')
const backdrop = document.getElementById('docs-backdrop')

function setDrawerOpen(open, restoreFocus = false) {
  if (!sidebar || !menuBtn || !backdrop) return
  sidebar.classList.toggle('is-open', open)
  backdrop.hidden = !open
  for (const element of document.querySelectorAll('.docs-toolbar, .docs-main, .docs-toc, body > footer, .skip')) {
    element.inert = open
  }
  menuBtn.setAttribute('aria-expanded', String(open))
  if (open) {
    sidebarClose?.focus()
  } else if (restoreFocus) {
    menuBtn.focus()
  }
}

window.matchMedia('(max-width: 960px)').addEventListener('change', (event) => {
  if (!event.matches && sidebar?.classList.contains('is-open')) setDrawerOpen(false)
})
sidebar?.addEventListener('click', (event) => {
  if (event.target.closest('a') && sidebar.classList.contains('is-open')) setDrawerOpen(false, true)
})

menuBtn?.addEventListener('click', () => {
  const isOpen = menuBtn.getAttribute('aria-expanded') === 'true'
  setDrawerOpen(!isOpen, false)
})
sidebarClose?.addEventListener('click', () => setDrawerOpen(false, true))
backdrop?.addEventListener('click', () => setDrawerOpen(false, true))

// Copy buttons for fenced code blocks.
for (const wrap of document.querySelectorAll('[data-code-wrap]')) {
  const code = wrap.querySelector('code')
  if (!code || !navigator.clipboard) continue
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = 'docs-copy-btn'
  btn.textContent = 'Copy'
  btn.setAttribute('aria-label', 'Copy code snippet')
  const status = document.createElement('span')
  status.className = 'sr-only'
  status.setAttribute('role', 'status')
  status.setAttribute('aria-live', 'polite')
  let timer
  const announce = (label, message) => {
    btn.textContent = label
    btn.setAttribute('aria-label', message)
    status.textContent = ''
    requestAnimationFrame(() => {
      status.textContent = message
    })
    clearTimeout(timer)
    timer = setTimeout(() => {
      btn.textContent = 'Copy'
      btn.setAttribute('aria-label', 'Copy code snippet')
      status.textContent = ''
    }, 1800)
  }
  btn.addEventListener('click', () => {
    navigator.clipboard.writeText(code.textContent ?? '').then(
      () => announce('Copied', 'Code snippet copied'),
      () => announce('Failed', 'Could not copy code snippet'),
    )
  })
  wrap.append(btn, status)
}

// Highlight active section in the right-hand table of contents.
const tocLinks = Array.from(document.querySelectorAll('.docs-toc a[href^="#"]'))
if (tocLinks.length > 0 && 'IntersectionObserver' in window) {
  const linkById = new Map()
  const targets = []
  for (const link of tocLinks) {
    const id = link.getAttribute('href').slice(1)
    const target = document.getElementById(id)
    if (target) {
      linkById.set(id, link)
      targets.push(target)
    }
  }
  const setActive = (id) => {
    for (const [key, link] of linkById) {
      link.classList.toggle('is-active', key === id)
    }
  }
  const observer = new IntersectionObserver(
    (entries) => {
      const visible = entries.filter((entry) => entry.isIntersecting)
      if (visible.length > 0) {
        visible.sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        setActive(visible[0].target.id)
      }
    },
    { rootMargin: '-72px 0px -70% 0px', threshold: [0, 1] },
  )
  for (const target of targets) observer.observe(target)
}

// Accessible keyboard search dialog backed by /docs/search-index.json.
const searchDialog = document.getElementById('docs-search-dialog')
const searchInput = document.getElementById('docs-search-input')
const searchClose = document.getElementById('docs-search-close')
const searchResults = document.getElementById('docs-search-results')
const searchStatus = document.getElementById('docs-search-status')

let searchIndex = null
let searchIndexError = false
let activeResultIdx = -1
let lastFocusedBeforeSearch = null

async function loadSearchIndex() {
  if (searchIndex || searchIndexError) return
  try {
    const response = await fetch('/docs/search-index.json')
    if (!response.ok) throw new Error(String(response.status))
    searchIndex = await response.json()
  } catch {
    searchIndexError = true
  }
}

function appendHighlightedText(parent, text, queryTerms) {
  const source = String(text ?? '')
  if (queryTerms.length === 0) {
    parent.textContent = source
    return
  }
  const escaped = queryTerms.map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const pattern = new RegExp(`(${escaped.join('|')})`, 'gi')
  let lastIndex = 0
  for (const match of source.matchAll(pattern)) {
    const idx = match.index ?? 0
    if (idx > lastIndex) parent.append(source.slice(lastIndex, idx))
    const mark = document.createElement('mark')
    mark.textContent = match[0]
    parent.append(mark)
    lastIndex = idx + match[0].length
  }
  if (lastIndex < source.length) parent.append(source.slice(lastIndex))
}

function scoreEntry(entry, rawQuery, terms) {
  const title = entry.title.toLowerCase()
  const pageTitle = entry.pageTitle.toLowerCase()
  const heading = entry.heading.toLowerCase()
  const text = entry.text.toLowerCase()
  let score = 0
  for (const term of terms) {
    const inTitle = title.includes(term) || pageTitle.includes(term)
    const inHeading = heading.includes(term)
    const inText = text.includes(term)
    if (!inTitle && !inHeading && !inText) return 0
    if (inTitle) score += 12
    if (inHeading) score += 8
    if (inText) score += 3
  }
  if (heading.includes(rawQuery)) score += 10
  if (title.includes(rawQuery)) score += 14
  if (text.includes(rawQuery)) score += 4
  return score
}

function renderEmpty(message) {
  if (!searchResults) return
  searchResults.replaceChildren()
  const li = document.createElement('li')
  li.className = 'docs-search-empty'
  li.textContent = message
  searchResults.append(li)
  activeResultIdx = -1
  searchInput?.removeAttribute('aria-activedescendant')
  if (searchStatus) searchStatus.textContent = message
}

function updateActiveOption(index) {
  if (!searchResults || !searchInput) return
  const items = Array.from(searchResults.querySelectorAll('[role="option"]'))
  if (items.length === 0) {
    activeResultIdx = -1
    searchInput.removeAttribute('aria-activedescendant')
    return
  }
  const bounded = (index + items.length) % items.length
  activeResultIdx = bounded
  items.forEach((item, idx) => {
    const selected = idx === bounded
    item.setAttribute('aria-selected', String(selected))
    if (selected) {
      searchInput.setAttribute('aria-activedescendant', item.id)
      item.scrollIntoView({ block: 'nearest' })
    }
  })
}

function buildMatchSnippet(entry, terms) {
  const full = String(entry.text ?? '')
  if (terms.length === 0 || full.length <= 180) return entry.snippet
  const lower = full.toLowerCase()
  const firstHit = terms
    .map((term) => lower.indexOf(term))
    .filter((idx) => idx >= 0)
    .sort((a, b) => a - b)[0]
  if (firstHit === undefined || firstHit < 120) return entry.snippet
  let start = Math.max(0, firstHit - 60)
  if (start > 0) {
    const nextSpace = full.indexOf(' ', start)
    if (nextSpace !== -1 && nextSpace < firstHit) start = nextSpace + 1
  }
  let end = Math.min(full.length, start + 190)
  if (end < full.length) {
    const lastSpace = full.lastIndexOf(' ', end)
    if (lastSpace > start + 100) end = lastSpace
  }
  const prefix = start > 0 ? '…' : ''
  const suffix = end < full.length ? '…' : ''
  return `${prefix}${full.slice(start, end).trim()}${suffix}`
}

function renderSearchResults(raw) {
  if (!searchResults) return
  const query = raw.trim().toLowerCase()
  if (searchIndexError) {
    renderEmpty('Search index could not be loaded. Try reloading the page.')
    return
  }
  if (!searchIndex) {
    renderEmpty('Loading search index…')
    return
  }
  const terms = query ? query.split(/\s+/).filter(Boolean) : []
  const matches = query
    ? searchIndex
        .map((entry) => ({ entry, score: scoreEntry(entry, query, terms) }))
        .filter((item) => item.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 12)
        .map((item) => item.entry)
    : searchIndex.filter((entry, idx, arr) => arr.findIndex((other) => other.title === entry.title) === idx).slice(0, 8)

  if (matches.length === 0) {
    renderEmpty(`No results for "${raw.trim()}".`)
    return
  }

  searchResults.replaceChildren()
  matches.forEach((entry, idx) => {
    const li = document.createElement('li')
    li.className = 'docs-search-item'
    li.id = `docs-search-opt-${idx}`
    li.setAttribute('role', 'option')
    li.setAttribute('aria-selected', 'false')

    const link = document.createElement('a')
    link.href = entry.url
    link.addEventListener('click', () => {
      searchDialog?.close()
    })

    const meta = document.createElement('span')
    meta.className = 'docs-search-item__meta'
    meta.textContent = `${entry.group} · ${entry.title}`

    const heading = document.createElement('span')
    heading.className = 'docs-search-item__heading'
    appendHighlightedText(heading, entry.heading, terms)

    const snippet = document.createElement('span')
    snippet.className = 'docs-search-item__snippet'
    appendHighlightedText(snippet, buildMatchSnippet(entry, terms), terms)

    link.append(meta, heading, snippet)
    li.append(link)
    searchResults.append(li)
  })

  updateActiveOption(0)
  if (searchStatus) {
    searchStatus.textContent = query
      ? `${matches.length} ${matches.length === 1 ? 'result' : 'results'} for ${raw.trim()}`
      : `Showing ${matches.length} recommended docs pages`
  }
}

async function openSearch() {
  if (!searchDialog || !searchInput) return
  lastFocusedBeforeSearch = document.activeElement
  if (sidebar?.classList.contains('is-open')) setDrawerOpen(false, false)
  if (!searchDialog.open) searchDialog.showModal()
  searchInput.focus()
  searchInput.select()
  renderSearchResults(searchInput.value)
  await loadSearchIndex()
  renderSearchResults(searchInput.value)
}

const jump = document.querySelector('.docs-jump')
jump?.addEventListener('click', (event) => {
  if (event.target.closest('a')) jump.open = false
})
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && jump?.open) {
    jump.open = false
    jump.querySelector('summary').focus()
  }
})

for (const opener of document.querySelectorAll('[data-open-search]')) {
  opener.addEventListener('click', () => {
    void openSearch()
  })
}
searchClose?.addEventListener('click', () => searchDialog?.close())
searchDialog?.addEventListener('click', (event) => {
  if (event.target === searchDialog) searchDialog.close()
})
searchDialog?.addEventListener('close', () => {
  if (lastFocusedBeforeSearch instanceof HTMLElement) {
    lastFocusedBeforeSearch.focus()
  }
})
searchInput?.addEventListener('input', () => {
  renderSearchResults(searchInput.value)
})
searchInput?.addEventListener('keydown', (event) => {
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    updateActiveOption(activeResultIdx + 1)
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    updateActiveOption(activeResultIdx - 1)
  } else if (event.key === 'Escape') {
    event.preventDefault()
    searchDialog?.close()
  } else if (event.key === 'Enter' && activeResultIdx >= 0) {
    const activeLink = document.getElementById(`docs-search-opt-${activeResultIdx}`)?.querySelector('a')
    if (activeLink) {
      event.preventDefault()
      activeLink.click()
    }
  }
})

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && sidebar?.classList.contains('is-open')) {
    setDrawerOpen(false, true)
    return
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    void openSearch()
    return
  }
  const tag = event.target instanceof HTMLElement ? event.target.tagName : ''
  const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || event.target?.isContentEditable
  if (event.key === '/' && !isTyping && !searchDialog?.open) {
    event.preventDefault()
    void openSearch()
  }
})
