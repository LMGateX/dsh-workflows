import { category, expect, settingsView, test } from './fixtures/skill-loader-web/browser-fixture.mjs'

const loader = page => page.getByRole('region', { name: 'Skill 加载器' })
const saveChoice = page => loader(page).getByRole('button', { name: '保存加载器选择' })
const persistence = page => page.getByLabel('允许持久化加载', { exact: true })

function checkModules(current, enabled) {
  const name = enabled ? '@lmgatex/dsh-workflows/skill' : '@deepseek-ai/dsh-tool-skill'
  expect(current).toEqual({ standard: [name], ptc: [name], cordis: [name], chat: [], minimal: [] })
}

async function checkLoader(page, active, next = active) {
  const card = loader(page)
  const current = active ? 'Workflows' : '原生'
  const pending = next === active ? '无待重启变更' : '待重启'
  await expect(card.getByRole('heading', { name: /Skill 加载器/ })).toBeVisible()
  await expect(card).toContainText(`本次启动：${current} · 下次启动：${next ? 'Workflows' : '原生'} · ${pending}`)
  await expect(card.getByRole('listitem')).toHaveText(['Standard', 'PTC', 'Creator'].map(id =>
    new RegExp(`^${id} · ${current}(；旧修订会话：${current})?$`)))
  await expect(card).toContainText('不会重启 DSH')
  await expect(saveChoice(page)).toBeDisabled()
}

async function toggle(page, active, next) {
  const card = loader(page)
  await card.getByText('由 Workflows 接管 Skill 加载器（重启生效）', { exact: true }).click()
  const confirmation = card.getByText('已了解退回影响', { exact: true })
  if (active && !next) {
    await expect(card).toContainText('退回后，活动用途不会自动结束')
    await expect(card).toContainText('Consumption · review × 1')
    await expect(card).toContainText('workflows_skill_use')
    await expect(saveChoice(page)).toBeDisabled()
    await confirmation.click()
  } else await expect(confirmation).toHaveCount(0)
  await saveChoice(page).click()
  await expect(card.getByRole('status')).toContainText('已保存加载器选择')
  await checkLoader(page, active, next)
}

test('loader saves, cancels and remounts without a hot switch, persists on restart and restores native after rollback or removal', async ({ boot }) => {
  await boot({}, async ({ current, open }) => {
    checkModules(current, false)
    const page = await open()
    await checkLoader(page, false)
    const stale = await open('dark')
    await loader(stale).getByText('由 Workflows 接管 Skill 加载器（重启生效）', { exact: true }).click()
    await toggle(page, false, true)
    await saveChoice(stale).click()
    await expect(loader(stale).getByRole('status')).toContainText('加载器选择未确认')
    await expect(saveChoice(stale)).toBeDisabled()
    await loader(stale).getByRole('button', { name: '重新读取加载器' }).click()
    await checkLoader(stale, false, true)
    await toggle(page, false, false)
  })
  await boot({}, async ({ current, open, command }) => {
    checkModules(current, false)
    const page = await open()
    await checkLoader(page, false)
    await toggle(page, false, true)
    checkModules(await command('remount'), false)
    const reread = page.waitForResponse(response => new URL(response.url()).pathname === '/api/workflowsControls/readLoader')
    await loader(page).getByRole('button', { name: '重新读取加载器' }).click()
    expect((await reread).ok()).toBe(true)
    await checkLoader(page, false, true)
  })
  await boot({}, async ({ open, current }) => {
    checkModules(current, true)
    await checkLoader(await open('dark'), true)
  })
  await boot({ retain: true }, async ({ current, open }) => {
    checkModules(current, true)
    const page = await open('dark')
    await checkLoader(page, true)
    await toggle(page, true, false)
  })
  await boot({}, async ({ current, open }) => {
    checkModules(current, false)
    const page = await open()
    await checkLoader(page, false)
    await toggle(page, false, true)
  })
  await boot({}, async ({ current, command }) => {
    checkModules(current, true)
    const removal = await command('remove')
    console.log('Web removal:', removal.application, removal.reason ?? '')
  })
  await boot({ removed: true }, async ({ current, open }) => {
    checkModules(current, false)
    await open()
  })
})

const scope = (page, label) => page.getByLabel('配置编辑范围').selectOption({ label })
const scopeId = (page, name) => page.getByLabel('配置编辑范围').getByRole('option', { name, exact: true }).getAttribute('value')
const save = page => page.getByRole('button', { name: '保存并应用配置', exact: true })
const preview = page => page.getByRole('region', { name: '保存前预览' })
const cleared = '已确认禁用范围内的用途清退'
const allowed = '策略允许，仍需核权'

async function saved(page, label, value, origin) {
  await scope(page, label)
  await expect(persistence(page)).toHaveValue(value)
  await expect(page.getByText('已保存策略：' + origin, { exact: true })).toBeVisible()
}

async function apply(page, revision) {
  await save(page).click()
  await expect(preview(page)).toContainText(`已保存配置（修订 ${revision}）。`)
  await expect(save(page)).toBeDisabled()
}

test('a preset is only a preview until confirmed; ordinary drafts survive categories and workspace changes', async ({ boot }) => {
  const preset = (page, key) => page.locator(`[data-settings-preset="${key}"]`)
  await boot({}, async ({ open, command }) => {
    const page = await open('light', undefined, 'zh-CN', true)
    await expect(page.locator('[data-settings-category]')).toHaveText([
      '概览', '工作流管理', 'Skill 加载', '协作与资源', '文档映射', '收件与回流', '裁决与授权', '界面与通知', '数据与历史', '高级与诊断',
    ])
    await scope(page, 'Consumption')
    const rail = page.locator('[data-settings-rail]')
    const picker = page.locator('[data-settings-picker]')
    if (await rail.isVisible()) {
      await page.locator('[data-settings-category=skills]').press('Home')
      await expect(page.locator('[data-settings-category=overview]')).toBeFocused()
      await page.locator('[data-settings-category=overview]').press('Enter')
    } else await category(page, 'overview')
    await expect(picker).toHaveValue('overview')
    await expect(persistence(page)).toBeHidden()
    const layout = page.locator('[data-settings-layout]')
    await page.setViewportSize({ width: 390, height: 760 })
    await expect(rail).toBeHidden()
    await expect(picker).toBeVisible()
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true)
    await expect(picker).toHaveValue('overview')
    const touchHeight = control => control.evaluate(element => element.getBoundingClientRect().height)
    expect(await touchHeight(page.getByLabel('配置编辑范围', { exact: true }))).toBeGreaterThanOrEqual(44)
    await category(page, 'workflows')
    expect(await touchHeight(page.getByLabel('目标工作区', { exact: true }))).toBeGreaterThanOrEqual(44)
    await category(page, 'skills')
    await expect(persistence(page)).toBeVisible()
    await category(page, 'overview')
    await expect.poll(() => layout.evaluate(node => {
      const navigation = node.querySelector('nav')
      return navigation.nextElementSibling.getBoundingClientRect().top >= navigation.getBoundingClientRect().bottom
        && node.scrollWidth <= node.clientWidth
    })).toBe(true)
    await page.setViewportSize({ width: 1440, height: 970 })
    await expect(page.locator('[data-settings-preset]')).toHaveText([
      '仅工作流', '轻量协作', '完整协作（推荐）', '自定义',
    ])
    const diff = page.locator('[data-settings-diff]')
    await preset(page, 'full').click()
    await expect(diff).toBeVisible()
    await expect(diff).toContainText(/协作/)
    await expect(save(page)).toBeDisabled()
    await category(page, 'skills')
    await persistence(page).selectOption('off')
    await category(page, 'overview')
    await preset(page, 'light').click()
    await expect(diff).toContainText(/裁决/)
    await page.locator('[data-settings-apply]').click()
    await scope(page, 'Project B')
    await category(page, 'skills')
    await expect(persistence(page)).toHaveValue('inherit')
    await scope(page, 'Consumption')
    await expect(persistence(page)).toHaveValue('off')
    expect((await command('policy')).revision).toBe(0)
    await page.setViewportSize({ width: 390, height: 760 })
    await expect(picker).toBeVisible()
    await apply(page, 1)
    const id = await scopeId(page, 'Consumption')
    const saved = await command('policy')
    expect(saved.extensionEnabled).toBe(false)
    expect(saved.workspaceOverrides[id]).toMatchObject({ workspace: { enabled: true }, pendingDecisions: { enabled: true },
      skills: { persistentUse: false } })
    expect(saved.workspaceOverrides[id].workspace).not.toHaveProperty('decisionOnly')
    expect(Object.keys(saved.workspaceOverrides)).toEqual([id])
    const reopened = await open('dark')
    await scope(reopened, 'Consumption')
    await expect(persistence(reopened)).toHaveValue('off')
    await persistence(reopened).selectOption('on')
    await reopened.getByRole('button', { name: '放弃未保存更改' }).click()
    await expect(persistence(reopened)).toHaveValue('off')
    expect(await command('policy')).toEqual(saved)
    await category(reopened, 'overview')
    await reopened.getByRole('button', { name: '恢复本工作区全部普通策略继承' }).click()
    await category(reopened, 'skills')
    await expect(persistence(reopened)).toHaveValue('inherit')
    await apply(reopened, 2)
    expect((await command('policy')).workspaceOverrides).toEqual({})
  })
})

test('T references are off by default and persist only for the chosen workspace after a cold start', async ({ boot }) => {
  const label = '向 Agent 提供 T 参考值'
  const card = page => page.getByRole('region', { name: 'Agent 上下文', exact: true })
  const checkbox = page => card(page).getByRole('checkbox', { name: label, exact: true })
  const settings = page => category(page, 'collaboration')
  let saved
  await boot({}, async ({ open, command }) => {
    const page = await open()
    await settings(page)
    await scope(page, '全局默认')
    await expect(card(page)).toContainText('T 参考值默认不注入')
    await expect(checkbox(page)).toHaveCount(0)
    await scope(page, 'Consumption')
    await expect(checkbox(page)).not.toBeChecked()
    const id = await scopeId(page, 'Consumption')
    await card(page).getByText(label, { exact: true }).click()
    await expect(checkbox(page)).toBeChecked()
    await expect(card(page)).toContainText('仅提供配置的参考值，不提供占位、进度或余量。')
    await scope(page, 'Project B')
    await expect(checkbox(page)).not.toBeChecked()
    expect((await command('policy')).workspaceOverrides).toEqual({})
    await scope(page, 'Consumption')
    await expect(checkbox(page)).toBeChecked()
    await apply(page, 1)
    saved = await command('policy')
    expect(saved).toEqual({ revision: 1, extensionEnabled: false, defaults: {},
      workspaceOverrides: { [id]: { windows: { injectT: true } } } })
  })
  await boot({}, async ({ open, command }) => {
    const page = await open('dark')
    await settings(page)
    await scope(page, 'Project B')
    await expect(checkbox(page)).not.toBeChecked()
    await scope(page, 'Consumption')
    await expect(checkbox(page)).toBeChecked()
    expect(await command('policy')).toEqual(saved)
    await card(page).getByText(label, { exact: true }).click()
    await apply(page, 2)
    const id = await scopeId(page, 'Consumption')
    expect(await command('policy')).toEqual({ revision: 2, extensionEnabled: false, defaults: {},
      workspaceOverrides: { [id]: { windows: { injectT: false } } } })
    const reopened = await open()
    await settings(reopened)
    await scope(reopened, 'Consumption')
    await expect(checkbox(reopened)).not.toBeChecked()
  })
})

test('recovery inherits per workspace, hides inactive preferences and rejects stale settings without enabling collaboration', async ({ boot }) => {
  const mode = page => page.getByLabel('回收模式', { exact: true })
  const preference = page => page.getByLabel('回收偏好', { exact: true })
  const card = page => page.getByRole('region', { name: 'Skill 上下文回收' })
  await boot({}, async ({ open, command }) => {
    const page = await open(), stale = await open('dark')
    await scope(page, '全局默认')
    await expect(mode(page)).toHaveValue('inherit')
    await expect(preference(page)).toHaveValue('inherit')
    await expect(card(page)).toContainText('已保存：智能回收（安全初始值） · 均衡（安全初始值）')
    await scope(stale, 'Project B')
    await preference(stale).selectOption('space')
    await mode(page).selectOption('smart')
    await preference(page).selectOption('cache')
    await scope(page, 'Consumption')
    await mode(page).selectOption('compression')
    await expect(preference(page)).toBeHidden()
    await expect(card(page)).toContainText('保存后：仅随压缩回收（工作区覆盖）')
    await apply(page, 1)
    const snapshot = await command('policy')
    expect(snapshot).toEqual({ revision: 1, extensionEnabled: false, defaults: { recovery: { mode: 'smart', preference: 'cache' } },
      workspaceOverrides: { [await scopeId(page, 'Consumption')]: { recovery: { mode: 'compression' } } } })
    await save(stale).click()
    await expect(preview(stale)).toContainText('草稿已保留')
    expect(await command('policy')).toEqual(snapshot)
    await scope(page, 'Project B')
    await expect(card(page)).toContainText('已保存：智能回收（全局默认） · 优先保缓存（全局默认）')
    await scope(page, '全局默认')
    await preference(page).selectOption('space')
    await persistence(page).selectOption('off')
    await apply(page, 2)
    await scope(page, 'Consumption')
    await expect(card(page)).toContainText('已保存：仅随压缩回收（工作区覆盖）')
    await mode(page).selectOption('inherit')
    await expect(preference(page)).toHaveValue('inherit')
    await apply(page, 3)
    expect((await command('policy')).workspaceOverrides).toEqual({})
  })
  await boot({}, async ({ open }) => {
    const page = await open('dark')
    for (const label of ['Consumption', 'Project B']) {
      await saved(page, label, 'inherit', '关 · 全局默认 · 禁止持久化')
      await expect(card(page)).toContainText('已保存：智能回收（全局默认） · 优先腾空间（全局默认）')
    }
    await checkLoader(page, false)
  })
})

test('persistence follows scope with collaboration off; two stale editors cannot replace the saved policy or cleanup status', async ({ boot }) => {
  await boot({}, async ({ open, command }) => {
    const page = await open()
    const editors = [await open('dark'), await open()]
    for (const editor of editors) {
      await scope(editor, editor === editors[0] ? 'Consumption' : 'Project B')
      await persistence(editor).selectOption('off')
      await expect(preview(editor)).toContainText('修订 0 · 共 1 项 · 有未保存更改')
    }
    await expect(page.getByRole('status', { name: '生效状态' })).toContainText('协作关闭')
    await saved(page, 'Project B', 'inherit', `开 · 安全初始值 · ${allowed}`)
    await persistence(page).selectOption('on')
    await scope(page, '全局默认')
    await persistence(page).selectOption('off')
    await scope(page, 'Consumption')
    await expect(persistence(page)).toHaveValue('inherit')
    await expect(page.getByText(/已保存策略：开 · 安全初始值.*保存后：关 · 全局默认 · 禁止持久化/)).toBeVisible()
    expect((await command('policy')).revision).toBe(0)
    await apply(page, 1)
    await expect(preview(page)).toContainText(cleared)
    const snapshot = await command('policy')
    expect(snapshot).toEqual({ revision: 1, extensionEnabled: false, defaults: { skills: { persistentUse: false } },
      workspaceOverrides: { [await scopeId(page, 'Project B')]: { skills: { persistentUse: true } } } })
    for (const editor of editors) {
      await save(editor).click()
      await expect(preview(editor)).toContainText('保存结果未确认')
      await expect(preview(editor)).toContainText('草稿已保留')
      await expect(persistence(editor)).toHaveValue('off')
      expect(await command('policy')).toEqual(snapshot)
      await editor.getByRole('button', { name: '重新读取协作配置（丢弃草稿）' }).click()
      await expect(preview(editor)).toContainText('修订 1 · 共 0 项 · 与已保存配置一致')
      await saved(editor, 'Consumption', 'inherit', '关 · 全局默认 · 禁止持久化')
      await saved(editor, 'Project B', 'on', `开 · 工作区覆盖 · ${allowed}`)
      await expect(editor.getByText(new RegExp(cleared))).toBeVisible()
    }
    await scope(page, '全局默认')
    await persistence(page).selectOption('on')
    await apply(page, 2)
    await saved(page, 'Consumption', 'inherit', `开 · 全局默认 · ${allowed}`)
    await saved(page, 'Project B', 'on', `开 · 工作区覆盖 · ${allowed}`)
    await persistence(page).selectOption('inherit')
    await expect(page.getByText(/已保存策略：开 · 工作区覆盖.*保存后：开 · 全局默认/)).toBeVisible()
    await apply(page, 3)
    expect((await command('policy')).workspaceOverrides).toEqual({})
    await scope(page, '全局默认')
    await persistence(page).selectOption('off')
    await apply(page, 4)
    await saved(page, 'Project B', 'inherit', '关 · 全局默认 · 禁止持久化')
  })
  await boot({}, async ({ open }) => {
    const page = await open('dark')
    await expect(preview(page)).toContainText('修订 4 · 共 0 项 · 与已保存配置一致')
    await saved(page, 'Project B', 'inherit', '关 · 全局默认 · 禁止持久化')
    await expect(page.getByText(new RegExp(cleared))).toBeVisible()
    await checkLoader(page, false)
  })
})

test('editing document access preserves hidden legacy keys without restoring management controls', async ({ boot }) => {
  let saved
  const access = async page => {
    await scope(page, 'Consumption')
    await category(page, 'collaboration')
    await settingsView(page, 'access')
    const panel = page.locator('section[aria-label=访问权限]')
    await expect(panel.getByRole('combobox')).toHaveCount(2)
    await expect(panel.getByLabel('访问权限：协作观测')).toHaveValue('inherit')
    return panel.getByLabel('访问权限：文档映射')
  }
  await boot({ legacyAccess: true }, async ({ open, command }) => {
    const page = await open()
    const field = await access(page)
    await field.selectOption('off')
    const id = await scopeId(page, 'Consumption')
    const before = await command('policy')
    expect(before).toEqual({ revision: 1, extensionEnabled: false, defaults: { tools: { history: false, delegate: true } },
      workspaceOverrides: { [id]: { tools: { controls: true, assign: false } } } })
    await apply(page, 2)
    saved = await command('policy')
    expect(saved).toEqual({ ...before, revision: 2,
      workspaceOverrides: { [id]: { tools: { controls: true, assign: false, window: false } } } })
  })
  await boot({}, async ({ open, command }) => {
    const field = await access(await open('dark'))
    await expect(field).toHaveValue('off')
    expect(await command('policy')).toEqual(saved)
  })
})
