import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { isolatedWeb } from '../../../scripts/skill-loader-web.mjs'
import { archive } from './switch.mjs'

const runtime = createRequire(join(process.env.PLAYWRIGHT_BROWSERS_PATH, '../package.json'))
const { test: base, expect } = runtime('@playwright/test')
export { expect }
const worker = new URL('./browser-host.mjs', import.meta.url)
const title = 'DSH Workflows 工作流'
const button = (page, name) => page.getByRole('button', { name, exact: true })

// The plugin manager can give a wide viewport a narrow detail column.
export async function category(page, key) {
  const navigation = page.locator('[data-settings-nav]')
  const picker = navigation.locator('[data-settings-picker]')
  const target = navigation.locator(`[data-settings-category="${key}"]`)
  await expect(navigation).toBeVisible()
  if (await picker.isVisible()) await picker.selectOption(key)
  else await target.click()
  await expect(target).toHaveAttribute('aria-current', 'page')
  await expect(picker).toHaveValue(key)
  await expect(page.locator(`[data-settings-panel="${key}"]`)).toBeVisible()
}

export async function settingsView(page, key) {
  const target = page.locator(`[data-settings-panel]:not([hidden]) [data-settings-view="${key}"]`)
  await target.click()
  await expect(target).toHaveAttribute('aria-pressed', 'true')
  const panel = await target.getAttribute('aria-controls')
  await expect(page.locator(`[id="${panel}"]`)).toBeVisible()
}

// One private profile per case, one process per start, one browser context per editor.
export const test = base.extend({
  boot: async ({ browser }, use) => {
    expect(browser.version()).toBe('161.0.8219.4')
    const finalizers = []
    const scope = { after: f => finalizers.unshift(f) }
    try {
      const profile = await isolatedWeb(scope)
      await archive(scope, profile.home)
      const client = (await readFile(join(profile.home, 'package/lib/client.js'), 'utf8'))
        .replace(/^\/\/# source(?:Mapping)?URL=.*$/gm, '').trim()
      let install = join(profile.home, 'workflows.tgz')
      await use(async (options, visit) => {
        const { worker: entry = worker, ...input } = options
        await profile.http(entry, { install, ...input }, async ({ url, current }, command) => {
          install = undefined
          const contexts = [], errors = []
          async function open(colorScheme = 'light', session, locale = session?.locale ?? 'zh-CN', hasTouch = false) {
            const english = locale === 'en-US'
            const context = await browser.newContext({ colorScheme, locale, hasTouch })
            contexts.push(context)
            const page = await context.newPage()
            page.on('pageerror', error => errors.push(error.name))
            page.on('console', message => {
              if (message.type() === 'error' && /slot|workflows|uncaught/i.test(message.text())) errors.push('client error')
            })
            const scripts = []
            page.on('response', response => {
              const { pathname, search } = new URL(response.url())
              if (pathname === '/plugins/' && search.includes('@lmgatex/dsh-workflows/client.js')) scripts.push(response)
            })
            await page.goto(url).catch(() => { throw new Error('Web browser handoff failed') })
            await page.addLocatorHandler(page.getByText('预览版说明', { exact: true }), () => button(page, '继续').click())
            if (english) await page.addLocatorHandler(page.getByRole('heading', { name: 'Preview Notice', exact: true }), () => button(page, 'Continue').click(), { times: 1 })
            if (session === 'home') {
              await expect(page.locator('[data-row-key^="session:"][aria-selected=true]')).toBeVisible()
              return page
            }
            if (session) {
              const row = page.getByText(session.title, { exact: true }).first()
              await row.click()
              return page
            }
            await button(page, english ? 'Plugins' : '插件').click()
            if (options.removed) {
              // With no third-party bundles the Host omits the Installed section.
              await expect(page.locator('[data-mine-group="builtin"]').getByRole('heading', { name: english ? 'Built-in' : '内置', exact: true })).toBeVisible()
              await expect(page.getByText(title, { exact: true })).toHaveCount(0)
              expect(scripts).toHaveLength(0)
              return page
            }
            const installed = page.locator('[data-mine-group="installed"]')
            await expect(installed.getByRole('heading', { name: english ? 'Installed' : '已安装', exact: true })).toBeVisible()
            await installed.locator('[data-plugin-package="@lmgatex/dsh-workflows"]').getByRole('button', { name: english ? 'DSH Workflows' : title, exact: true }).click()
            await expect(page.locator('[data-settings-category=overview]')).toHaveAttribute('aria-current', 'page')
            await expect(page.locator('[data-settings-panel=overview]')).toBeVisible()
            await category(page, 'skills')
            await expect(page.getByLabel(english ? 'Allow persistent loading' : '允许持久化加载')).toBeVisible()
            await expect(page.locator('[data-client-sync-failure]')).toHaveCount(0)
            expect(scripts.length).toBeGreaterThan(0)
            expect((await scripts[0].text()).includes(client), 'served client matches the archive').toBe(true)
            await expect.poll(() => page.locator('body').evaluate(body => body.hasAttribute('data-ds-dark-theme')))
              .toBe(colorScheme === 'dark')
            // Both the plugin card and the native select must follow the active Host palette.
            for (const control of [page.getByRole('region', { name: english ? 'Skill loader' : 'Skill 加载器' }), page.getByLabel(english ? 'Allow persistent loading' : '允许持久化加载')]) {
              const palette = await control.evaluate(node => {
                const { color, backgroundColor } = getComputedStyle(node)
                const sum = rgb => rgb.match(/\d+/g).slice(0, 3).reduce((n, v) => n + Number(v), 0)
                return { lightText: sum(color) > sum(backgroundColor), overflow: node.scrollWidth > node.clientWidth }
              })
              expect(palette).toEqual({ lightText: colorScheme === 'dark', overflow: false })
            }
            return page
          }
          try {
            await visit({ open, current, command })
            expect(errors).toEqual([])
          } finally { await Promise.all(contexts.map(context => context.close())) }
        })
      })
    } finally { for (const cleanup of finalizers) await cleanup() }
  },
})
