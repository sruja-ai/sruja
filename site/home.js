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
