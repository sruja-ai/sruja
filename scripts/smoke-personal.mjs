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
      await page.getByLabel('Google account email', { exact: true }).fill('ben@mail.example')
      await act(button('Add viewer'))
      const remove = button('Remove reader ben@mail.example')
      await remove.waitFor()
      assert.equal(await button("Open to Workspace…").count(), 0)
      assert.equal(await open('ben'), 200)
      assert.equal(await open('eve'), 403)
      const role = page.getByRole('combobox', { name: 'Role', exact: true })
      assert.equal(await role.inputValue(), 'viewer')
      const assigned = page.getByRole('combobox', { name: 'Role for ben@mail.example' })
      assert.equal(await assigned.inputValue(), 'viewer')
      await assigned.selectOption('commenter')
      await page.waitForFunction(() => document.querySelector('.link-settings__role')?.value === 'commenter')
      await assigned.selectOption('publisher')
      assert.equal(await role.inputValue(), 'publisher')
      assert.equal(await page.getByLabel('Teammate’s email').inputValue(), 'ben@mail.example')
      await act(button('Invite to publish'))
      await page.getByText('Publisher invited. Send them the link to accept.').waitFor()
      assert.equal(await role.inputValue(), 'viewer')
      await act(page.locator('summary').filter({ hasText: 'Publishers' }))
      const cancel = button('Cancel invite for ben@mail.example')
      await act(cancel)
      await cancel.waitFor({ state: 'hidden' })
      assert.equal(await open('ben'), 200)
      await act(remove)
      await remove.waitFor({ state: 'hidden' })
      assert.equal(await open('ben'), 403)
      await page.close()
    }
  } finally {
    await vite.close()
  }
}
