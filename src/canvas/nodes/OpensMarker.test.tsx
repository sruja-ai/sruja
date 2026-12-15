import { describe, expect, it } from 'vitest'

/*
 * The card on a marker comes three ways — a rest of the pointer, the Space key and a long press on a touch — and none
 * of them can be pressed in a page that is drawn once. So the wiring is read from the source, as the canvas's other
 * chrome is: the three ways must reach the same show, a long press must never open the diagram a tap would, and the
 * two timers must keep to the pointers they belong to.
 */

// Read at build time, so this test needs nothing from the file system.
const [marker] = Object.values(import.meta.glob<string>('./OpensMarker.tsx', { eager: true, query: '?raw', import: 'default' }))

describe('the card on a marker', () => {
  it('shows through one door, whatever way asked for it: a rest of the pointer and the Space key', () => {
    // The single show, held by the store, so one card at a time is the store's own keeping.
    expect(marker).toMatch(/const showPeek = useCallback\(\(\) => useUi\.getState\(\)\.restOnMarker\(id\), \[id\]\)/)
    expect(marker).toMatch(/useUi\(\(state\) => state\.peekBlock === id\)/)
    // A rest of the pointer, after the 400 ms.
    expect(marker).toMatch(/setTimeout\(showPeek, PEEK_DELAY\)/)
    // The Space key on the marker the keys reached, kept from acting as the button it is. This pins
    // the call to preventDefault in the source and nothing beyond it: whether a prevented keydown
    // also holds a Firefox button's keyup activation back is the browser's own doing, and that
    // proof belongs to a Firefox run, not to a reading of the file.
    expect(marker).toMatch(/if \(event\.key === ' '\) \{\s*event\.preventDefault\(\)\s*event\.stopPropagation\(\)\s*showPeek\(\)/)
    expect(marker).toMatch(/onKeyUp=\{\(event\) => \{\s*\/\/ The rise of the key[\s\S]*?if \(event\.key === ' '\) event\.preventDefault\(\)/)
  })

  it('the timers keep to their pointers: a touch never rests, and a mouse is never armed to hold', () => {
    // The rest arms for a mouse or a pen — never for a touch. A touch that stayed still would have
    // its card race the hold it is meant to wait for: the card at 400 ms, a jitter calling the hold
    // off, and the lift then closing the card and opening the diagram in one.
    expect(marker).toMatch(
      /onPointerEnter=\{\(event\) => \{\s*if \(event\.pointerType === 'touch'\) return\s*if \(rest\.current\) clearTimeout\(rest\.current\)\s*rest\.current = setTimeout\(showPeek, PEEK_DELAY\)/,
    )
    // The hold arms for a touch or a pen — never for a mouse. A mouse held half a second is only a
    // slow click: nothing is armed, so its lift opens the diagram instead of being swallowed, and
    // the flag is cleared however the pointer came, so no hold left over can eat the next click.
    expect(marker).toMatch(
      /onPointerDown=\{\(event\) => \{\s*longPressed\.current = false\s*if \(event\.pointerType === 'mouse'\) return\s*if \(press\.current\) clearTimeout\(press\.current\)/,
    )
  })

  it('a touch that holds the marker for a moment shows the card, and a move or a lift before it cancels', () => {
    expect(marker).toMatch(/press\.current = setTimeout\(\(\) => \{\s*longPressed\.current = true\s*showPeek\(\)\s*\}, LONG_PRESS\)/)
    expect(marker).toMatch(/onPointerMove=\{\(\) => \{\s*if \(press\.current\) clearTimeout\(press\.current\)\s*\}\}/)
    expect(marker).toMatch(/onPointerUp=\{\(\) => \{\s*if \(press\.current\) clearTimeout\(press\.current\)\s*\}\}/)
    expect(marker).toMatch(/onPointerCancel=\{\(\) => \{\s*if \(press\.current\) clearTimeout\(press\.current\)\s*\}\}/)
  })

  it('what leaves the marker closes the card, unless what leaves is a touch', () => {
    // A touch's leave is its lift, and must not take the hold's card away. A mouse's or a pen's
    // leave is a real going away, and closes — a pen is a mouse in this, as in the rest.
    expect(marker).toMatch(/onPointerLeave=\{\(event\) => \{\s*if \(event\.pointerType !== 'touch'\) closePeek\(\)\s*\}\}/)
  })

  it('the long press does not open the diagram, and the lift that follows does not close the card it opened', () => {
    // The swallow is the first thing the click meets, ahead of the close and the open: the card the
    // press raised stays standing under the finger, and the diagram does not open in its place.
    expect(marker).toMatch(/onClick=\{\(event\) => \{[\s\S]*?if \(longPressed\.current\) \{\s*longPressed\.current = false\s*return\s*\}\s*closePeek\(\)\s*openFromMarker\(id\)/)
  })

  it('a press away from the marker closes the card, as moving away does for the pointer', () => {
    expect(marker).toMatch(/document\.addEventListener\('pointerdown', onAway, true\)/)
    expect(marker).toMatch(/!wrap\.current\.contains\(event\.target\)\) closePeek\(\)/)
  })

  it('the marker is reached by the keys: in the tab order, named for its block and the diagram it opens', () => {
    expect(marker).toMatch(/tabIndex=\{0\}/)
    expect(marker).toMatch(/node\?\.name \?\? id\}" opens the diagram "\$\{target\.name\}"/)
  })
})
