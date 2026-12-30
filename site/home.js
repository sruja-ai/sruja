const byId = (id) => document.getElementById(id)
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')

function setupCheckout(demo) {
  const retry = byId('retry')
  const replay = byId('replay')
  const incident = byId('incident')
  const fixed = byId('fixed')
  const [checkout, orders] = demo.querySelectorAll('.wire')
  const bars = demo.querySelectorAll('.tally i')

  function stop() {
    demo.querySelectorAll('.packet').forEach(packet => packet.remove())
    bars.forEach(bar => bar.getAnimations().forEach(animation => animation.cancel()))
  }

  function send(wire, delay) {
    const packet = document.createElement('i')
    packet.className = 'packet'
    wire.append(packet)
    const trip = packet.animate([{ left: '0%', opacity: 1 }, { left: '100%', opacity: 1 }], { delay, duration: 400 })
    trip.onfinish = () => packet.remove()
    return delay + 400
  }

  // The result is always available. Motion only illustrates the three groups of calls.
  function play() {
    stop()
    if (reduced.matches || !demo.animate) return
    const perOrder = 1 + Number((incident.hidden ? fixed : incident).dataset.orders)
    for (let i = 0; i <= Number(demo.dataset.checkout); i++) {
      const arrival = send(checkout, i * 1300)
      for (let j = 0; j < perOrder; j++) {
        const delay = send(orders, arrival + j * 220)
        bars[i * 3 + j].animate([{ opacity: 0.15 }, { opacity: 1 }], { delay, duration: 180, fill: 'backwards' })
      }
    }
  }

  retry.hidden = false
  retry.onclick = () => {
    incident.hidden = !incident.hidden
    fixed.hidden = !incident.hidden
    byId('retry-label').textContent = incident.hidden ? '0 retries' : '2 retries'
    retry.textContent = incident.hidden ? 'Restore retries on Orders' : 'Turn off retries on Orders'
    play()
  }
  replay.onclick = play
  const syncMotion = () => {
    stop()
    replay.hidden = reduced.matches || !demo.animate
  }
  reduced.addEventListener('change', syncMotion)
  syncMotion()
  play()
}

const demo = document.querySelector('.demo')
if (demo) setupCheckout(demo)

/* Play the share flow once in view. Reduced motion keeps the manual stepper.
   Without this script the whole story is already on the page; the control stays hidden. */
const shareFlow = document.getElementById('share-flow')
const shareReplay = document.getElementById('share-replay')
const shareKey = document.getElementById('share-key')
const shareSteps = shareFlow ? Array.from(shareFlow.querySelectorAll('#share-steps li')) : []
const shareWires = shareFlow ? Array.from(shareFlow.querySelectorAll('.share-flow__picture [data-edge]')) : []

if (shareFlow && shareReplay && shareKey && shareSteps.length === 4 && shareWires.length === 3) {
  const picture = shareFlow.querySelector('.share-flow__picture')
  const canObserve = 'IntersectionObserver' in window
  let inView = !canObserve
  let playing = canObserve && !reduced.matches
  let manual = false
  let shown = 0
  let timer

  const render = () => {
    shareSteps.forEach((step, index) => {
      step.classList.toggle('share-step--now', index < shown)
      if (index === shown - 1) step.setAttribute('aria-current', 'step')
      else step.removeAttribute('aria-current')
    })
    shareWires.forEach((wire, index) => {
      wire.classList.toggle('share-wire--now', index < shown)
      wire.classList.toggle('share-wire--fresh', index === shown - 1)
    })
    shareKey.classList.toggle('share-key--here', shown === 4)
    shareReplay.textContent = label()
  }

  function label() {
    if (shown === shareSteps.length) return 'Replay the share flow'
    if (shown === 0) return 'Play the share flow'
    if (reduced.matches) return 'Next step'
    return playing ? 'Pause the share flow' : 'Resume the share flow'
  }

  function syncPlayback() {
    clearTimeout(timer)
    const running = playing && (inView || manual) && !document.hidden
    shareFlow.classList.toggle('share-flow--paused', !running)
    if (running) {
      if (shown === 0) shown = 1
      timer = setTimeout(() => {
        shown++
        if (shown === shareSteps.length) playing = false
        syncPlayback()
      }, 2400)
    }
    render()
  }

  shareFlow.classList.add('share-flow--live')
  shareReplay.hidden = false
  shareReplay.addEventListener('click', () => {
    if (shown === shareSteps.length) shown = 0
    if (reduced.matches) shown++
    else {
      playing = shown === 0 || !playing
      manual = playing
      if (playing && !inView) picture.scrollIntoView({ block: 'center', behavior: 'instant' })
    }
    syncPlayback()
  })

  reduced.addEventListener('change', () => {
    if (reduced.matches) playing = false
    syncPlayback()
  })
  document.addEventListener('visibilitychange', syncPlayback)
  if (canObserve) {
    // Observe the picture itself, since the captions can extend past a phone screen.
    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.intersectionRatio >= 0.55
      // Once visible, manual playback follows the same scroll-away rule as autoplay.
      if (inView) manual = false
      syncPlayback()
    }, { threshold: 0.55 })
    observer.observe(picture)
  }
  syncPlayback()
}

const views = document.querySelector('.views')
if (views) {
  // Enlarge the same responsive screenshot the visitor is looking at.
  for (const image of document.querySelectorAll('.screens img')) {
    const link = image.closest('a')
    const syncLink = () => { link.href = image.currentSrc || image.src }
    image.addEventListener('load', syncLink)
    if (image.complete) syncLink()
  }
  const buttons = views.querySelectorAll('button')
  views.hidden = false
  for (const button of buttons) {
    button.onclick = () => {
      for (const option of buttons) {
        option.setAttribute('aria-pressed', String(option === button))
        byId(option.getAttribute('aria-controls')).hidden = option !== button
      }
    }
  }
}

/* A local example only. Keep the decision buttons in place so focus stays on the choice. */
const choices = byId('choices')
if (choices) {
  const sample = choices.closest('.change')
  const decision = byId('decision')
  const initial = decision.textContent
  const edge = byId('draft-edge')
  const original = edge.textContent
  const riskNote = byId('risk-note')
  const originalRisk = riskNote ? riskNote.textContent : ''
  const restart = byId('restart')
  const buttons = [byId('accept'), byId('discard')]
  choices.hidden = false

  for (const button of buttons) {
    button.onclick = () => {
      if (sample.dataset.choice) return
      sample.dataset.choice = button.id
      if (button.id === 'accept') {
        edge.textContent = 'Draft · 2 retries'
        if (riskNote) riskNote.textContent = 'Retries multiply again, and nobody has confirmed the agent’s retry setting.'
      }
      decision.textContent = button.id === 'accept'
        ? 'Accepted. The example draft now allows up to 9 calls.'
        : 'Discarded. The example draft stays at up to 3 calls.'
      for (const option of buttons) option.setAttribute('aria-disabled', 'true')
      restart.hidden = false
    }
  }
  restart.onclick = () => {
    delete sample.dataset.choice
    edge.textContent = original
    if (riskNote) riskNote.textContent = originalRisk
    decision.textContent = initial
    for (const option of buttons) option.removeAttribute('aria-disabled')
    buttons[0].focus()
    restart.hidden = true
  }
}

for (const wrap of document.querySelectorAll('.terminal-wrap')) {
  const code = wrap.querySelector('code')
  if (!code || !navigator.clipboard) continue
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = 'copy-btn'
  btn.textContent = 'Copy'
  btn.setAttribute('aria-label', 'Copy command')
  const status = document.createElement('span')
  status.className = 'sr-only'
  status.setAttribute('role', 'status')
  status.setAttribute('aria-live', 'polite')
  let resetTimer
  const announce = (label, message) => {
    btn.textContent = label
    btn.setAttribute('aria-label', message)
    status.textContent = ''
    requestAnimationFrame(() => { status.textContent = message })
    clearTimeout(resetTimer)
    resetTimer = setTimeout(() => {
      btn.textContent = 'Copy'
      btn.setAttribute('aria-label', 'Copy command')
      status.textContent = ''
    }, 1800)
  }
  btn.onclick = () => {
    navigator.clipboard.writeText(code.textContent.trim()).then(
      () => announce('Copied', 'Command copied'),
      () => announce('Failed', 'Could not copy command'),
    )
  }
  wrap.append(btn, status)
}

const preview = document.querySelector('.preview')
if (preview) {
  const controls = preview.querySelector('[role="group"]')
  const buttons = controls.querySelectorAll('button')
  const selectStep = selected => {
    preview.dataset.step = selected.getAttribute('aria-controls')
    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(button === selected))
      byId(button.getAttribute('aria-controls')).hidden = button !== selected
    }
  }
  for (const button of buttons) button.onclick = () => selectStep(button)
  selectStep(buttons[0])
  controls.hidden = false
}

/* The GitHub star count, asked at most once a day, and at most once an hour when the ask
   fails, with either fact kept on this device. Without an answer the link simply says Star. */
const stars = document.getElementById('github-stars')
if (stars && window.fetch) {
  let cached = null
  try {
    cached = JSON.parse(localStorage.getItem('sruja-stars') || 'null')
  } catch {
    cached = null
  }
  const dayOld = cached && Date.now() - cached.when < 86400000
  const hourOld = cached && Date.now() - cached.when < 3600000
  if (cached && typeof cached.count === 'number' && dayOld) {
    stars.textContent = cached.count.toLocaleString('en-US')
  } else if (!(cached && hourOld)) {
    fetch('https://api.github.com/repos/sruja-ai/sruja', { headers: { Accept: 'application/vnd.github+json' } })
      .then(response => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then(repo => {
        if (typeof repo.stargazers_count !== 'number') throw new Error('no count')
        stars.textContent = repo.stargazers_count.toLocaleString('en-US')
        try { localStorage.setItem('sruja-stars', JSON.stringify({ count: repo.stargazers_count, when: Date.now() })) } catch {}
      })
      .catch(() => { try { localStorage.setItem('sruja-stars', JSON.stringify({ when: Date.now() })) } catch {} })
  }
}
