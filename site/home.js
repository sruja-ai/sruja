/* The retry demonstration: Checkout always makes up to 3 attempts, and Orders makes 3 or 1 for each. */
const retry = document.getElementById('retry')
const byId = (id) => document.getElementById(id)

retry.addEventListener('click', () => {
  const on = retry.getAttribute('aria-checked') !== 'true'
  retry.setAttribute('aria-checked', String(on))
  byId('retry-state').textContent = on ? 'on' : 'off'
  byId('attempts-words').textContent = on ? 'Nine' : 'Three'
  byId('attempts-count').textContent = on ? '9' : '3'
  byId('tally').classList.toggle('tally--few', !on)
  byId('question').classList.toggle('question--settled', !on)
  byId('question-tag').textContent = on ? 'Question from Sruja' : 'Settled'
  byId('demo-result').textContent = on
    ? 'Checkout makes up to 3 attempts, and Orders makes up to 3 for each one. One click can reach Payments 9 times.'
    : 'Only Checkout retries now, so one click can reach Payments 3 times at most.'
})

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
