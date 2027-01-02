import assert from 'node:assert/strict'
import { dshVersion } from '../../../scripts/lib/release.mjs'

const originalHosts = [
  ['0.3.0-rc.4', ['0.16.0', '0.17.0', '0.18.0', '0.18.1', '0.19.0', '0.20.0', '0.21.0', '0.22.0']],
  ['0.4.0-alpha.1', ['0.23.0', '0.24.0', '0.25.0', '0.25.1']],
  ['0.4.0-alpha.2', ['0.26.0', '0.27.0', '0.27.1']],
  ['0.4.0-rc.1', ['0.28.0', '0.29.0', '0.29.1', '0.29.2', '0.30.0', '0.31.0', '0.32.0', '0.33.0', '0.34.0']],
  ['0.4.1-alpha.1', ['0.35.0', '0.36.0']],
  ['0.4.1-alpha.2', ['0.36.1', '0.37.0', '0.38.0']],
]

// 0.37.0 kept the operator bindings but retired personal reminders.
export const hasRoleReminders = version => ['0.34.0', '0.35.0', '0.36.0', '0.36.1'].includes(version)
export const hasUserBindings = version => hasRoleReminders(version) || ['0.37.0', '0.38.0'].includes(version)

// Only the original CLI may seed old state.
export const sameEngine = version => upgradeHost(version, 'seed') === dshVersion
export function upgradeHost(oldVersion, phase) {
  const source = originalHosts.find(([, versions]) => versions.includes(oldVersion))
  assert(source, `unknown release: ${oldVersion}`)
  if (['install', 'seed', 'disable'].includes(phase) || (oldVersion === '0.23.0' && phase === 'configure')) return source[0]
  assert(['upgrade', 'cold', 'reopen', 'refresh', 'install-disabled', 'verify-disabled'].includes(phase),
    `unknown phase: ${phase}`)
  return dshVersion
}
