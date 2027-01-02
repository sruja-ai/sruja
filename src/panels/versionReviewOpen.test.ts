import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const openVersionAt = vi.hoisted(() => vi.fn(async (): Promise<string | null> => 'copy1'))
vi.mock('./linkOpen.ts', () => ({ openVersionAt }))

import { useUi } from '../state/ui.ts'
import { openInboxReview } from './versionReviewOpen.ts'

const LINK = 'abcdefghijklmnop'

beforeEach(() => {
  openVersionAt.mockClear()
  useUi.setState({ inbox: true, versionReview: false })
})

afterEach(() => {
  useUi.setState({ inbox: false, versionReview: false, reviewTarget: null })
})

it('opens the version while the inbox stands, then closes the inbox and shows its review', async () => {
  let inboxWhileOpening: boolean | null = null
  openVersionAt.mockImplementationOnce(async () => {
    inboxWhileOpening = useUi.getState().inbox
    return 'copy1'
  })
  await openInboxReview({ id: LINK, version: 2 })
  expect(inboxWhileOpening).toBe(true)
  expect(openVersionAt).toHaveBeenCalledTimes(1)
  expect(useUi.getState()).toMatchObject({ inbox: false, versionReview: true })
})

it('closes the inbox without the review where the version was refused', async () => {
  openVersionAt.mockResolvedValueOnce(null)
  await openInboxReview({ id: LINK, version: 3 })
  expect(useUi.getState()).toMatchObject({ inbox: false, versionReview: false })
})