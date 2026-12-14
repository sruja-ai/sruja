import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ChallengeList } from './ChallengeList.tsx'

/** What is drawn, without its markup. */
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

describe('the list of challenges', () => {
  it('marks a cleared one with words of its own beside its name, and the rest without', () => {
    const html = renderToStaticMarkup(<ChallengeList cleared={['one-of-everything']} onOpen={() => undefined} />)
    const said = words(html)

    expect(said).toContain('1. One of everything Cleared')
    expect(said).toContain('2. Ten times the reads caching · expiry')
    expect(said).not.toContain('everythingCleared')
    expect(said.split('Cleared')).toHaveLength(2)
  })
})
