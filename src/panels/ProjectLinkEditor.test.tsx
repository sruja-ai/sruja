import { renderToStaticMarkup } from 'react-dom/server'
import { jsxDEV } from 'react/jsx-dev-runtime'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { downloadBlob } from '../io/importExport.ts'
import type { browserProject } from '../io/browserProject.ts'
import type { ProjectDocument } from '../io/projectLinks.ts'
import { model, node } from '../testing/fixtures.ts'
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import { ProjectLinkEditor } from './ProjectLinkEditor.tsx'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('../io/importExport.ts', () => ({ downloadBlob: vi.fn() }))
vi.mock('react', async original => ({
  ...(await original<typeof import('react')>()),
  ...panelReactHooks(() => panel.slots(), { ref: true }),
}))

const file = (path: string, documentId: string, names: Record<string, string>): ProjectDocument => ({
  path,
  documentId,
  diagrams: new Map(Object.entries(names).map(([id, name]) => [id, { id, name, model: model([{ ...node('svc1', 'service'), name: 'Payments' }]) }])),
  links: [],
})
const source: ProjectDocument = {
  ...file('system.json', 'overview-doc', { root: '' }),
  links: [{ diagram: 'root', block: 'svc1', document: './old.json', documentId: 'pay-doc', diagramId: 'd-main' }],
}

const open = vi.fn<(path: string) => Promise<ProjectDocument>>()
const revise = vi.fn<() => Promise<string>>()
const project = { entries: ['system.json', 'new.json', 'other.json'], open, revise } as unknown as ReturnType<typeof browserProject>
let from = source
const panel = panelTest(() => renderToStaticMarkup(<ProjectLinkEditor project={project} source={from} diagram="root" block="svc1" busy={false} />))

beforeEach(() => {
  from = source
  vi.resetAllMocks()
  panel.reset()
  panel.draw()
})
afterEach(() => panel.dispose())

type Select = { name: string; value: string; onChange: (event: { target: { value: string } }) => void }
function fileSelect(): Select {
  return vi.mocked(jsxDEV).mock.calls.map(([, props]) => props as Select).find(props => props.name === 'project-target-file')!
}
async function chooseFile(path: string) {
  fileSelect().onChange({ target: { value: path } })
  await new Promise(resolve => setTimeout(resolve))
  return panel.draw()
}

it('clears a file that is not the linked one, so it can be chosen again', async () => {
  panel.click('Repair link · Payments')
  open.mockResolvedValue(file('other.json', 'other-doc', { root: '' }))
  const refused = await chooseFile('other.json')
  expect(refused).toContain('other.json is not the file this link opened. Choose the one that was at ./old.json.')
  expect(refused).not.toMatch(/pay-doc|d-main/)
  expect(fileSelect().value).toBe('')

  open.mockResolvedValue(file('other.json', 'pay-doc', { 'd-main': 'Payment processing' }))
  const accepted = await chooseFile('other.json')
  expect(fileSelect().value).toBe('other.json')
  expect(accepted).toContain('Payments → other.json · Payment processing')
  expect(accepted).not.toMatch(/pay-doc|d-main<|svc1/)
})

it('names the file in a read error that does not', async () => {
  panel.click('Repair link · Payments')
  open.mockRejectedValue(new Error('missing documentId'))
  expect(await chooseFile('new.json')).toContain('new.json: missing documentId')
})

it('shows an ID only for a diagram without a name of its own', async () => {
  from = { ...source, links: [] }
  panel.draw()
  panel.click('Link to another file · Payments')
  open.mockResolvedValue(file('new.json', 'new-doc', { a: 'Checkout', b: 'Checkout', c: 'Refunds', d: '' }))
  const html = await chooseFile('new.json')
  for (const option of ['>Checkout (a)<', '>Checkout (b)<', '>Refunds<', '>d<']) expect(html).toContain(option)
})

it('does nothing when the editor closes before the revised file is ready', async () => {
  panel.click('Repair link · Payments')
  open.mockResolvedValue(file('new.json', 'pay-doc', { 'd-main': 'Payment processing' }))
  await chooseFile('new.json')
  let rejectRevision: (reason: Error) => void = () => {}
  revise.mockReturnValue(new Promise((_, reject) => { rejectRevision = reject }))
  panel.click('Download revised file')
  panel.dispose()
  rejectRevision(new Error('A selected file changed.'))
  await new Promise(resolve => setTimeout(resolve))
  expect(panel.draw()).not.toContain('A selected file changed.')
  expect(downloadBlob).not.toHaveBeenCalled()
})
