import { join } from 'node:path'

export default {
  testDir: '../..',
  testMatch: ['skill-loader-settings.spec.mjs', 'delivery.spec.mjs', 'recommendation-policy.spec.mjs', 'authoring-session.spec.mjs'],
  outputDir: join(process.env.TMPDIR, 'results'),
  workers: 1, retries: 0, forbidOnly: true, timeout: 180000, reporter: 'list',
  use: { browserName: 'chromium', headless: true, launchOptions: { chromiumSandbox: true },
    locale: 'zh-CN', viewport: { width: 1440, height: 970 }, actionTimeout: 8000,
    screenshot: 'off', trace: 'off', video: 'off' },
}
