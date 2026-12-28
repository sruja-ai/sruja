// The transcript is the source of playback order, including when a response runs backwards.
function systemMapView(map) {
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const wires = new Map([...map.querySelectorAll('[data-wire]')].map(path => [path.dataset.wire, path]))
  const blocks = new Map([...map.querySelectorAll('[data-part]')].map(button => [button.dataset.part, button]))
  const packet = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  packet.setAttribute('d', 'M-8 -7 L7 0 L-8 7 Z')
  map.querySelector('.sys-wires').append(packet)
  let frame
  function stop() { cancelAnimationFrame(frame) }

  function draw(trail, active, reverse, failed = []) {
    stop()
    for (const [id, path] of wires) {
      path.style.strokeDasharray = ''
      path.classList.toggle('traced', trail.includes(id))
      path.classList.toggle('current', id === active)
      path.classList.toggle('broken', id === active && failed.includes(path.dataset.target))
    }
    const path = wires.get(active)
    if (!path) return
    for (const [id, button] of blocks) {
      button.classList.toggle('current', [path.dataset.source, path.dataset.target].includes(id))
      button.classList.toggle('traced', trail.some(edge => {
        const wire = wires.get(edge)
        return [wire.dataset.source, wire.dataset.target].includes(id)
      }))
      button.classList.toggle('broken', failed.includes(id))
      if (!button.disabled) button.setAttribute('aria-pressed', 'false')
    }
    const length = path.getTotalLength()
    const start = performance.now()
    packet.style.fill = failed.includes(path.dataset.target) ? '#ffae82' : '#7ff2ca'
    packet.style.stroke = 'none'
    const middle = path.getPointAtLength(length / 2)
    const nearby = path.getPointAtLength(length / 2 + (reverse ? -1 : 1))
    const angle = Math.atan2(nearby.y - middle.y, nearby.x - middle.x) * 180 / Math.PI
    for (const wire of wires.values()) wire.previousElementSibling.style.visibility = wire === path ? 'hidden' : ''
    packet.setAttribute('transform', `translate(${middle.x} ${middle.y}) rotate(${angle})`)
    function paint(now) {
      const t = motion.matches ? 1 : Math.min(1, (now - start) / 1450)
      const offset = (reverse ? -1 : 1) * (1 - t) * 64
      path.style.strokeDashoffset = String(offset)
      path.style.strokeDasharray = t === 1 ? '' : '9 7'
      if (t < 1) frame = requestAnimationFrame(paint)
    }
    paint(start)
  }
  return { draw, stop, blocks }
}

function initFeature(feature) {
  const tabs = [...feature.querySelectorAll('.sys-tabs a')]
  const panels = [...feature.querySelectorAll('[data-preview]')]
  const views = panels.map(panel => systemMapView(panel.querySelector('.sys-map')))
  let sequence
  function show(index) {
    panels.forEach((panel, i) => {
      panel.hidden = i !== index
      views[i].stop()
      if (i === index) tabs[i].setAttribute('aria-current', 'true')
      else tabs[i].removeAttribute('aria-current')
    })
    const trail = panels[index].dataset.preview.split(' ').slice(0, 5)
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    clearInterval(sequence)
    let at = reduced ? trail.length - 1 : 0
    const tick = () => {
      views[index].draw(trail.slice(0, at), trail[at], false)
      if (++at === trail.length) clearInterval(sequence)
    }
    if (!reduced) sequence = setInterval(tick, 760)
    tick()
  }
  tabs.forEach((link, index) => link.addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    show(index)
  }))
  show(0)
}

function initSystem(page) {
  const player = page.querySelector('.sys-player')
  const map = systemMapView(player.querySelector('.sys-map'))
  const select = player.querySelector('select')
  const stories = [...page.querySelectorAll('[data-story]')]
  const play = player.querySelector('[data-play]')
  const stage = player.querySelector('.sys-stage')
  function frameStory() {
    const rect = stage.getBoundingClientRect()
    if (rect.height <= window.innerHeight && (rect.top < 0 || rect.bottom > window.innerHeight)) {
      stage.scrollIntoView({ behavior: 'instant', block: 'center' })
    } else if (rect.height > window.innerHeight) {
      player.querySelector('.sys-side').scrollIntoView({ behavior: 'instant', block: 'nearest' })
    }
  }
  const next = player.querySelector('[data-next]')
  const back = player.querySelector('[data-back]')
  const [route, action, caption] = player.querySelector('.sys-narration').children
  const meter = player.querySelector('.sys-meter')
  const present = player.querySelector('.sys-present')
  const hint = player.querySelector('.sys-hint')
  const buttons = [...page.querySelectorAll('.sys-switch button')]
  const effects = [...page.querySelectorAll('.sys-effect')]
  let steps
  let index = 0
  let timer
  let inspecting = false
  let changed = false
  const last = () => index === steps.length - 1

  function links() {
    const original = stories[select.selectedIndex].querySelector('a').href.split('&')[0].replace(/-changed$/, '')
    effects[0].querySelector('a').href = original
    effects[1].querySelector('a').href = original + '-changed'
    present.href = original + (changed ? '-changed' : '') + '&present=1'
  }

  function pause() {
    clearTimeout(timer)
    timer = undefined
    play.textContent = last() ? 'Replay' : 'Play'
    map.stop()
  }

  function step(at, playing = false) {
    index = Math.max(0, Math.min(at, steps.length - 1))
    pause()
    inspecting = false
    hint.textContent = 'Select a component to inspect it.'
    const item = steps[index]
    const { edge, kind, failed } = item.dataset
    route.textContent = item.querySelector('strong').textContent
    action.textContent = item.querySelector('b').textContent
    caption.textContent = item.querySelector('span').textContent
    player.querySelector('output').textContent = `${index + 1} / ${steps.length}`
    back.setAttribute('aria-disabled', String(index === 0))
    next.setAttribute('aria-disabled', String(last()))
    steps.forEach((row, i) => {
      if (i === index) row.setAttribute('aria-current', 'step')
      else row.removeAttribute('aria-current')
      meter.children[i].classList.toggle('done', i <= index)
    })
    map.draw(steps.slice(0, index).map(row => row.dataset.edge), edge, kind === 'response', failed.split(' ').filter(Boolean))
    if (playing && !last()) {
      play.textContent = 'Pause'
      timer = setTimeout(() => step(index + 1, true), Math.max(3400, caption.textContent.length * 54))
    }
  }

  function choose(which, at = 0) {
    select.selectedIndex = which
    for (const row of page.querySelectorAll('[aria-current="step"]')) row.removeAttribute('aria-current')
    steps = [...stories[which].querySelectorAll('li')]
    meter.replaceChildren(...steps.map(() => document.createElement('i')))
    links()
    step(at)
  }

  select.addEventListener('change', () => choose(select.selectedIndex))
  play.addEventListener('click', () => {
    if (timer) return pause()
    step(last() ? 0 : index, true)
    frameStory()
  })
  next.addEventListener('click', () => { if (!last()) step(index + 1) })
  back.addEventListener('click', () => { if (index) step(index - 1) })
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause() })
  for (const block of map.blocks.values()) {
    block.disabled = false
    block.addEventListener('click', () => {
      if (inspecting && block.getAttribute('aria-pressed') === 'true') return step(index)
      pause()
      inspecting = true
      for (const button of map.blocks.values()) button.setAttribute('aria-pressed', String(block === button))
      route.textContent = 'Component'
      action.textContent = block.textContent.trim()
      caption.textContent = block.dataset.note
      hint.textContent = 'Select it again to return to the scenario.'
    })
  }
  stories.forEach((story, i) => {
    story.querySelectorAll('button').forEach((button, j) => {
      button.disabled = false
      button.addEventListener('click', () => {
        choose(i, j)
        play.focus({ preventScroll: true })
        frameStory()
      })
    })
  })
  const incident = player.querySelector('.sys-incident')
  const outcome = page.querySelector('.sys-outcome')
  function playFlow(id) {
    choose(stories.findIndex(story => story.dataset.story === id))
    play.focus({ preventScroll: true })
    step(0, true)
    frameStory()
  }
  incident.addEventListener('click', () => playFlow(incident.dataset.flow))
  outcome.addEventListener('click', () => playFlow(page.querySelector('.sys-switch').dataset.flow))
  const ending = page.querySelector('[data-other]')
  const baseline = ending.textContent
  function compare(i) {
    changed = i === 1
    ending.textContent = changed ? ending.dataset.other : baseline
    if (steps[index].contains(ending)) step(index)
    buttons.forEach((button, j) => {
      button.setAttribute('aria-pressed', String(i === j))
      effects[j].hidden = i !== j
    })
    for (const story of stories) {
      const link = story.querySelector('a')
      link.href = link.href.replace(/(-changed)?&present=1$/, changed ? '-changed&present=1' : '&present=1')
    }
    links()
  }
  buttons.forEach((button, i) => button.addEventListener('click', () => compare(i)))
  for (const item of page.querySelectorAll('.sys-controls, .sys-meter, .sys-switch, .sys-picker, .sys-hint, .sys-outcome')) item.hidden = false
  choose(0)
  compare(0)
}

const feature = document.querySelector('.sys-feature')
if (feature) initFeature(feature)
const systemPage = document.querySelector('.sys-page')
if (systemPage) initSystem(systemPage)
