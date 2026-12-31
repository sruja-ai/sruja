import { previewDrawing } from '../canvas/previewDrawing.ts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { PreviewDelta } from '../canvas/previewDelta.ts'
import { emptyModel } from '../model/defaults.ts'
import { useDiagrams } from './diagrams.ts'
import { clearOnDiagramChange, useProposalPreview } from './proposalPreview.ts'
import { useUi } from './ui.ts'

const delta: PreviewDelta = { addedNodes: ['q-payments'], removedNodes: [], addedEdges: ['e-consume', 'e-publish'], removedEdges: ['e-reporting-reads'], retargeted: [] }
const checked = emptyModel()
const EMPTY = { drawing: null, warning: null }

/*
 * The store holds what the canvas draws as ghosts, and locks the canvas only while a delta is
 * shown. The lock is `previewLock`, never `viewOnly`: a phone already has `viewOnly` set when the
 * preview opens, and `commitDraft` refuses while it is set, so the preview neither sets nor clears it.
 */

describe('the proposal preview store', () => {
  const opened = useDiagrams.getState().id

  beforeEach(() => {
    useProposalPreview.getState().clear()
    useDiagrams.setState({ id: 'reporting-reroute' })
  })
  afterEach(() => {
    useProposalPreview.getState().clear()
    useUi.setState({ viewOnly: false, previewLock: false })
    useDiagrams.setState({ id: opened })
  })

  it('show() sets delta and checked and locks; clear() empties them, unlocks, and leaves viewOnly alone', () => {
    useProposalPreview.getState().show(previewDrawing(delta, checked))
    expect(useProposalPreview.getState()).toMatchObject({ drawing: { delta, checked }, warning: null })
    expect(useUi.getState().previewLock).toBe(true)
    const viewOnlyBefore = useUi.getState().viewOnly
    useProposalPreview.getState().clear()
    expect(useProposalPreview.getState()).toMatchObject(EMPTY)
    expect(useUi.getState().previewLock).toBe(false)
    expect(useUi.getState().viewOnly).toBe(viewOnlyBefore)
  })

  it('warn() shows a message and does not lock, since nothing is previewed', () => {
    useProposalPreview.getState().warn('travels along "e-reporting-reads", which is not a connection')
    expect(useProposalPreview.getState()).toMatchObject({ warning: expect.stringContaining('travels along'), drawing: null })
    expect(useUi.getState().previewLock).toBe(false)
  })

  it('a warning clears a shown delta and unlocks', () => {
    useProposalPreview.getState().show(previewDrawing(delta, checked))
    expect(useUi.getState().previewLock).toBe(true)
    useProposalPreview.getState().warn('The step travels along a connection the reroute removes.')
    expect(useProposalPreview.getState()).toMatchObject({ warning: expect.stringContaining('travels along'), drawing: null })
    expect(useUi.getState().previewLock).toBe(false)
  })

  it('a shown delta clears an earlier warning', () => {
    useProposalPreview.getState().warn('No preview for now.')
    useProposalPreview.getState().show(previewDrawing(delta, checked))
    expect(useProposalPreview.getState()).toMatchObject({ drawing: { delta, checked }, warning: null })
    expect(useUi.getState().previewLock).toBe(true)
  })

  it('the panel clears the preview when the open diagram changes', () => {
    const off = clearOnDiagramChange() // installs the subscription; returns its removal
    useProposalPreview.getState().show(previewDrawing(delta, checked))
    useDiagrams.setState({ id: 'another' })
    expect(useProposalPreview.getState().drawing).toBeNull()
    expect(useUi.getState().previewLock).toBe(false)
    off()
  })

  it('a change that keeps the open diagram leaves the preview, and the removal stops the clearing', () => {
    const off = clearOnDiagramChange()
    useProposalPreview.getState().show(previewDrawing(delta, checked))
    useDiagrams.setState({ name: 'Renamed' })
    expect(useProposalPreview.getState().drawing?.delta).toBe(delta)
    off()
    useDiagrams.setState({ id: 'another' })
    expect(useProposalPreview.getState().drawing?.delta).toBe(delta)
    expect(useUi.getState().previewLock).toBe(true)
  })

  it('closing or warning from a second review leaves the first review preview and lock intact', () => {
    const first = Symbol('first')
    const second = Symbol('second')
    useProposalPreview.getState().show(previewDrawing(delta, checked), first)
    expect(useProposalPreview.getState().owner).toBe(first)
    expect(useUi.getState().previewLock).toBe(true)
    useProposalPreview.getState().clear(second)
    expect(useProposalPreview.getState()).toMatchObject({ drawing: { delta, checked }, warning: null, owner: first })
    expect(useUi.getState().previewLock).toBe(true)
    useProposalPreview.getState().warn('Another warning', second)
    expect(useProposalPreview.getState()).toMatchObject({ drawing: { delta, checked }, warning: null, owner: first })
    expect(useUi.getState().previewLock).toBe(true)
    useProposalPreview.getState().clear(first)
    expect(useProposalPreview.getState()).toMatchObject({ ...EMPTY, owner: null })
    expect(useUi.getState().previewLock).toBe(false)
  })

  it('restores the previous preview and keeps editing locked when an overlapping second preview closes', () => {
    const first = Symbol('first')
    const second = Symbol('second')
    const secondDelta: PreviewDelta = { addedNodes: ['other-node'], removedNodes: [], addedEdges: [], removedEdges: [], retargeted: [] }
    const secondDraft = emptyModel()
    useProposalPreview.getState().show(previewDrawing(delta, checked), first)
    useProposalPreview.getState().show(previewDrawing(secondDelta, secondDraft), second)
    expect(useProposalPreview.getState()).toMatchObject({ drawing: { delta: secondDelta, checked: secondDraft }, owner: second })
    expect(useUi.getState().previewLock).toBe(true)
    useProposalPreview.getState().clear(second)
    expect(useProposalPreview.getState()).toMatchObject({ drawing: { delta, checked }, warning: null, owner: first })
    expect(useUi.getState().previewLock).toBe(true)
    useProposalPreview.getState().clear(first)
    expect(useProposalPreview.getState()).toMatchObject({ ...EMPTY, owner: null })
    expect(useUi.getState().previewLock).toBe(false)
  })

  it('removes an underlying preview when it closes first so it does not resurrect later', () => {
    const first = Symbol('first')
    const second = Symbol('second')
    const secondDelta: PreviewDelta = { addedNodes: ['other-node'], removedNodes: [], addedEdges: [], removedEdges: [], retargeted: [] }
    useProposalPreview.getState().show(previewDrawing(delta, checked), first)
    useProposalPreview.getState().show(previewDrawing(secondDelta, checked), second)
    useProposalPreview.getState().clear(first)
    expect(useProposalPreview.getState()).toMatchObject({ drawing: { delta: secondDelta }, owner: second })
    expect(useUi.getState().previewLock).toBe(true)
    useProposalPreview.getState().clear(second)
    expect(useProposalPreview.getState()).toMatchObject({ ...EMPTY, owner: null })
    expect(useUi.getState().previewLock).toBe(false)
  })

  it('the preview neither sets nor clears viewOnly when it is already true (the phone case)', () => {
    useUi.setState({ viewOnly: true })
    useProposalPreview.getState().show(previewDrawing(delta, checked))
    expect(useUi.getState().viewOnly).toBe(true)
    useProposalPreview.getState().warn('No preview for now.')
    expect(useUi.getState().viewOnly).toBe(true)
    useProposalPreview.getState().show(previewDrawing(delta, checked))
    useProposalPreview.getState().clear()
    expect(useUi.getState().viewOnly).toBe(true)
  })
})
