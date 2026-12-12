import { describe, expect, it } from 'vitest'
import { pasted } from './clipboard.ts'
import { canJoin, blocksInside, isGroup, joinsLikeBlock, kindOf } from './groups.ts'
import { legendOf } from './legend.ts'
import { bandsOf } from './layers.ts'
import { NOTE_SIZE, counted, isNote, noteHeight, noteLines } from './notes.ts'
import { addBlock, addConnection, updateEdge } from './ops.ts'
import { clearAt, overlapsOf } from './overlaps.ts'
import { appliesToBlock, suggestionsFor } from '../packs/resolve.ts'
import { core } from '../packs/core/manifest.ts'
import { coreFindings, edge, model, node } from '../testing/fixtures.ts'

/*
 * A note is words beside the diagram. These hold it to that: it keeps its words whole, nothing
 * joins to it, the rules and the layers and the counts of blocks leave it out, and it is copied
 * as it is.
 */

const packs = [core]
const note = (id: string, name: string) => ({ ...node(id, 'note'), name })

describe('the kinds of thing on the canvas', () => {
  it('are a block, a group and a note, told apart in one place', () => {
    expect(kindOf(node('a', 'service'))).toBe('block')
    expect(kindOf(node('g', 'group'))).toBe('group')
    expect(kindOf(note('n', 'Who owns this?'))).toBe('note')
    expect([isGroup(note('n', '')), isNote(note('n', '')), isNote(node('a', 'service'))]).toEqual([false, true, false])
  })

  it('count a group as a block and a note apart', () => {
    expect(counted([node('a', 'service'), node('g', 'group'), note('n', ''), note('m', '')])).toEqual({ blocks: 2, notes: 2 })
    expect(counted([])).toEqual({ blocks: 0, notes: 0 })
  })
})

describe('the words of a note', () => {
  it('wrap where they have to at the width of the note, and are never cut short', () => {
    const long = 'A decision to take before the review: who owns the replays when a stream stops.'
    const lines = noteLines(long, NOTE_SIZE.w)

    expect(lines.length).toBeGreaterThan(1)
    expect(lines.join(' ')).toBe(long)
    expect(lines.every((line) => line !== '' && !line.endsWith('…'))).toBe(true)
    // A note with room for it all on one line takes one line.
    expect(noteLines('Who owns this?', 400)).toEqual(['Who owns this?'])
  })

  it('keep the line breaks written in it, and a blank line as a line of its own', () => {
    expect(noteLines('Who owns this?\n\nAsk on Tuesday.', 400)).toEqual(['Who owns this?', '', 'Ask on Tuesday.'])
    // The line the cursor is on after Enter counts, so that it is never written below the note.
    expect(noteLines('Who owns this?\n', 400)).toEqual(['Who owns this?', ''])
  })

  it('break a word too long for a line, rather than run past the edge', () => {
    const lines = noteLines('x'.repeat(80), NOTE_SIZE.w)

    expect(lines.length).toBeGreaterThan(1)
    expect(lines.join('')).toBe('x'.repeat(80))
  })

  it('make the note as tall as they need, and never shorter than a new note', () => {
    expect(noteHeight([''])).toBe(NOTE_SIZE.h)
    expect(noteHeight(new Array(10).fill('line'))).toBeGreaterThan(NOTE_SIZE.h)
  })
})

describe('a note is never joined', () => {
  const drawn = model([note('n', 'Who owns this?'), node('svc', 'service'), node('db', 'database'), node('grp', 'group')])

  it('has nothing that a connection can be drawn to or from', () => {
    expect(joinsLikeBlock(note('n', ''))).toBe(false)
    expect(canJoin(drawn, 'svc', 'db')).toBe(true)
    expect(canJoin(drawn, 'n', 'svc')).toBe(false)
    expect(canJoin(drawn, 'svc', 'n')).toBe(false)
    expect(canJoin(drawn, 'n', 'n')).toBe(false)
  })

  it('is left out by the one guard every way of joining asks, so nothing is added', () => {
    // From a note, to a note, and from a block that does not exist.
    expect(addConnection(drawn, 'n', 'svc', packs)).toBe(drawn)
    expect(addConnection(drawn, 'svc', 'n', packs)).toBe(drawn)
    expect(addConnection(drawn, 'svc', 'db', packs).edges).toHaveLength(1)
  })

  it('does not take an end of a connection moved on to it', () => {
    const joined = addConnection(drawn, 'svc', 'db', packs)

    expect(updateEdge(joined, 'svc->db', { to: 'n' })).toBe(joined)
    expect(updateEdge(joined, 'svc->db', { from: 'n' })).toBe(joined)
  })

  it('added from the dot of a block lands unjoined, where the other block would have been joined to it', () => {
    const added = addBlock(drawn, 'note', { x: 600, y: 0 }, packs)

    expect(added.nodes.at(-1)).toMatchObject({ type: 'note', name: '' })
    expect(added.edges).toHaveLength(0)
    expect(addBlock(addBlock(drawn, 'note', { x: 600, y: 0 }, packs), 'note', { x: 600, y: 400 }, packs).nodes.map((thing) => thing.id)).toContain('note2')
  })
})

describe('a note beside the rest of the diagram', () => {
  it('is pasted with its words as they are, so that two alike stay alike', () => {
    const copy = { nodes: [note('n', 'Who owns this?')], edges: [], layout: { n: { x: 0, y: 0, w: 200, h: 64 } } }
    const twice = pasted(copy, model([note('n', 'Who owns this?')]), packs)

    expect(twice.model.nodes.map((thing) => [thing.id, thing.name])).toEqual([
      ['n', 'Who owns this?'],
      ['note1', 'Who owns this?'],
    ])
  })

  it('is not one of the blocks inside a group', () => {
    const inside = model([{ ...note('n', 'About these'), parent: 'grp' }, { ...node('svc', 'service'), parent: 'grp' }, node('grp', 'group')], [])

    expect(blocksInside(inside, 'grp')).toBe(1)
  })

  it('suggests nothing as the next block to add, since nothing comes after words', () => {
    expect(suggestionsFor(packs, 'note')).toEqual([])
  })

  it('is in no legend, since it stands for nothing but its words', () => {
    expect(legendOf(model([note('n', 'Who owns this?'), node('svc', 'service')], []), packs).blocks.map((block) => block.type)).toEqual(['service'])
  })

  it('laid over a block is not an overlap to warn about, but is still in the way of a new block', () => {
    const callout = model([node('svc', 'service'), note('n', 'About this one')], [])
    // The note lies over the block, as a note about it.
    callout.layout['n'] = { x: 0, y: 0, w: 200, h: 64 }

    expect(overlapsOf(callout)).toEqual([])
    // The note sits where the second block does. A third block added at the same place is moved clear of it.
    expect(clearAt(callout, { x: 0, y: 0 }, NOTE_SIZE).y).toBeGreaterThan(64)
  })

  it('is in no layer, and stretches no band to reach it', () => {
    const layers = [{ id: 'ingest', name: 'Ingest', order: 0, orientation: 'column' as const }]
    const wide = model([{ ...node('svc', 'service'), layer: 'ingest' }, note('n', 'Far away, at the foot of the canvas')], [])
    wide.layout['n'] = { x: 0, y: 2000, w: 200, h: 64 }

    expect(bandsOf({ ...wide, layers })[0]?.h).toBe(bandsOf({ ...model([{ ...node('svc', 'service'), layer: 'ingest' }], []), layers })[0]?.h)
  })
})

describe('the rules and a note', () => {
  it('ask nothing about a note, whichever way a rule names what it asks about', () => {
    expect(appliesToBlock(packs, ['node'], note('n', 'Who owns this?'))).toBe(false)
    expect(appliesToBlock(packs, ['node', 'service'], note('n', ''))).toBe(false)
    expect(appliesToBlock(packs, ['node'], node('a', 'service'))).toBe(true)
    expect(coreFindings(model([note('n', 'A database with one replica')], []))).toEqual([])
  })

  it('read neither a note nor a connection drawn to one in a file', () => {
    // A connection made outside the app, with no timeout chosen, would otherwise be asked about.
    const wired = model([node('svc', 'service'), note('n', ''), node('db', 'database')], [edge('svc', 'n'), edge('n', 'db')])

    expect(coreFindings(wired).filter((finding) => ['svc->n', 'n->db'].includes(finding.targetId))).toEqual([])
  })
})
