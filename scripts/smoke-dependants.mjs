import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { resumeIfLanded } from './smoke-landing.mjs'
import { block, bundle, DOMAIN, drawing, fixture, LINK, SERVICE } from './smoke-discussion.mjs'

/** Two publishers in the same workspace and a third whose dependency must stay invisible. */
export async function checkDependants(browser) {
  const vite = await createServer({ plugins: [fixture], define: { 'import.meta.env.VITE_VERSION_REVIEW': '"1"', 'import.meta.env.VITE_DEPENDANTS': '"1"' }, server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' })
  try {
    await vite.listen()
    const { fakeTeamService } = await vite.ssrLoadModule('/src/testing/teamService.ts')
    const { sendTeamShare } = await vite.ssrLoadModule('/src/io/teamPublish.ts')
    const { shareFetchIs, shareServiceIs } = await vite.ssrLoadModule('/src/io/share.ts')
    const { setDirectoryListed } = await vite.ssrLoadModule('/src/io/workspaceDirectory.ts')
    const service = fakeTeamService(Date.now, true)
    shareServiceIs(SERVICE)
    shareFetchIs(service.request)
    for (const [who, id, title, owner] of [['ana', LINK, 'Orders', 'Shop'], ['ben', 'checkoutsystem01', 'Checkout', 'Payments'], ['eve', 'hiddensystem0001', 'Restricted', 'Private team']]) {
      service.signUp(who, who === 'eve' ? 'other.example' : DOMAIN)
      const model = { ...drawing([block('api', 'Orders API')]), about: { owner } }
      if (who !== 'ana') model.linkedSystems = [{ block: 'api', link: LINK }]
      const sent = await sendTeamShare(id, { title, days: 30, note: '', summary: '', lastSeen: null, diagram: bundle(model) }, who)
      assert.equal(sent.ok, true)
      assert.equal((await setDirectoryListed(id, true, who)).ok, true)
    }
    for (const phone of [false, true]) {
      const page = await browser.newPage({ viewport: { width: phone ? 390 : 1440, height: 844 }, hasTouch: phone })
      try {
        page.setDefaultTimeout(8000)
        const act = (button) => phone ? button.tap() : button.press('Enter')
        await page.route('**/test-share/**', async route => {
          const asked = route.request()
          assert.equal(asked.method(), 'GET')
          const response = await service.request(SERVICE + asked.url().split('/test-share')[1], { headers: { Authorization: asked.headers().authorization } })
          const body = await response.text()
          assert.doesNotMatch(body, /Restricted|Private team|hiddensystem0001/)
          await route.fulfill({ status: response.status, contentType: 'application/json', body })
        })
        await page.goto(vite.resolvedUrls.local[0] + '?example=orders')
        await resumeIfLanded(page)
        await page.evaluate(() => { window.discussionSmoke.cameFromLink(); window.discussionSmoke.signIn('ana') })
        const start = Date.now()
        await act(page.getByRole('button', { name: /^(System overview|Overview)$/ }).first())
        const section = page.getByRole('region', { name: 'Who depends on this system' })
        await section.getByText(/Version 1 · Payments/).waitFor()
        assert.equal(await section.getByRole('button', { name: 'Checkout' }).count(), 1)
        assert(Date.now() - start < 60000)
        await act(section.getByRole('button', { name: 'Review this system with affected teams' }))
        await act(page.getByRole('button', { name: 'Ask for a review of version 1' }))
        await page.getByRole('form', { name: 'Ask for a review of version 1' }).waitFor()
      } finally {
        await page.close()
      }
    }
  } finally {
    await vite.close()
  }
}
