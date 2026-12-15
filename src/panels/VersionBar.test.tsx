import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { TeamHead, TeamVersionInfo } from '../io/share.ts'
import type { Origin } from '../state/teamLinks.ts'
import { VersionBar, VersionRows } from './VersionBar.tsx'
import { headCheckDue } from './versionCheck.ts'

/*
 * The bar over the line is drawn once, the way a server draws a page: everything it says comes through its props,
 * and the wiring of its controls is read from the source, as the other panels' is.
 */

/** What a teammate's copy stands on: the link it was opened from, and the version it holds. */
const on = (version: number): Origin => ({ share: 'abcdefghijklmnop', version })

const published = new Date(2026, 11, 14, 12).toISOString()

/** The head of the link, as the service says it: the newest version, when it went out, and what changed. */
const head = (version: number): TeamHead => ({ version, publishedAt: published, note: 'Payments now writes to the outbox' })

const TWO_VERSIONS: TeamVersionInfo[] = [
  {
    n: 3,
    publishedAt: published,
    publishedBy: 'asha@example.com',
    note: 'Payments now writes to the outbox',
    summary: '+ Outbox (queue)\n+ Payments service → Outbox (sends)',
  },
  {
    n: 2,
    publishedAt: new Date(2026, 11, 2, 12).toISOString(),
    publishedBy: 'obra@example.com',
    note: 'Replicas doubled for the sale',
    summary: 'Orders DB: 2 replicas',
  },
]

/** What the bar says, without its markup. */
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

describe('the newer-version bar', () => {
  it('says a newer version with the note', () => {
    const said = words(renderToStaticMarkup(<VersionBar head={head(9)} origin={on(7)} watching={false} versions={null} openLatest={() => {}} showHistory={() => {}} toggleWatch={() => {}} openVersion={() => {}} closeHistory={() => {}} />))

    expect(said).toContain('A newer version, 9, was published on')
    expect(said).toContain('Payments now writes to the outbox')
    expect(said).toContain('Open it beside this one')
  })

  it('is not there when the copy is the latest', () => {
    expect(renderToStaticMarkup(<VersionBar head={head(7)} origin={on(7)} watching={false} versions={null} openLatest={() => {}} showHistory={() => {}} toggleWatch={() => {}} openVersion={() => {}} closeHistory={() => {}} />)).toBe('')
  })

  it('is not there while it has not asked the link yet, or when the diagram came from no team link', () => {
    const props = { watching: false, versions: null, openLatest: () => {}, showHistory: () => {}, toggleWatch: () => {}, openVersion: () => {}, closeHistory: () => {} }
    expect(renderToStaticMarkup(<VersionBar head={null} origin={on(7)} {...props} />)).toBe('')
    expect(renderToStaticMarkup(<VersionBar head={head(9)} origin={null} {...props} />)).toBe('')
  })

  it('offers Watch, which reads Watching once pressed', () => {
    const props = { head: head(9), origin: on(7), versions: null, openLatest: () => {}, showHistory: () => {}, toggleWatch: () => {}, openVersion: () => {}, closeHistory: () => {} }

    const atRest = renderToStaticMarkup(<VersionBar watching={false} {...props} />)
    expect(atRest).toContain('>Watch</button>')
    expect(atRest).not.toContain('Watching')
    expect(atRest).toContain('aria-pressed="false"')

    const pressed = renderToStaticMarkup(<VersionBar watching {...props} />)
    expect(pressed).toContain('>Watching</button>')
    expect(pressed).toContain('aria-pressed="true"')
  })

  // The presses themselves are done in a page, which a server that draws a page once has none of. So the wiring is
  // read from the source, as the review's cards and My links' are.
  it('the bar opens the version history', () => {
    const [bar] = Object.values(import.meta.glob<string>('./VersionBar.tsx', { eager: true, query: '?raw', import: 'default' }))

    expect(bar).toMatch(/onClick=\{showHistory\}/)
    // The latest opens beside this one, and Watch follows the person.
    expect(bar).toMatch(/onClick=\{openLatest\}/)
    expect(bar).toMatch(/onClick=\{toggleWatch\}/)
  })
})

// The ask behind the Watch is done in a page, which a server that draws one once has none of. So the wiring
// is read from the source, as the bar's presses are.
describe('the ask behind the Watch', () => {
  const [bar] = Object.values(import.meta.glob<string>('./VersionBar.tsx', { eager: true, query: '?raw', import: 'default' }))

  it('turns the label at once, then asks the service to watch or to stop, as the person now says', () => {
    // The flip is optimistic: pressed, the label reads Watching before any ask goes out.
    expect(bar).toMatch(/const next = !watching[\s\S]*?setWatching\(next\)/)
    expect(bar).toMatch(/next \? await watchTeam\(origin\.share, token\) : await unwatchTeam\(origin\.share, token\)/)
  })

  it('turns the label back and says what went wrong where the service refuses', () => {
    expect(bar).toMatch(/if \(!back\.ok\) \{\s*setWatching\(!next\)\s*useUi\.getState\(\)\.toast\('error', whyNot\(back\.reason, 'open'\)\)/)
  })

  it('learns once whether this person watches the link, so the button starts where they left it', () => {
    expect(bar).toMatch(/const heard = await listWatching\(token\)/)
    expect(bar).toMatch(/\.some\(\(one\) => one\.id === share\)/)
  })
})

describe('the version history', () => {
  it('lists each version with its number, date, who, note and every line of the summary', () => {
    const said = words(renderToStaticMarkup(<VersionRows versions={TWO_VERSIONS} onOpen={() => {}} />))

    expect(said).toContain('Version 3')
    expect(said).toContain('Version 2')
    expect(said).toContain('asha@example.com')
    expect(said).toContain('obra@example.com')
    expect(said).toContain('Payments now writes to the outbox')
    expect(said).toContain('Replicas doubled for the sale')
    expect(said).toContain('+ Outbox (queue)')
    expect(said).toContain('+ Payments service → Outbox (sends)')
    expect(said).toContain('Orders DB: 2 replicas')
  })

  it('opens the version a row names when the row is pressed', () => {
    const [bar] = Object.values(import.meta.glob<string>('./VersionBar.tsx', { eager: true, query: '?raw', import: 'default' }))

    expect(bar).toMatch(/onClick=\{\(\) => onOpen\(version\.n\)\}/)
  })

  it('says nothing where there are no versions to list', () => {
    expect(renderToStaticMarkup(<VersionRows versions={[]} onOpen={() => {}} />)).toBe('')
  })
})

describe('the once-a-minute gate of the head check', () => {
  it('is due when it has never run', () => {
    expect(headCheckDue(null, 1_000)).toBe(true)
  })

  it('holds back within a minute of the last ask', () => {
    expect(headCheckDue(1_000, 60_999)).toBe(false)
    expect(headCheckDue(1_000, 2_000)).toBe(false)
  })

  it('asks again once a minute has gone by', () => {
    expect(headCheckDue(1_000, 61_000)).toBe(true)
    expect(headCheckDue(1_000, 500_000)).toBe(true)
  })
})
