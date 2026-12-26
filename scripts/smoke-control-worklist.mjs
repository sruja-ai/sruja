import assert from 'node:assert/strict'

export const controlFixture = {
  schemaVersion: 1, id: 'billing', name: 'Billing', version: '1.0.0', maintainer: 'Risk', description: 'Data review',
  rules: [{ id: 'readers', appliesTo: ['service'], severity: 'warn', question: 'Who can see receipts?', why: 'Limit access.',
    control: { owner: 'Billing team', reviewBy: '2020-01-01' } }],
}

async function openPolicies(page) {
  await page.evaluate(async () => {
    await window.openLibrary()
    const { createRoot, createElement } = await import('/portfolio-react.js')
    const { PolicySheet } = await import('/src/panels/PolicySheet.tsx')
    createRoot(document.body.appendChild(document.createElement('div'))).render(createElement(PolicySheet))
  })
  await page.getByRole('button', { name: 'System portfolio' }).click()
}

export async function checkControls(open) {
  const page = await open('qa')
  try {
    await openPolicies(page)
    const ownerOfControl = () => page.evaluate(async () => {
      const { useDiagram } = await import('/src/state/store.ts')
      return useDiagram.getState().model.policies[0].rules[0].control.owner
    })
    const list = page.locator('.control-worklist')
    await list.locator('summary').click()
    const owner = list.locator('select[name=control-owner]')
    const issue = list.locator('select[name=control-status]')
    await owner.selectOption({ label: 'Unassigned' })
    await list.getByText(/No matching controls/).waitFor()
    await owner.selectOption({ label: 'Risk' })
    await issue.selectOption('date')
    await list.getByText(/No matching controls/).waitFor()
    await issue.selectOption('evidence')
    await list.getByText('1 matching control').waitFor()
    await issue.selectOption('overdue')
    const review = list.getByRole('button', { name: /Review control access\/readers/ })
    for (const width of [1440, 320, 390]) {
      await page.setViewportSize({ width, height: 844 })
      assert.ok(await list.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
      const box = await review.boundingBox()
      assert.ok(box && box.height >= 44 && box.width >= 44)
    }
    await review.tap()
    const applied = page.getByRole('region', { name: 'Applied control' })
    await applied.getByText('access/readers · v1.0.0').waitFor()
    await applied.getByText('Risk', { exact: true }).waitFor()
    await applied.getByText(/No matching blocks or connections/).waitFor()
    await applied.getByText('Change a copy of this control').tap()
    const field = name => page.locator('[id="rules[0].control.' + name + '"]')
    await field('evidence').waitFor()
    assert.ok(await field('evidence').evaluate(el => el === document.activeElement))
    await field('owner').fill('Compliance team')
    await page.locator('#version').fill('1.0.1')
    await page.getByText('Use in this session', { exact: true }).click()
    const update = page.getByRole('button', { name: 'Update this diagram to v1.0.1' })
    await update.waitFor()
    assert.equal(await ownerOfControl(), 'Risk')
    await update.click()
    assert.equal(await ownerOfControl(), 'Compliance team')
    await page.keyboard.press('Escape')
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    const workspace = await open('qa')
    try {
      await openPolicies(workspace)
      await workspace.getByRole('button', { name: 'Workspace directory' }).click()
      await workspace.getByText('Scan listed systems').click()
      await workspace.getByText(/Policy deadlines · 1 past due/).click()
      await workspace.getByRole('button', { name: 'Open Checkout', exact: true }).click()
      const control = workspace.getByRole('region', { name: 'Applied control' })
      await control.getByText('billing/readers · v1.0.0').waitFor()
      await control.getByText('Billing team', { exact: true }).waitFor()
      await control.getByText(/Evidence and decisions/).waitFor()
    } finally {
      await workspace.close()
    }
  } finally {
    await page.close()
  }
}
