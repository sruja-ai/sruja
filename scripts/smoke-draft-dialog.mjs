/*
 * The card about another tab's save opens while the page is in the background, over a box that was open for typing
 * (#717). Run from smoke-draft-switch.mjs.
 */
import assert from 'node:assert/strict'
import { blocksOn, hasFocus, libraryName, mapName, noteBox, outOfSight, reloaded, renameBox, renamedByFirst, secondTab, session, settledItsSaving } from './smoke-draft-page.mjs'

/**
 * A page that is not the focused one is sent no focus events. A run has no such page, so the browser's own are stopped
 * before they reach it while `away` runs. The events the run and the app make themselves still arrive.
 */
async function withoutFocusEvents(page, away) {
  await page.evaluate(() => {
    window.__stopFocusEvents = (event) => event.isTrusted && event.stopImmediatePropagation()
    for (const type of ['blur', 'focusout']) window.addEventListener(type, window.__stopFocusEvents, true)
  })
  await away()
  await page.evaluate(() => {
    for (const type of ['blur', 'focusout']) window.removeEventListener(type, window.__stopFocusEvents, true)
  })
}

/**
 * The card about another tab's save opens while the page is in the background (#717). The box that was open is given the
 * focus again when the card is put away, with what was typed, so that Backspace edits it and reaches no block behind it.
 */
async function dialogOpenedAway(browser, url, said, open) {
  await session(browser, url, false, async (s) => {
    const second = await secondTab(s)
    const theirs = { ...s, page: second }
    await second.bringToFront()
    const field = await open(theirs)
    // A note is added as its box opens. That is saved, and read by the first tab, before the first tab writes.
    await second.waitForTimeout(600)
    await settledItsSaving(second)
    await reloaded(s)
    await field.fill('Triage Desk')
    await renamedByFirst(s, second, 'Kept by the first tab')
    await second.bringToFront()
    const blocks = await blocksOn(second)
    const card = second.getByRole('dialog', { name: 'This diagram changed in another tab' })
    await withoutFocusEvents(second, async () => {
      await second.evaluate(() => document.activeElement.dispatchEvent(new FocusEvent('focusout', { bubbles: true })))
      await outOfSight(second)
      await card.waitFor()
    })
    const offered = second.waitForEvent('download', { timeout: 10_000 })
    await card.getByRole('button', { name: 'Download it' }).click()
    await offered
    await card.waitFor({ state: 'detached' })
    assert.equal(await hasFocus(field), true, `${said} was left open without the focus after a dialog opened in the background`)
    assert.equal(await field.inputValue(), 'Triage Desk', `${said}: what was typed was not kept in this tab`)
    await second.keyboard.press('Backspace')
    await second.waitForTimeout(300)
    assert.equal(await field.inputValue(), 'Triage Des', `${said}: Backspace after the dialog did not edit the box`)
    assert.equal(await blocksOn(second), blocks, `${said}: Backspace after the dialog removed a block`)
  })
}

/** Each kind of box that stays open across a switch, with a dialog opening over it while the page is away. */
export async function checkDraftDialog(browser, url) {
  for (const [said, open] of [
    ['the rename box of a block on the canvas', renameBox],
    ['a note on the canvas', noteBox()],
    ["the diagram's name in the Library", libraryName],
    ["the diagram's name in the map", mapName],
  ]) {
    await dialogOpenedAway(browser, url, said, open)
  }
}
