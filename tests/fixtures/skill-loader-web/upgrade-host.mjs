import assert from 'node:assert/strict'
import { dshVersion } from '../../../scripts/lib/release.mjs'

const rc4 = ['0.16.0', '0.17.0', '0.18.0', '0.18.1', '0.19.0', '0.20.0', '0.21.0', '0.22.0']
const alpha1 = ['0.23.0', '0.24.0', '0.25.0', '0.25.1']

// Only the original engine may create state. All subsequent starts, including
// the one that first rejects the installed old bundle, use the target CLI.
export function upgradeHost(oldVersion, phase) {
  assert(rc4.includes(oldVersion) || alpha1.includes(oldVersion), `unknown release: ${oldVersion}`)
  if (['install', 'seed', 'disable'].includes(phase)) {
    return rc4.includes(oldVersion) ? '0.3.0-rc.4' : '0.4.0-alpha.1'
  }
  assert(['upgrade', 'cold', 'reopen', 'refresh', 'install-disabled', 'verify-disabled'].includes(phase),
    `unknown phase: ${phase}`)
  return dshVersion
}
