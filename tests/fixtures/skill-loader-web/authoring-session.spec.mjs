import { category, expect, test } from './browser-fixture.mjs'

const methods = ['appendix', 'chapter', 'editor', 'example', 'review']
const assistant = 'workflow-authoring'
const marker = page => page.locator('[data-composer-seat] [data-workflow-authoring-mode]')

// Other providers remain enabled. Check both the native user catalog and every
// catalog in the first model request, not just the last replacement.
function checkCatalog(names, authoring) {
  expect(names).toContain('local-note')
  expect(names.filter(name => name === assistant || methods.includes(name)).sort())
    .toEqual(authoring ? [assistant] : methods)
}

function checkFirstTurn(view, authoring) {
  expect(view.active).toBe(authoring)
  checkCatalog(view.menu, authoring)
  expect(view.catalogs.length).toBeGreaterThan(0)
  for (const names of view.catalogs) checkCatalog(names, authoring)
  expect(view.invocations).toEqual([authoring ? assistant : 'review', 'local-note'])
  expect(view.reviewBody).toBe(!authoring)
  if (authoring) {
    expect(view.memberships).toEqual([])
    expect(view.tools).toEqual(['workflows_edit'])
  } else {
    expect(view.memberships.join('\n')).toContain('Primary: "Methods"')
    expect(view.tools).not.toContain('workflows_edit')
  }
}

async function marked(page) {
  await expect(marker(page)).toHaveRole('note')
  const label = marker(page).getByText('工作流 Skill 创作模式', { exact: true })
  await expect(label).toBeVisible()
  await expect(label).toBeInViewport({ ratio: 0.99 })
  await expect(page.locator('[data-workflows-input-summary]')).toHaveCount(0)
}

test('one designation takes only the next new top-level session; revisiting and cancelling preserve its identity', async ({ boot }) => {
  const title = 'Workflow workshop'
  let author
  await boot({ authoring: true }, async ({ open, command }) => {
    const settings = await open()
    const page = await open('dark', 'home')
    await category(settings, 'workflows')
    await expect(settings.locator('[data-workflow-scopes] button')).toHaveText(['工作区配置', '工作流库', '全局默认'])
    await expect(settings.locator('[data-workflow-scopes] [aria-pressed=true]')).toHaveText('工作区配置')
    const target = settings.getByLabel('目标工作区', { exact: true })
    await expect(target).toBeVisible()
    const card = settings.locator('[data-workflow-authoring-session]')
    await expect(card).toBeVisible()
    const status = card.getByRole('status')
    const arm = card.locator('[data-authoring-action=arm]')
    const cancel = card.locator('[data-authoring-action=cancel]')
    const last = card.locator('[data-authoring-last]')
    await target.selectOption({ label: 'Consumption' })
    const initial = await command('workspace')
    await expect(target).toHaveValue(initial.workspaceId)
    expect(initial).toMatchObject({ pending: false, sessionIds: [] })
    await expect(status).toContainText(/Consumption.*未指定/)
    await expect(arm).toHaveAccessibleName('下一个新顶级会话用于创作（仅一次）')
    await expect(last).toHaveCount(0)

    const seen = new Set()
    const row = id => page.locator(`[data-row-key="session:${id}"]`)
    async function create(name, authoring = false) {
      await page.locator(`[data-row-key="workspace:${initial.workspaceId}"]`).hover()
      await page.getByRole('button', { name: '在“Consumption”中新建会话', exact: true }).click()
      let state
      await expect.poll(async () => {
        state = await command('workspace')
        return state.sessionIds.length
      }).toBe(seen.size + 1)
      const fresh = state.sessionIds.filter(id => !seen.has(id))
      expect(fresh).toHaveLength(1)
      const [sessionId] = fresh
      seen.add(sessionId)
      await expect(row(sessionId)).toHaveAttribute('aria-selected', 'true')
      expect(state.pending).toBe(false)
      expect(state.lastSessionId).toBe(authoring ? sessionId : author)
      if (authoring) {
        // Consumption, the visible mode and its receipt must precede even a first message.
        await marked(page)
        await expect(marker(page).locator('[data-authoring-explanation]')).toBeVisible()
        await card.locator('[data-authoring-action=read]').click()
        await expect(last).toContainText(sessionId)
        await expect(status).toContainText('后续新会话为普通模式')
        await expect(arm).toBeEnabled()
      }
      checkFirstTurn(await command({ sessionId, title: name }), authoring)
      await expect(row(sessionId)).toContainText(name)
      if (authoring) await marked(page)
      else await expect(marker(page)).toHaveCount(0)
      return sessionId
    }

    const original = await create('Original project work')
    await arm.click()
    await expect(status).toContainText(/Consumption.*等待/)
    await expect(cancel).toBeEnabled()
    await target.selectOption({ label: 'Project B' })
    await expect(status).toContainText(/Project B.*未指定/)
    await expect(arm).toBeEnabled()
    await expect(last).toHaveCount(0)
    await target.selectOption({ label: 'Consumption' })
    await expect(cancel).toBeEnabled()
    const old = await command({ sessionId: original })
    expect(old.active).toBe(false)
    checkCatalog(old.menu, false)
    await expect(marker(page)).toHaveCount(0)
    expect((await command('workspace')).pending).toBe(true)

    author = await create(title, true)
    await create('Ordinary successor')
    await row(author).click()
    await expect(row(author)).toHaveAttribute('aria-selected', 'true')
    await marked(page)
    await page.setViewportSize({ width: 320, height: 720 })
    await marked(page)
    await expect(marker(page).locator('[data-authoring-explanation]')).toBeHidden()
    await page.reload()
    await marked(page)
    await page.setViewportSize({ width: 1440, height: 970 })
    await expect(row(author)).toHaveAttribute('aria-selected', 'true')

    await arm.click()
    await expect(cancel).toBeEnabled()
    expect((await command('workspace')).pending).toBe(true)
    await marked(page)
    await cancel.click()
    await expect(arm).toBeEnabled()
    await expect(last).toContainText(author)
    expect(await command('workspace')).toMatchObject({ pending: false, lastSessionId: author })
    await marked(page)
    checkCatalog((await command({ sessionId: author })).menu, true)
    await create('Ordinary after cancellation')
  })

  await boot({ authoring: true }, async ({ open, command }) => {
    const page = await open('light', { title })
    await expect(page.locator(`[data-row-key="session:${author}"]`)).toHaveAttribute('aria-selected', 'true')
    await marked(page)
    expect(await command('workspace')).toMatchObject({ pending: false, lastSessionId: author })
  })
})
