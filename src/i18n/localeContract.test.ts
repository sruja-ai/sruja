import { describe, expect, it } from 'vitest'
import { bundleText, importDiagram } from '../io/importExport.ts'
import { core } from '../packs/core/manifest.ts'
import { createRegistry } from '../packs/registry.ts'
import { sharedModel } from '../model/sharedModel.ts'
import { model, node, stored } from '../testing/fixtures.ts'
import { useLocale } from './localeStore.ts'

const coreOnly = createRegistry([{ folder: 'core', load: () => Promise.resolve(core) }])

/*
 * The language of the interface is a browser preference and nothing more (the pilot's design): it may be kept in the
 * saved preferences of this browser, but never travels with a diagram. These reads are made while the interface is
 * Spanish, so a regression that copied the preference into a drawing would be caught here, in the language that would
 * have leaked.
 */
describe('the language never enters a diagram', () => {
  it('keeps a model, an exported file and a share payload free of the browser locale', async () => {
    useLocale.setState({ locale: 'es' })
    const drawing = model([node('svc1', 'service')])

    expect(JSON.stringify(drawing)).not.toContain('locale')
    expect(JSON.stringify(sharedModel(drawing, false, 'anyone'))).not.toContain('locale')
    expect(JSON.stringify(sharedModel(drawing, true, 'workspace'))).not.toContain('locale')

    const exported = bundleText([stored('d1', 'Orders', [node('svc1', 'service')])])
    expect(exported).not.toContain('locale')
    // The export still opens, whole, as it always did.
    const reopened = await importDiagram(exported, coreOnly)
    expect(reopened.ok).toBe(true)
    expect(reopened.ok && reopened.model.nodes.map((one) => one.name)).toEqual(['svc1'])
  })
})
