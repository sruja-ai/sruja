import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { resumeIfLanded } from './smoke-landing.mjs'
import { fixture, SERVICE } from './smoke-discussion.mjs'

export async function checkPersonalLinks(browser) {
  const vite = await createServer({ plugins: [fixture], server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' })
  try {
    await vite.listen()
    const { fakeTeamService } = await vite.ssrLoadModule('/src/testing/teamService.ts')
    for (const phone of [false, true]) {
      const service = fakeTeamService(Date.now, false, true)
      for (const uid of ['ana', 'ben', 'eve']) service.signUp(uid)
      const page = await browser.newPage({ viewport: { width: phone ? 390 : 1440, height: 844 }, hasTouch: phone })
      page.setDefaultTimeout(6000)
      const act = el => phone ? el.tap() : el.press('Enter')
      const button = name => page.getByRole('button', { name, exact: true })
      let path
      await page.route('**/test-share/**', async route => {
        const request = route.request()
        const url = SERVICE + request.url().split('/test-share')[1]
        const body = request.postData()
        if (request.method() === 'PUT' && body && JSON.parse(body).diagram) {
          assert.equal(JSON.parse(body).audience, 'personal')
          path = url
        }
        const response = await service.request(url, { method: request.method(), headers: { Authorization: request.headers().authorization ?? '', 'Content-Type': 'application/json' }, body })
        await route.fulfill({ status: response.status, contentType: 'application/json', body: await response.text() })
      })
      await page.goto(vite.resolvedUrls.local[0] + '?example=orders')
      await resumeIfLanded(page)
      await page.evaluate(() => window.discussionSmoke.signIn('ana', true))
      if (phone) await act(page.getByRole('button', { name: /^More/ }).first())
      await act(button('Share'))
      await page.locator('#share-mode-team').check()
      await page.getByText(/Only you can open it at first/).waitFor()
      assert.equal(await page.locator('[name="share-access"][value="workspace"]').count(), 0)
      await act(button('Make the link'))
      await page.locator('#share-team-link').waitFor()
      assert(path)
      const open = async uid => (await service.request(path, { headers: { Authorization: 'Bearer ' + uid } })).status
      assert.equal(await open('ben'), 403)
      await act(button('Link settings'))
      await page.getByLabel('Reader’s Google account email').fill('ben@mail.example')
      await act(button('Add reader'))
      const remove = button('Remove reader ben@mail.example')
      await remove.waitFor()
      assert.equal(await button("Open to Workspace…").count(), 0)
      assert.equal(await open('ben'), 200)
      assert.equal(await open('eve'), 403)
      await act(remove)
      await remove.waitFor({ state: 'hidden' })
      assert.equal(await open('ben'), 403)
      await page.close()
    }
  } finally {
    await vite.close()
  }
}
