import assert from 'node:assert/strict'
import { readFileSync, realpathSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'

// Independent release pins: a stale candidate manifest must not select its own Host.
export const workflowsVersion = '0.38.0'
export const dshVersion = '0.4.1-alpha.2'

export function verifyCli(input, version = dshVersion) {
  assert(input && isAbsolute(input), `set an absolute @deepseek-ai/dsh CLI root for ${version}`)
  const root = realpathSync(input)
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  assert.equal(manifest.name, '@deepseek-ai/dsh', 'host root must contain the DSH CLI manifest')
  assert.equal(manifest.version, version, `expected DSH ${version} at ${root}`)
  return { root, manifest }
}
