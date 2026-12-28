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
        bars[i * perOrder + j].animate([{ opacity: 0.15 }, { opacity: 1 }], { delay, duration: 180, fill: 'backwards' })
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

/* The share strip: each press shows one more step of the flow the diagram itself records.
   Without this script the whole story is already on the page; the control stays hidden. */
const shareFlow = document.getElementById('share-flow')
const shareReplay = document.getElementById('share-replay')
const shareKey = document.getElementById('share-key')
const shareSteps = shareFlow ? Array.from(shareFlow.querySelectorAll('#share-steps li')) : []
const shareWires = shareFlow ? Array.from(shareFlow.querySelectorAll('.share-flow__picture [data-edge]')) : []

if (shareFlow && shareReplay && shareKey && shareSteps.length === 4 && shareWires.length === 3) {
  let shown = 0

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
    shareReplay.textContent = shown === 0 ? 'Play the share flow' : shown === 4 ? 'Replay the share flow' : 'Next step'
  }

  shareFlow.classList.add('share-flow--live')
  shareReplay.removeAttribute('hidden')
  render()

  shareReplay.addEventListener('click', () => {
    shown = shown >= 4 ? 1 : shown + 1
    render()
  })
}
