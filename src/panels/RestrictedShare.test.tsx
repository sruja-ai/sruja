import { renderToStaticMarkup } from 'react-dom/server'
import { jsxDEV } from 'react/jsx-dev-runtime'
import { beforeEach, expect, it, vi } from 'vitest'
import { panelTest } from '../testing/panelTest.ts'
import { RestrictedShare, RestrictedList } from './RestrictedShare.tsx'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('react', async original => ({
  ...(await original<typeof import('react')>()),
  ...(await import('../testing/panelTest.ts')).panelReactHooks(() => panel.slots(), { ref: true }),
}))
vi.mock('../io/firebaseAuth.ts', () => ({ firebaseAuth: () => ({ current: () => ({ email: 'owner@work.test', hd: 'work.test' }) }) }))
const api = vi.hoisted(() => ({
  restrictedImage: vi.fn(), prepareRestricted: vi.fn(), restrictedChange: vi.fn(), restrictedList: vi.fn(), restrictedEnabled: vi.fn(),
  restrictedUrl: (id: string) => 'https://example.test/#restricted=' + id,
}))
vi.mock('../io/restricted.ts', () => api)
const link = { id: 'unique', title: 'Orders', version: 1, revision: 1, days: 90, expiresAt: '2030-01-01', madeAt: '2028-01-01', readers: [] }
const publish = vi.fn()
let list = false
const panel = panelTest(() => renderToStaticMarkup(list ? <RestrictedList /> : <RestrictedShare />))
const { draw, click, button } = panel
const settle = async () => { await new Promise(resolve => setTimeout(resolve, 0)); return draw() }
function type(text: string) {
  const field = vi.mocked(jsxDEV).mock.calls.find(([tag]) => tag === 'textarea')![1] as {onChange: (e: {target:{value:string}}) => void}
  field.onChange({ target: {value:text} })
  return draw()
}
beforeEach(() => {
  panel.reset()
  list = false
  vi.resetAllMocks()
  publish.mockResolvedValue(link)
  api.prepareRestricted.mockResolvedValue({ title: 'Orders', image: 'png', publish })
  api.restrictedList.mockResolvedValue([link])
  api.restrictedEnabled.mockResolvedValue(true)
})

it('shows external viewers, rejects owner and retries just the unconfirmed batch', async () => {
  draw()
  await settle()
  type('owner@work.test')
  expect(button('Create restricted link and add viewers').disabled).toBe(true)
  const text = type('a@work.test, b@guest.test, B@guest.test')
  expect(text).toContain('External')
  api.restrictedChange.mockRejectedValueOnce(new Error()).mockResolvedValueOnce({...link, readers:['a@work.test','b@guest.test']})
  click('Create restricted link and add viewers')
  expect(await settle()).toContain('b@guest.test')
  expect(api.restrictedChange).toHaveBeenCalledWith(link,'add',['a@work.test','b@guest.test'])
  click('Retry')
  expect(await settle()).toContain('Copy restricted link')
  expect(publish).toHaveBeenCalledTimes(1)
  expect(api.restrictedChange).toHaveBeenCalledTimes(2)
})

it('updates the selected restricted publication separately from adding people', async () => {
  api.prepareRestricted.mockResolvedValue({target:link, title: 'Orders', image: 'png', publish})
  draw()
  expect(await settle()).toContain('https://example.test/#restricted=unique')
  click('Update restricted link')
  await settle()
  expect(publish).toHaveBeenCalledWith(90)
  expect(api.restrictedChange).not.toHaveBeenCalled()
})

it('manages the exact link from My links and requires confirmation to stop it', async () => {
  list = true
  const row = {...link, readers:['guest@away.test']}
  api.restrictedList.mockResolvedValue([row])
  api.restrictedChange.mockResolvedValue(link)
  draw()
  await settle()
  click('Remove guest@away.test')
  await settle()
  expect(api.restrictedChange).toHaveBeenCalledWith(row, 'remove',['guest@away.test'])
  click('Stop restricted link')
  expect(api.restrictedChange).toHaveBeenCalledTimes(1)
  click('Confirm stop')
  expect(await settle()).not.toContain('Orders')
})

it('reconciles a lost add reply before offering to resend', async () => {
  draw()
  await settle()
  type('external@away.test')
  api.restrictedChange.mockRejectedValueOnce(new Error())
  api.restrictedList.mockResolvedValue([{...link, readers:['external@away.test'], revision: 2}])
  click('Create restricted link and add viewers')
  const html = await settle()
  expect(html).toContain('already have access')
  expect(html).not.toContain('Retry')
})

it('keeps an unavailable service from offering restricted links', async () => {
  list = true
  api.restrictedEnabled.mockResolvedValue(false)
  draw()
  expect(await settle()).toBe('')
  expect(api.restrictedList).not.toHaveBeenCalled()
})

it('shows the stored version before inviting anyone to a previously published picture', async () => {
  api.prepareRestricted.mockResolvedValue({target:link, title:'Orders', image:'local-picture', publish})
  api.restrictedImage.mockResolvedValue({version:1, image:'stored-picture'})
  api.restrictedChange.mockResolvedValue(link)
  draw()
  expect(await settle()).toContain('local-picture')
  expect(type('guest@away.test')).not.toContain('local-picture')
  click('Review published picture')
  expect(await settle()).toContain('stored-picture')
  expect(api.restrictedChange).not.toHaveBeenCalled()
  click('Add viewers')
  await settle()
  expect(api.restrictedChange).toHaveBeenCalledWith(link, 'add', ['guest@away.test'])
  expect(publish).not.toHaveBeenCalled()
})
