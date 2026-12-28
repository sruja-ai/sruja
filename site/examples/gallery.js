/*
 * Progressive enhancement for the Sruja Architecture Gallery (/examples/)
 * and lesson walkthroughs (/examples/<slug>/).
 *
 * Without this script, every gallery card, step caption, concept, challenge,
 * and answer remain visible and accessible.
 */

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')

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

function initLessonWalkthrough() {
  const stage = document.getElementById('lesson-stage')
  if (!stage) return

  const controls = document.getElementById('lesson-controls')
  const progress = document.getElementById('lesson-progress')
  const counter = document.getElementById('step-counter')
  const spotlight = document.getElementById('step-spotlight')
  const stepsLabel = document.getElementById('steps-list-label')
  const spotlightNum = document.getElementById('spotlight-num')
  const spotlightRoute = document.getElementById('spotlight-route')
  const spotlightCaption = document.getElementById('spotlight-caption')
  const btnPlay = document.getElementById('ctrl-play')
  const btnPlayLabel = document.getElementById('ctrl-play-label')
  const iconPlay = btnPlay?.querySelector('.ex-ctrl-icon-play')
  const iconPause = btnPlay?.querySelector('.ex-ctrl-icon-pause')
  const btnPrev = document.getElementById('ctrl-prev')
  const btnNext = document.getElementById('ctrl-next')
  const btnReplay = document.getElementById('ctrl-replay')

  const stepRows = Array.from(document.querySelectorAll('[data-step-row]'))
  const total = stepRows.length
  if (total === 0) return

  const stepData = stepRows.map((row, idx) => {
    const route = row.querySelector('.ex-step__route')
    const verb = row.querySelector('.ex-step__verb')?.textContent?.trim() ?? ''
    const names = Array.from(row.querySelectorAll('.ex-step__route strong')).map((el) => el.textContent?.trim() ?? '')
    const caption = row.querySelector('.ex-step__caption')?.textContent?.trim() ?? ''
    const edgeEl = stage.querySelector(`.dg-svg--desktop [data-edge-step="${idx}"]`)
    return {
      idx,
      from: edgeEl?.getAttribute('data-from') ?? '',
      to: edgeEl?.getAttribute('data-to') ?? '',
      routeLabel: names.length >= 2 ? `${names[0]} \u2192 ${names[1]} · ${verb}` : (route?.textContent?.trim() ?? ''),
      caption,
    }
  })

  const segButtons = Array.from(stage.querySelectorAll('.ex-seg'))
  const partCards = Array.from(document.querySelectorAll('[data-part-id]'))
  const svgs = Array.from(stage.querySelectorAll('.dg-svg'))
  const rowButtons = Array.from(document.querySelectorAll('#lesson-steps [data-jump-step]'))

  let current = 0
  let playing = false
  let timer = null
  let rafId = null
  const STEP_MS = 3200
  const PACKET_MS = 1250

  function stopPacket() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId)
      rafId = null
    }
    for (const dot of stage.querySelectorAll('.dg-packet')) {
      dot.setAttribute('opacity', '0')
    }
  }

  function animatePacket(stepIdx) {
    stopPacket()
    if (reducedMotion.matches) return

    const activeSvg = svgs.find((svg) => svg.getBoundingClientRect().width > 0)
    if (!activeSvg) return
    const item = activeSvg.querySelector(`.dg-active-item[data-active-step="${stepIdx}"]`)
    const path = item?.querySelector('.dg-active-line')
    const dot = item?.querySelector('.dg-packet')
    if (!path || !dot || typeof path.getTotalLength !== 'function') return

    const totalLen = path.getTotalLength()
    if (!Number.isFinite(totalLen) || totalLen <= 0) return

    let startTs = null
    dot.setAttribute('opacity', '1')

    function frame(ts) {
      if (current !== stepIdx || reducedMotion.matches) {
        dot.setAttribute('opacity', '0')
        rafId = null
        return
      }
      if (startTs === null) startTs = ts
      const elapsed = ts - startTs
      const rawT = (elapsed % PACKET_MS) / PACKET_MS
      // Smooth ease-in-out curve along the arrow path.
      const eased = rawT < 0.5 ? 2 * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 2) / 2
      const pt = path.getPointAtLength(eased * totalLen)
      dot.setAttribute('cx', pt.x.toFixed(1))
      dot.setAttribute('cy', pt.y.toFixed(1))

      // Loop packet continuously while playing, run twice cleanly when stepping manually.
      if (playing || elapsed < PACKET_MS * 2) {
        rafId = requestAnimationFrame(frame)
      } else {
        dot.setAttribute('opacity', '0')
        rafId = null
      }
    }

    rafId = requestAnimationFrame(frame)
  }

  function syncPlayButton() {
    if (!btnPlay) return
    btnPlay.dataset.playing = String(playing)
    btnPlay.setAttribute('aria-pressed', String(playing))
    if (btnPlayLabel) btnPlayLabel.textContent = playing ? 'Pause' : 'Play'
    if (iconPlay) iconPlay.hidden = playing
    if (iconPause) iconPause.hidden = !playing
    stage.classList.toggle('ex-stage--paused', !playing && !reducedMotion.matches)
  }

  function stopAutoplay() {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
    playing = false
    syncPlayButton()
  }

  function scheduleNext() {
    if (timer !== null) clearTimeout(timer)
    if (!playing || document.hidden) return
    timer = setTimeout(() => {
      if (!playing) return
      if (current < total - 1) {
        goTo(current + 1, { keepPlaying: true })
      } else {
        stopAutoplay()
        stopPacket()
      }
    }, STEP_MS)
  }

  function render() {
    const info = stepData[current]
    stage.dataset.activeStep = String(current)

    if (counter) counter.textContent = `Step ${current + 1} of ${total}`
    if (spotlightNum) spotlightNum.textContent = String(current + 1)
    if (spotlightRoute) spotlightRoute.textContent = info.routeLabel
    if (spotlightCaption) spotlightCaption.textContent = info.caption

    if (btnPrev) btnPrev.setAttribute('aria-disabled', String(current <= 0))
    if (btnNext) btnNext.setAttribute('aria-disabled', String(current >= total - 1))

    for (let i = 0; i < total; i += 1) {
      const row = stepRows[i]
      if (i === current) row.setAttribute('aria-current', 'step')
      else row.removeAttribute('aria-current')

      const seg = segButtons[i]
      if (seg) {
        seg.setAttribute('aria-pressed', String(i === current))
        seg.dataset.visited = String(i < current)
      }
    }

    for (const card of partCards) {
      const id = card.dataset.partId
      if (id === info.from) card.dataset.role = 'from'
      else if (id === info.to) card.dataset.role = 'to'
      else delete card.dataset.role
    }

    for (const svg of svgs) {
      const idleMarker = svg.dataset.markerIdle ?? ''
      const visitedMarker = svg.dataset.markerVisited ?? idleMarker

      for (const edge of svg.querySelectorAll('[data-edge-step]')) {
        const idx = Number(edge.getAttribute('data-edge-step'))
        edge.dataset.visited = String(idx < current)
        edge.dataset.active = String(idx === current)
        const line = edge.querySelector('.dg-edge-line')
        if (line && idleMarker) {
          line.setAttribute('marker-end', idx < current ? visitedMarker : idleMarker)
        }
      }

      for (const pill of svg.querySelectorAll('.dg-pill[data-pill-step]:not(.dg-pill--active)')) {
        const idx = Number(pill.getAttribute('data-pill-step'))
        pill.dataset.visited = String(idx < current)
        pill.style.visibility = idx === current ? 'hidden' : 'visible'
      }

      for (const badge of svg.querySelectorAll('.dg-layer-labels .dg-badge[data-badge-step]')) {
        const idx = Number(badge.getAttribute('data-badge-step'))
        badge.dataset.visited = String(idx < current)
        badge.style.visibility = idx === current ? 'hidden' : 'visible'
      }

      for (const activeItem of svg.querySelectorAll('.dg-active-item')) {
        const idx = Number(activeItem.getAttribute('data-active-step'))
        activeItem.toggleAttribute('hidden', idx !== current)
      }

      for (const node of svg.querySelectorAll('.dg-node')) {
        const id = node.getAttribute('data-node-id')
        if (id === info.from) node.dataset.role = 'from'
        else if (id === info.to) node.dataset.role = 'to'
        else delete node.dataset.role
      }
    }

    animatePacket(current)
  }

  function goTo(idx, { keepPlaying = false } = {}) {
    const nextIdx = Math.max(0, Math.min(total - 1, idx))
    if (!keepPlaying) stopAutoplay()
    current = nextIdx
    render()
    if (playing) scheduleNext()
  }

  function startPlayback() {
    if (current >= total - 1) current = 0
    playing = true
    syncPlayButton()
    render()
    scheduleNext()
  }

  // Reveal progressive controls cleanly.
  stage.classList.add('ex-stage--live')
  if (controls) controls.hidden = false
  if (progress) progress.hidden = false
  if (counter) counter.hidden = false
  if (spotlight) spotlight.hidden = false
  if (stepsLabel) stepsLabel.hidden = false
  for (const btn of rowButtons) btn.disabled = false

  if (btnPlay) {
    btnPlay.addEventListener('click', () => {
      if (playing) {
        stopAutoplay()
        stopPacket()
      } else {
        startPlayback()
      }
    })
  }

  if (btnPrev) btnPrev.addEventListener('click', () => current > 0 && goTo(current - 1))
  if (btnNext) btnNext.addEventListener('click', () => current < total - 1 && goTo(current + 1))

  if (btnReplay) {
    btnReplay.addEventListener('click', () => {
      current = 0
      if (reducedMotion.matches) {
        stopAutoplay()
        render()
      } else {
        startPlayback()
      }
    })
  }

  for (const button of [...segButtons, ...rowButtons]) {
    button.addEventListener('click', () => {
      const idx = Number(button.dataset.jumpStep)
      if (Number.isInteger(idx)) goTo(idx)
    })
  }

  // Allow direct clicks on diagram arrows, labels, and step badges.
  stage.addEventListener('click', (event) => {
    const target = event.target.closest('[data-edge-step], [data-pill-step], [data-badge-step]')
    if (!target) return
    const raw = target.getAttribute('data-edge-step')
      ?? target.getAttribute('data-pill-step')
      ?? target.getAttribute('data-badge-step')
    const idx = Number(raw)
    if (Number.isInteger(idx)) goTo(idx)
  })

  stage.addEventListener('keydown', (event) => {
    if (event.target.closest('a, summary, input, textarea, select')) return
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      goTo(current - 1)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      goTo(current + 1)
    }
  })

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && timer !== null) {
      clearTimeout(timer)
      timer = null
    } else if (!document.hidden && playing) {
      scheduleNext()
    }
  })

  reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches) stopPacket()
    syncPlayButton()
  })

  window.addEventListener('resize', () => {
    if (playing) animatePacket(current)
  }, { passive: true })

  syncPlayButton()
  render()
}

initGalleryFilter()
initLessonWalkthrough()
