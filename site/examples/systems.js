// The frame owns playback. The page only chooses which drawing to open.
const frame = document.querySelector('.sys-frame')
function showExample(id, title) {
  const url = new URL(frame.src)
  url.searchParams.set('example', id)
  frame.title = title + ' in Sruja'
  frame.src = url.href
}

const tabs = [...document.querySelectorAll('.sys-tabs a')]
const articles = document.querySelectorAll('.sys-copy')
tabs.forEach((tab, index) => {
  if (!index) tab.setAttribute('aria-current', 'true')
  tab.addEventListener('click', event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    for (const item of tabs) item.removeAttribute('aria-current')
    tab.setAttribute('aria-current', 'true')
    articles.forEach((article, i) => { article.hidden = index !== i })
    showExample(tab.dataset.example, tab.textContent)
  })
})

const settings = document.querySelector('.sys-switch')
if (settings) {
  const buttons = settings.querySelectorAll('button')
  const effects = document.querySelectorAll('.sys-effect')
  const outcome = document.querySelector('.sys-outcome')
  const ending = document.querySelector('[data-other]')
  const original = ending.textContent
  const links = [...document.querySelectorAll('[data-present]')].map(link => ({ link, original: link.href }))
  let changed = false
  function choose(index) {
    changed = index === 1
    buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(index === i)))
    effects.forEach((effect, i) => { effect.hidden = index !== i })
    for (const { link, original } of links) {
      const url = new URL(original)
      if (changed) url.searchParams.set('example', url.searchParams.get('example') + '-changed')
      link.href = url.href
    }
    ending.textContent = changed ? ending.dataset.other : original
  }
  buttons.forEach((button, i) => button.addEventListener('click', () => choose(i)))
  outcome.addEventListener('click', () => {
    showExample(settings.dataset.example + (changed ? '-changed' : ''), document.querySelector('h1').textContent)
    frame.scrollIntoView({ block: 'center' })
    frame.focus({ preventScroll: true })
  })
  settings.hidden = outcome.hidden = false
  choose(0)
}
