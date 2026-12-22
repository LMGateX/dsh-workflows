import test from 'node:test'
import assert from 'node:assert/strict'

import { CATALOG, createMattPocockSkillProvider } from '../lib/index.js'
import { parsePolicyIntent, resolvePolicy } from '../lib/controls/policy.js'

const snapshot = (intent, revision = 1) => ({ revision, ...intent })
const code = value => ({ code: value })

test('policy intent carries explicit workspace and skills gates without inventing other leaves', () => {
  const parsed = parsePolicyIntent({ extensionEnabled: true, defaults: {
    workspace: { enabled: true }, skills: { enabled: false }, ticketProgress: { enabled: true },
  }, workspaceOverrides: { 'work-one': { workspace: { enabled: false }, skills: { enabled: true } } } })
  assert.deepEqual(parsed.defaults.workspace, { enabled: true })
  assert.deepEqual(parsed.defaults.skills, { enabled: false })
  assert.deepEqual(parsed.workspaceOverrides['work-one'], { workspace: { enabled: false }, skills: { enabled: true } })
  assert.throws(() => parsePolicyIntent({ extensionEnabled: true, defaults: { workspace: { enabled: 'yes' } }, workspaceOverrides: {} }), code('invalid-input'))
  assert.throws(() => parsePolicyIntent({ extensionEnabled: true, defaults: { workspace: { on: true } }, workspaceOverrides: {} }), code('invalid-input'))
  assert.throws(() => parsePolicyIntent({ extensionEnabled: true, defaults: { nope: { enabled: true } }, workspaceOverrides: {} }), code('invalid-input'))
})

test('recovery inherits per leaf without enabling persistent loading or collaboration', () => {
  const legacy = snapshot({ extensionEnabled: false, defaults: { skills: { persistentUse: false } }, workspaceOverrides: {} })
  const initial = resolvePolicy(legacy, 'A', true)
  assert.deepEqual(initial.recovery, { mode: 'smart', preference: 'balanced' })
  assert.equal(initial.sources['recovery.preference'], 'safe-initial')
  const saved = { ...legacy, defaults: { ...legacy.defaults, recovery: { mode: 'compression', preference: 'cache' } },
    workspaceOverrides: { A: { recovery: { mode: 'smart' } } } }
  const local = resolvePolicy(saved, 'A', true)
  assert.deepEqual(local.recovery, { mode: 'smart', preference: 'cache' })
  assert.equal(local.sources['recovery.preference'], 'global')
  assert.equal(local.sources['recovery.mode'], 'workspace')
  assert.equal(local.persistentUse.allowed, false)
  assert.equal(local.collaborationEnabled, false)
  assert.deepEqual(resolvePolicy(saved, 'B', true).recovery, { mode: 'compression', preference: 'cache' })
  for (const recovery of [null, { mode: 'cache' }, { preference: 'smart' }, { mode: undefined }, { enabled: true }]) {
    assert.throws(() => parsePolicyIntent({ extensionEnabled: false, defaults: { recovery }, workspaceOverrides: {} }), code('invalid-input'))
  }
})

test('persistent use inherits independently of collaboration and requires a verified, enabled workspace', () => {
  const legacy = snapshot({ extensionEnabled: false, defaults: {}, workspaceOverrides: {} })
  const inherited = resolvePolicy(legacy, 'A', true)
  assert.deepEqual(inherited.persistentUse, { requested: true, allowed: true, reason: null })
  assert.equal(inherited.sources['skills.persistentUse'], 'safe-initial')
  const saved = { ...legacy, defaults: { skills: { persistentUse: false } }, workspaceOverrides: {
    B: { skills: { persistentUse: true } }, C: { skills: { enabled: false, persistentUse: true } },
  } }
  const closed = resolvePolicy(saved, 'A', true)
  assert.equal(closed.skillsEnabled, true)
  assert.deepEqual(closed.persistentUse, { requested: false, allowed: false, reason: 'persistent-use-disabled' })
  assert.equal(closed.sources['skills.persistentUse'], 'global')
  const open = resolvePolicy(saved, 'B', true)
  assert.equal(open.sources['skills.persistentUse'], 'workspace')
  assert.equal(open.persistentUse.allowed, true)
  assert.equal(open.collaborationEnabled, false)
  assert.deepEqual(resolvePolicy(saved, 'B', false).persistentUse, { requested: true, allowed: false, reason: 'workspace-unverified' })
  assert.deepEqual(resolvePolicy(saved, 'C', true).persistentUse, { requested: true, allowed: false, reason: 'skills-disabled' })
  for (const persistentUse of [null, 'false', 0, undefined]) {
    assert.throws(() => parsePolicyIntent({ extensionEnabled: false, defaults: { skills: { persistentUse } }, workspaceOverrides: {} }), code('invalid-input'))
  }
})

test('persistent-use cleanup covers disabled scopes and rechecks effective reopen, not source-only changes', async () => {
  const { skillUseBlock, hasDisabledSkillUses, restoresSkillUses } = await import('../lib/controls/policy.js')
  const closed = snapshot({ extensionEnabled: false, defaults: { skills: { persistentUse: false } }, workspaceOverrides: {
    B: { skills: { persistentUse: true } }, C: { skills: { enabled: false } },
  } })
  assert.equal(hasDisabledSkillUses(closed), true)
  assert.equal(skillUseBlock(closed, null), 'persistent-use-disabled')
  assert.equal(skillUseBlock(closed, 'A'), 'persistent-use-disabled')
  assert.equal(skillUseBlock(closed, 'B'), null)
  assert.equal(skillUseBlock(closed, 'C'), 'skills-disabled')
  const open = snapshot({ extensionEnabled: false, defaults: {}, workspaceOverrides: {} })
  const pinned = { ...open, workspaceOverrides: { B: { skills: { persistentUse: true } } } }
  const local = { ...open, workspaceOverrides: { B: { skills: { persistentUse: false } } } }
  assert.equal(hasDisabledSkillUses(open), false)
  assert.equal(hasDisabledSkillUses(local), true)
  assert.equal(restoresSkillUses(open, closed), false)
  assert.equal(restoresSkillUses(closed, open), true, 'unlisted inheriting workspaces')
  assert.equal(restoresSkillUses(local, open), true, 'removed last denial')
  assert.equal(restoresSkillUses(pinned, open), false)
  assert.equal(restoresSkillUses({ ...closed, workspaceOverrides: {} }, closed), true, 'new local exception')
  assert.equal(restoresSkillUses(closed, { ...closed, workspaceOverrides: {} }), false, 'master reopened under a closed usage gate')
})

test('a workspace gate left unset stays closed while skills stay delivered', () => {
  const effective = resolvePolicy(snapshot({ extensionEnabled: true, defaults: { ticketProgress: { enabled: true } }, workspaceOverrides: {} }), 'work-one', true)
  assert.equal(effective.workspaceEnabled, false)
  assert.equal(effective.skillsEnabled, true)
  for (const feature of ['binding', 'lifecycle', 'windows', 'ticketProgress', 'pendingDecisions']) {
    assert.equal(effective.features[feature].reason, 'workspace-disabled')
    assert.equal(effective.features[feature].status, 'disabled')
  }
  assert.equal(effective.sources['workspace.enabled'], 'safe-initial')
  assert.equal(effective.sources['skills.enabled'], 'safe-initial')
})

test('collaboration requires Skills; sources still identify stored switch intent', () => {
  const saved = snapshot({ extensionEnabled: true, defaults: {
    workspace: { enabled: true }, skills: { enabled: false }, ticketProgress: { enabled: true },
  }, workspaceOverrides: { 'work-two': { skills: { enabled: true } } } })
  const silent = resolvePolicy(saved, 'work-one', true)
  const enabled = resolvePolicy(saved, 'work-two', true)
  assert.equal(silent.workspaceEnabled, true)
  assert.equal(silent.skillsEnabled, false)
  assert.equal(silent.collaborationEnabled, false)
  assert.equal(silent.features.ticketProgress.reason, 'skills-disabled')
  assert.equal(silent.sources['workspace.enabled'], 'global')
  assert.equal(silent.sources['skills.enabled'], 'global')
  assert.equal(enabled.collaborationEnabled, true)
  assert.equal(enabled.features.ticketProgress.status, 'configured')
  assert.equal(enabled.features.lifecycle.reason, 'feature-disabled')
  assert.equal(enabled.sources['skills.enabled'], 'workspace')
})

test('a workspace override closes only its own workspace and outranks the global gate', () => {
  const policy = snapshot({ extensionEnabled: true, defaults: {
    workspace: { enabled: true }, ticketProgress: { enabled: true },
  }, workspaceOverrides: { 'work-one': { workspace: { enabled: false } } } })
  const closed = resolvePolicy(policy, 'work-one', true)
  const open = resolvePolicy(policy, 'work-two', true)
  assert.equal(closed.workspaceEnabled, false)
  assert.equal(closed.features.ticketProgress.reason, 'workspace-disabled')
  assert.equal(closed.sources['workspace.enabled'], 'workspace')
  assert.equal(open.workspaceEnabled, true)
  assert.equal(open.features.ticketProgress.reason, null)
  assert.equal(open.sources['workspace.enabled'], 'global')
})

test('the global gate outranks every workspace gate and never silently enables a workspace', () => {
  const effective = resolvePolicy(snapshot({ extensionEnabled: false, defaults: {
    workspace: { enabled: true }, skills: { enabled: true }, ticketProgress: { enabled: true },
  }, workspaceOverrides: { 'work-one': { workspace: { enabled: true } } } }), 'work-one', true)
  assert.equal(effective.extensionEnabled, false)
  assert.equal(effective.workspaceEnabled, true)
  assert.equal(effective.features.ticketProgress.reason, 'extension-disabled')
  assert.equal(effective.skillsEnabled, true)
})

test('skill delivery follows its own workspace switch, independently of the collaboration gates', () => {
  const policy = snapshot({ extensionEnabled: false, defaults: { skills: { enabled: true } }, workspaceOverrides: {
    'work-one': { skills: { enabled: false } },
  } })
  assert.equal(resolvePolicy(policy, 'work-one', true).skillsEnabled, false)
  assert.equal(resolvePolicy(policy, 'work-two', true).skillsEnabled, true)
  assert.equal(resolvePolicy(policy, 'work-one', true).sources['skills.enabled'], 'workspace')
})

test('skill delivery requires a verified scope when a gate is supplied', async () => {
  const channel = Object.keys(CATALOG.channels)[0]
  const open = {}
  const delivered = createMattPocockSkillProvider(channel)
  assert.ok((await delivered.list({})).length > 0, 'bare corpus provider has no policy')
  const gated = createMattPocockSkillProvider(channel, { scopeAllowed: async scope => scope === open })
  assert.deepEqual(await gated.list({ cwd: '/work/open' }), [])
  assert.deepEqual(await gated.list({ scope: {}, cwd: '/work/open' }), [])
  assert.ok((await gated.list({ scope: open, cwd: '/other/worktree' })).length > 0)
})
