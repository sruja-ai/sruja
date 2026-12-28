/*
 * Progressive enhancement for the Sruja Architecture Gallery (/examples/)
 * and lesson walkthroughs (/examples/<slug>/).
 *
 * Without this script, every gallery card, step caption, concept, challenge,
 * and answer remain visible and accessible.
 */



function initGalleryFilter() {
  const bar = document.querySelector('.ex-filter-bar')
  const grid = document.getElementById('gallery-grid')
  if (!bar || !grid) return

  const buttons = Array.from(bar.querySelectorAll('.ex-filter-btn'))
  const cards = Array.from(grid.querySelectorAll('.ex-card'))
  const status = document.querySelector('.ex-filter-status')
  const empty = document.getElementById('gallery-empty')
  const validFilters = new Set(buttons.map((b) => b.dataset.filter))

  function applyFilter(filter, updateUrl) {
    const selected = validFilters.has(filter) ? filter : 'All'
    let shown = 0

    for (const card of cards) {
      const visible = selected === 'All' || card.dataset.category === selected
      card.hidden = !visible
      if (visible) shown += 1
    }

    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(button.dataset.filter === selected))
    }

    if (empty) empty.hidden = shown > 0

    if (status) {
      status.hidden = false
      if (selected === 'All') {
        status.textContent = `Showing all ${shown} ${shown === 1 ? 'example' : 'examples'}`
      } else {
        status.textContent = `Showing ${shown} ${selected} ${shown === 1 ? 'example' : 'examples'}`
      }
    }

    if (updateUrl && window.history?.replaceState) {
      const url = new URL(window.location.href)
      if (selected === 'All') url.searchParams.delete('category')
      else url.searchParams.set('category', selected)
      window.history.replaceState(null, '', url.toString())
    }
  }

  bar.hidden = false
  for (const button of buttons) {
    button.addEventListener('click', () => applyFilter(button.dataset.filter || 'All', true))
  }

  const initialCategory = new URLSearchParams(window.location.search).get('category')
  if (initialCategory && validFilters.has(initialCategory)) {
    applyFilter(initialCategory, false)
  } else {
    applyFilter('All', false)
  }
}

initGalleryFilter()
