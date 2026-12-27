/*
 * The phase-one review regression of #1084 for the packaged standalone bundle. At 1440 px (pointer)
 * and 390 px (touch), in fresh profiles, it imports the checkout incident
 * (docs/examples/checkout-incident.json), finds the explanation of up to nine calls on the retry
 * question, sets Orders → Payments retries to zero so the retry question clears while the ledger
 * ownership question stays, undoes, reapplies, then downloads the fixed diagram and reimports it
 * in a second fresh profile, where stable IDs, properties, the embedded policy and the remaining
 * findings must match what the first profile held. Every request outside the serving origin is
 * blocked and counted; the whole path must attempt none.
 */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { cardOf } from './smoke-review-return.mjs'
import { downloadCurrentDiagram, importBackups, newTracker, openIsolatedContext } from './standalone-harness.mjs'

const INCIDENT = fileURLToPath(new URL('../docs/examples/checkout-incident.json', import.meta.url))
const FIRST_BLOCK = 'Storefront'
const RETRY_QUESTION = 'What happens when retries stack on retries?'
const RETRY_ABOUT = 'Orders → Payments'
const OWNERSHIP_QUESTION = 'Who owns recovery for this database?'
const OWNERSHIP_ABOUT = 'Payment ledger'
const NINE_CALLS = /reach Payments 9 times/
/** The Orders → Payments connection of the incident file, whose retries the walk sets to zero. */
const FIXED_EDGE = 'e2'

const PROFILES = [
  { label: '1440 px', width: 1440, height: 900, touch: false, isMobile: false },
  { label: '390 px', width: 390, height: 844, touch: true, isMobile: true },
]

/** Activates a control the way the profile's pointer does. */
const wayOf = (profile) => (locator) => (profile.touch ? locator.tap() : locator.click())

/** Puts the tips of a first visit away, so they never stand between the walk and a control. */
const putTipsAway = (page) => page.addInitScript(() => localStorage.setItem('sruja:tips', 'put away'))

/** The keys of the questions the review asks now, in a stable order. */
const questionKeys = (page) =>
  page.locator('.review li.finding[data-question]').evaluateAll((cards) => cards.map((item) => item.dataset.question).sort())

/** The stable facts of one diagram, read out of a model: blocks, connections, the policy, nothing put aside. */
function normalizeModel(model) {
  const byId = (list) => [...list].sort((a, b) => a.id.localeCompare(b.id))
  return {
    nodes: byId((model.nodes ?? []).map((node) => ({ id: node.id, name: node.name, type: node.type }))),
    edges: byId((model.edges ?? []).map((edge) => ({ id: edge.id, from: edge.from, to: edge.to, props: edge.props ?? {} }))),
    policies: byId((model.policies ?? []).map((policy) => ({ id: policy.id, version: policy.version, rules: policy.rules.map((rule) => rule.id) }))),
    dismissed: model.dismissed ?? [],
  }
}

/** The saved copy of the open diagram, as the app keeps it in this profile: the save also holds the
 * empty overview a fresh profile starts with, so the open one is picked by its ID. */
async function readSavedModel(page) {
  const model = await page.evaluate(() => {
    const raw = localStorage.getItem('sruja')
    if (!raw) return null
    const parsed = JSON.parse(raw)
    const diagram = parsed?.diagrams?.find((one) => one.id === parsed.open)
    return diagram ? (diagram.model ?? null) : null
  })
  return model ? normalizeModel(model) : null
}

/** A diagram file as the app writes it: one model on its own, or several under their names. */
function normalizeFile(text, label) {
  const file = JSON.parse(text)
  const model = Array.isArray(file?.diagrams) ? file.diagrams[0]?.model : file
  assert(model, `${label}: the file holds no diagram`)
  return normalizeModel(model)
}

/** The saved diagram of a profile keeps every ID and property of the incident, with the fixed retries and its policy. */
function assertKeptFromIncident(kept, incident, label) {
  const savedNode = new Map(kept.nodes.map((node) => [node.id, node]))
  for (const original of incident.nodes) {
    const mine = savedNode.get(original.id)
    assert(mine, `${label}: the copy lost block ${original.id} (${original.name})`)
    assert.equal(mine.name, original.name, `${label}: block ${original.id} changed name`)
    assert.equal(mine.type, original.type, `${label}: block ${original.id} changed type`)
  }
  const savedEdge = new Map(kept.edges.map((edge) => [edge.id, edge]))
  for (const original of incident.edges) {
    const mine = savedEdge.get(original.id)
    assert(mine, `${label}: the copy lost connection ${original.id} (${original.label ?? ''})`)
    assert.equal(mine.from, original.from, `${label}: connection ${original.id} changed where it starts`)
    assert.equal(mine.to, original.to, `${label}: connection ${original.id} changed where it ends`)
    for (const [prop, wanted] of Object.entries(original.props ?? {})) {
      const fixed = original.id === FIXED_EDGE && prop === 'retries' ? 0 : wanted
      assert.equal(mine.props?.[prop], fixed, `${label}: connection ${original.id} holds ${prop} ${JSON.stringify(mine.props?.[prop])}, wanted ${JSON.stringify(fixed)}`)
    }
  }
  assert.deepEqual(kept.policies, normalizeModel(incident).policies, `${label}: the embedded policy did not survive whole`)
  assert.deepEqual(kept.dismissed, [], `${label}: the copy put questions aside`)
}

/** Brings the review of the open diagram on show, whatever state the panel started in. */
async function openReview(page, way) {
  const panel = page.locator('#inspector-panel')
  if (!(await panel.isVisible())) await way(page.getByRole('button', { name: 'Review panel', exact: true }))
  const tab = page.getByRole('tab', { name: /Review/ })
  if ((await tab.getAttribute('aria-selected')) !== 'true') await way(tab)
  await page.locator('.review').waitFor()
}

/**
 * One profile: the incident imported fresh, the nine-call explanation found, the fix applied by
 * hand and stepped back and forward, then the fixed diagram reimported in a second fresh profile
 * and compared. Both contexts share one tracker, so the whole profile must ask for nothing outside
 * the serving origin.
 */
async function walkProfile(browser, url, profile, incidentText, incident) {
  const tracker = newTracker()
  const origin = new URL(url).origin
  const way = wayOf(profile)
  // The walk lands a nine-block import and its layout on a machine that may be busy with the rest
  // of the smoke; its own contexts get more room than the quick feedback the first walk lives on.
  const openFresh = async () => {
    const opened = await openIsolatedContext(browser, origin, tracker, profile)
    opened.context.setDefaultTimeout(15000)
    await putTipsAway(opened.page)
    return opened
  }

  // The incident arrives in a fresh profile; the review asks the retry and the ownership questions.
  const first = await openFresh()
  const page = first.page
  let fixed
  let remaining
  try {
    await importBackups(page, url, [[incidentText, FIRST_BLOCK]], { resumeOverview: profile.touch })
    await page.keyboard.press('Escape')
    await openReview(page, way)
    const retry = cardOf(page, RETRY_QUESTION, RETRY_ABOUT)
    await retry.waitFor()
    const ownership = cardOf(page, OWNERSHIP_QUESTION, OWNERSHIP_ABOUT)
    await ownership.waitFor()

    // The explanation of up to nine calls: both hops retried twice, so one click can reach Payments nine times.
    await way(retry.locator('.finding__why-toggle'))
    await retry.locator('.finding__why').filter({ hasText: NINE_CALLS }).waitFor()

    // The fix, by hand, where the question points: Retries of Orders → Payments down to zero.
    await way(retry.getByRole('button', { name: `Open the properties of ${RETRY_ABOUT}`, exact: true }))
    const retries = page.getByRole('textbox', { name: 'Retries', exact: true })
    await retries.waitFor()
    await retries.fill('0')
    await retries.press('Enter')
    await way(page.locator('#inspector-panel .review-return').getByRole('button', { name: 'Back to review' }))

    // The retry question clears and the ownership question stays; nothing blocks the checks any more.
    await retry.waitFor({ state: 'detached' })
    await ownership.waitFor()
    remaining = await questionKeys(page)
    assert.equal(await page.locator('.review__count', { hasText: 'No blockers in this diagram’s checks' }).count(), 1,
      'the fixed incident still blocks the checks')

    // One step back asks the question again; one step forward reapplies the fix. A phone keeps the
    // drawing's stepping behind the looking-or-drawing switch in More (the view-friendly bar), so
    // it is switched there once, and then Undo and Redo are the ones the desktop bar shows.
    if (profile.touch) {
      await page.getByRole('button', { name: 'More', exact: true }).tap()
      await page.getByRole('button', { name: 'Edit diagram', exact: true }).tap()
    }
    await way(page.locator('.topbar').getByRole('button', { name: 'Undo', exact: true }))
    await retry.waitFor()
    await ownership.waitFor()
    await way(page.locator('.topbar').getByRole('button', { name: 'Redo', exact: true }))
    await retry.waitFor({ state: 'detached' })
    await ownership.waitFor()

    // The fixed diagram goes to a file, and the panel makes way for the walk to the canvas.
    await way(page.getByRole('button', { name: 'Review panel', exact: true }))
    fixed = await downloadCurrentDiagram(page)
    assertKeptFromIncident(normalizeFile(fixed, `${profile.label} download`), incident, `${profile.label} download`)
  } finally {
    await first.context.close()
  }

  // A second profile opens the fixed file on its own and must ask the same questions of the same diagram.
  const second = await openFresh()
  const back = second.page
  try {
    await importBackups(back, url, [[fixed, FIRST_BLOCK]], { resumeOverview: profile.touch })
    await back.keyboard.press('Escape')
    await back.waitForFunction(() => {
      try {
        const parsed = JSON.parse(localStorage.getItem('sruja') ?? 'null')
        const open = parsed?.diagrams?.find((one) => one.id === parsed.open)
        return (open?.model?.edges?.length ?? 0) > 0
      } catch {
        return false
      }
    })
    const reopened = await readSavedModel(back)
    assert(reopened, `${profile.label}: the reimported copy was not saved in this profile`)
    assertKeptFromIncident(reopened, incident, `${profile.label} reimport`)
    await openReview(back, way)
    assert.equal(await cardOf(back, RETRY_QUESTION, RETRY_ABOUT).count(), 0, 'the reimported copy asks the fixed retry question again')
    await cardOf(back, OWNERSHIP_QUESTION, OWNERSHIP_ABOUT).waitFor()
    assert.deepEqual(await questionKeys(back), remaining, 'the reimported copy asks different questions')
  } finally {
    await second.context.close()
  }

  assert.deepEqual(tracker.outside, [], `${profile.label}: the review path attempted ${tracker.outside.length} request(s) outside the serving origin: ${tracker.outside.join(', ')}`)
  assert.deepEqual(tracker.wrong, [], `${profile.label}: the page went wrong during the review walk`)
  return { label: profile.label, sameOrigin: tracker.sameOrigin, blockedOutside: tracker.outside.length, pageErrors: tracker.wrong.length }
}

/** Runs the checkout-incident review regression over every profile. Answers what each profile asked for. */
export async function walkCheckoutIncidentReview(browser, url, { incidentPath = INCIDENT } = {}) {
  const incidentText = await readFile(incidentPath, 'utf8')
  const incident = JSON.parse(incidentText)
  const profiles = []
  for (const profile of PROFILES) profiles.push(await walkProfile(browser, url, profile, incidentText, incident))
  return profiles
}
