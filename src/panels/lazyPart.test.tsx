import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { LazyPartBoundary, PART_UNAVAILABLE_MSG } from './lazyPart.ts'

// Every source file in the app, as text. Read at build time, so this test needs nothing from the file system.
const sources = import.meta.glob<string>(['../**/*.ts', '../**/*.tsx'], { eager: true, query: '?raw', import: 'default' })

describe('a part of the app that is loaded on first use', () => {
  it('goes through the helper, so a file that cannot be fetched does not take the page down', () => {
    const direct = Object.entries(sources)
      .filter(([path]) => !/\.test\.tsx?$/.test(path) && !path.endsWith('/lazyPart.ts'))
      .flatMap(([path, text]) =>
        [...text.matchAll(/\blazy\s*\(/g)].map((match) => `${path}:${text.slice(0, match.index).split('\n').length}`))

    expect(direct).toEqual([])
  })

  it('draws the part while it is available', () => {
    const html = renderToStaticMarkup(<LazyPartBoundary><p>The part</p></LazyPartBoundary>)

    expect(html).toBe('<p>The part</p>')
  })

  it('says in its own place that it could not be loaded and to reload the page', () => {
    const boundary = new LazyPartBoundary({ children: <p>The part</p> })
    boundary.state = LazyPartBoundary.getDerivedStateFromError()
    const html = renderToStaticMarkup(boundary.render())

    expect(html).toContain('role="alert"')
    expect(html).toContain(PART_UNAVAILABLE_MSG)
    expect(PART_UNAVAILABLE_MSG).toContain('could not be loaded')
    expect(PART_UNAVAILABLE_MSG).toContain('Save or download any unsaved work before you reload the page')
  })

  it('lets a caller show the notice within its own shell', () => {
    const boundary = new LazyPartBoundary({
      children: null,
      fallback: (notice) => <div role="dialog">{notice}<button type="button">Close</button></div>,
    })
    boundary.state = LazyPartBoundary.getDerivedStateFromError()

    expect(renderToStaticMarkup(boundary.render())).toBe(
      `<div role="dialog"><p class="form__notice is-warning" role="alert">${PART_UNAVAILABLE_MSG}</p><button type="button">Close</button></div>`,
    )
  })
})
