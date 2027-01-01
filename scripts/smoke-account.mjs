import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { resumeIfLanded } from './smoke-landing.mjs'
import { fixture, SERVICE } from './smoke-discussion.mjs'

const BACKUP = /Signing in does not back up your diagrams/

/** The account menu, by keyboard: on the bar at desktop width, and as a page of More at tablet and phone width. */
export async function checkAccountMenu(browser) {
  const vite = await createServer({ plugins: [fixture], server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' })
  try {
    await vite.listen()
    const { fakeTeamService } = await vite.ssrLoadModule('/src/testing/teamService.ts')
    for (const [width, height] of [[1440, 900], [768, 1024], [390, 844]]) {
      const inMore = width < 1100
      const service = fakeTeamService()
      service.signUp('ana', 'acme.example')
      const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' })
      page.setDefaultTimeout(8000)
      try {
        await page.route('**/test-share/**', async (route) => {
          const request = route.request()
          const answer = await service.request(SERVICE + request.url().split('/test-share')[1], {
            method: request.method(), headers: { Authorization: request.headers().authorization ?? '' }, body: request.postData(),
          })
          await route.fulfill({ status: answer.status, contentType: 'application/json', body: await answer.text() })
        })
        await page.goto(vite.resolvedUrls.local[0] + '?example=orders')
        await resumeIfLanded(page)

        const opener = (name) => page.locator('.topbar').getByRole('button', { name: inMore ? 'More' : name, exact: true })
        const sheet = (name) => page.getByRole('dialog', { name, exact: true })
        const open = async (name) => {
          await opener(name).press('Enter')
          if (inMore) await sheet('More').getByRole('button', { name: name === 'Sign in' ? /^Sign in/ : /^Account/ }).press('Enter')
        }
        const hasFocus = (locator) => locator.evaluate((element) => element === document.activeElement)
        const waitForFocus = async (locator, what) => {
          for (let tries = 0; tries < 40; tries++) {
            if (await hasFocus(locator)) return
            await page.waitForTimeout(50)
          }
          assert.fail(`${width}: the focus is not on ${what}`)
        }

        await open('Sign in')
        // More calls its account page Account, whoever is signed in.
        const signIn = sheet(inMore ? 'Account' : 'Sign in')
        await signIn.getByRole('button', { name: 'Sign in with Google' }).waitFor()
        await signIn.getByText(BACKUP).waitFor()
        await waitForFocus(signIn, 'the sheet')
        await page.keyboard.press('Escape')
        await signIn.waitFor({ state: 'detached' })
        await waitForFocus(opener('Sign in'), 'the button of the closed sheet')

        await page.evaluate(() => window.discussionSmoke.signIn('ana'))
        const name = 'Account: ana@acme.example'
        const account = sheet('Account')
        // Open Watching first, before the Library has fetched My links.
        for (const [row, heading] of [['Watched links', 'Watching'], ['My links', 'My links']]) {
          await open(name)
          await account.getByText('Workspace acme.example').waitFor()
          await account.getByRole('button', { name: row, exact: true }).press('Enter')
          const title = sheet('Library').getByRole('heading', { name: heading, exact: true })
          await waitForFocus(title, `the ${heading} heading`)
          // The Library focuses the heading first, and scrolls to it once its lists have been measured.
          const inView = () => title.evaluate((element) => {
            const { top, bottom } = element.getBoundingClientRect()
            return top >= 0 && bottom <= innerHeight
          })
          for (let tries = 0; tries < 40 && !(await inView()); tries++) await page.waitForTimeout(50)
          assert(await inView(), `${width}: the ${heading} heading is out of view`)
          await page.keyboard.press('Escape')
          await sheet('Library').waitFor({ state: 'detached' })
          await waitForFocus(opener(name), 'the account button after the Library')
        }

        await open(name)
        await page.evaluate(() => { window.discussionSmoke.refuseSignOut = true })
        await account.getByRole('button', { name: 'Sign out' }).press('Enter')
        await account.getByRole('alert').getByText('Could not sign you out.').waitFor()
        await page.evaluate(() => { window.discussionSmoke.refuseSignOut = false })
        await account.getByRole('button', { name: 'Sign out' }).press('Enter')
        await signIn.getByRole('button', { name: 'Sign in with Google' }).waitFor()
        await waitForFocus(signIn, 'the sheet after signing out')
        await page.keyboard.press('Escape')
        await waitForFocus(opener('Sign in'), 'the button after signing out')

        // Library follows sign-ins and sign-outs even if it opened before any account list loaded.
        await page.getByRole('button', { name: /^(Sruja — )?Library/ }).first().click()
        const library = sheet('Library')
        const signInPrompt = library.getByTestId('my-links-signed-out')
        await signInPrompt.waitFor()
        assert.equal(await library.getByTestId('sign-in').count(), 0)
        const choices = signInPrompt.getByRole('button', { name: 'Sign in', exact: true })
        await choices.press('Enter')
        const google = signInPrompt.getByTestId('sign-in')
        await google.waitFor()
        // Collapsing the choices must not reset the pending guard of an open popup.
        await choices.press('Enter')
        await google.waitFor({ state: 'hidden' })
        assert.equal(await google.count(), 1)
        await choices.press('Enter')
        await google.waitFor()
        await page.evaluate(() => window.discussionSmoke.signIn('ana'))
        await library.getByTestId('my-links').waitFor()
        await page.evaluate(() => window.discussionSmoke.signIn(null))
        await signInPrompt.waitFor()
        assert.equal(await library.getByTestId('my-links').count(), 0)
        assert.equal(await library.getByTestId('sign-in').count(), 0)
        await page.keyboard.press('Escape')
        await library.waitFor({ state: 'detached' })
      } finally {
        await page.close()
      }
    }
  } finally {
    await vite.close()
  }
}
