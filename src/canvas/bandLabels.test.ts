import { describe, expect, it } from 'vitest'
import type { Band } from '../model/layers.ts'
import type { Layer } from '../model/types.ts'
import { BAND_NAME, bandLabels, bandNameWidth } from './bandLabels.ts'

const band = (name: string, x: number, y: number, w: number, h: number): Band => ({ layer: { id: name, name, order: 0, orientation: 'column' } satisfies Layer, x, y, w, h, blocks: 1 })

/** A name at the top left of its band: the whole of its line, under the baseline too. */
const atTop = (of: Band) => ({ x: of.x + BAND_NAME.inset, y: of.y + BAND_NAME.baseline - BAND_NAME.ascent, w: bandNameWidth(of.layer.name), h: BAND_NAME.ascent + BAND_NAME.descent, atEnd: false })

describe('the names of the layer bands', () => {
  it('each go at the top left of their own band when nothing is in the way', () => {
    const left = band('Sources', 0, 0, 200, 600)
    const right = band('Serving', 400, 0, 200, 600)

    expect(bandLabels([left, right])).toEqual([atTop(left), atTop(right)])
  })

  it('go under a name already written there, as when two bands begin at one corner', () => {
    const sources = band('Sources', 0, 0, 200, 600)
    const governance = band('Governance', 0, 0, 1000, 120)
    const [first, second] = bandLabels([governance, sources])

    expect(first).toEqual(atTop(governance))
    // Under the first name's line, with a gap, and still inside its band.
    expect(second).toEqual({ ...atTop(sources), y: atTop(governance).y + atTop(governance).h + BAND_NAME.gap })
  })

  it('go to the top right of the band when it is too short to take the name under another', () => {
    const wide = band('Ingestion', 0, 0, 1000, 120)
    const short = band('Storage', 0, 0, 600, 24)
    const [, second] = bandLabels([wide, short])
    const top = atTop(short)

    expect(second).toEqual({ ...top, x: short.x + short.w - BAND_NAME.inset - top.w, atEnd: true })
  })

  it('goes under a block that covers the top left of its band, so no name is written under a block', () => {
    const processing = band('Processing', 1162, 92, 296, 1016)
    // Dataflow: clean events, the first block of the column, 25 under the top of its band and over the corner the name goes in.
    const dataflow = { x: 1190, y: 117, w: 240, h: 94 }
    const [label] = bandLabels([processing], [dataflow])

    expect(label).toEqual({ ...atTop(processing), y: dataflow.y + dataflow.h + BAND_NAME.gap })
  })

  it('stays at the top left when the block there stops short of the name', () => {
    const governance = band('Governance', -28, -28, 1816, 120)
    // IAM, whose top is a unit under the baseline of the name.
    const iam = { x: 0, y: 0, w: 240, h: 64 }

    expect(bandLabels([governance], [iam])).toEqual([atTop(governance)])
  })

  it('counts the whole of its line, under the baseline too, so a block just under the letters does not touch them', () => {
    const governance = band('Governance', -28, -28, 1816, 120)
    // The line of a 12 px name is 15 tall: 12 to its baseline and 3 under it. The band leaves 28 around its blocks, and the
    // whole line ends inside that, so a block at the edge of that room is clear of the name.
    expect(BAND_NAME.baseline + BAND_NAME.descent).toBeLessThanOrEqual(28)
    const edge = { x: 0, y: governance.y + 28, w: 240, h: 64 }
    const [name] = bandLabels([governance], [edge])
    expect(name).toEqual(atTop(governance))
    expect(name!.y + name!.h).toBeLessThanOrEqual(edge.y)
  })
})
