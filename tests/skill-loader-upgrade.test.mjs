import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmod, copyFile, mkdir, readFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { webCases } from '../scripts/lib/web-cases.mjs'
import { promisify } from 'node:util'
import { hasRoleReminders, hasUserBindings, upgradeHost } from './fixtures/skill-loader-web/upgrade-host.mjs'
import { isolatedWeb } from '../scripts/skill-loader-web.mjs'
import { archive, archiveOptions } from './fixtures/skill-loader-web/switch.mjs'

export const { test, titles } = webCases(import.meta.url)

const run = promisify(execFile)
const worker = new URL('./fixtures/skill-loader-web/upgrade.mjs', import.meta.url)
const releases = [
  { version: '0.38.0', commit: '0f9ec7996e42d41055b3103dd43b4ad07986d017',
    sha256: '401454252478f62d8c105dc124264cd8a4e4f229e962c2e730086baa33149058' },
  { version: '0.37.0', commit: '038690bfd6f082b8f2fbee25c98624e42c09fa2b',
    sha256: '04059ad8d31e3de40739122240520acfc512fb8ea53c2f09600bcdeeddb97713' },
  { version: '0.36.1', commit: '582c218cb6bc52753f45fbdf942f8444d6c92603',
    sha256: '2f9ee184ccc930aec3e3a5f1d82e9e06f9cda5c3069b36ee844864148e4b7fb7' },
  { version: '0.36.0', commit: '6826eb0357f544770ccb47c3b9d79ebae8926763',
    sha256: '41dfb97c93be1d2bf2cd4451a8582a69eb380da6c74cc195fa226b0bee893187' },
  { version: '0.35.0', commit: '3a6b946064c377c12c4140051191518916a5b258',
    sha256: 'da0950414a843e12257483e4786e0db6c56d018d0c42212048d008ca3ef72d05' },
  { version: '0.34.0', commit: '300bfc7a85ef4408a225bb1ff80e4ecf7a5d22e9',
    sha256: '0771d1615f42f0fec53e1a18ac7d0bb8bf0e9a237ff3151f6f5cfd43b0ce8b9f' },
  { version: '0.33.0', commit: '5327bbe32d0ed6f11896b6a6c30ee0e16e89ef5a',
    sha256: 'dd001da92377a72a0e39ee532b33258dca38c97fdf4a3715fc2f0f86d38ee5d8' },
  { version: '0.32.0', commit: '5a1c143e91320cdcf1e3f61c38a4fd9ae4cee8e2',
    sha256: '8e29b4894723b8c18cc94ae6f0837f82ba92c2cfa3b5f02f2a855ae4092eb7f5' },
  { version: '0.31.0', commit: '5344a926a30dcc7a87c40eb651d4d54fcb619dad',
    sha256: 'e0599408489edb12d7fa43e53382ae58f07938d2b29c1fe514abd1b116a4f036' },
  { version: '0.30.0', commit: '0b27d5ffda967f4f61d380289f1a62ce42eec648',
    sha256: '69863d9fd1a259a42f0545d6e2e5a048eb86e2ec8ff65ad00fffaa5ad89d0d09' },
  { version: '0.29.2', commit: '048388dbedb6c8aec3a96ae39597f9794435e71d',
    sha256: '5621b1bcec44cb5305673de2b1d87298fe656c8fa59bbf5eb18d1a20c8e983a4' },
  { version: '0.29.1', commit: 'a6b34cad8161a6c0375ec97147b493777a0d921d',
    sha256: 'be65a8526b4bec3468ce57fa39df1304e1286a79ef5fedbd31e840a305452f55' },
  { version: '0.29.0', commit: 'bd9ce71e659789d207c93890c3b2b7148fd96e43',
    sha256: 'ab81d678d4df26bfb159a50c49d3562d0eada9588cb18649e5f7a2ebe455bace' },
  { version: '0.28.0', commit: '33bb84bc1bf7ea94516f5c257b1ef74ec7e1417a',
    sha256: '2144e4264eb3a639bd98a13d2d746fb8886e5eb6d63f330a2d7f0b0d306daa18' },
  { version: '0.27.1', commit: '074fb8902d15fbb399efce16fb48e4914422b201',
    sha256: 'cf5bf2d851c53ff6c72baa68b3b7bc1d4b57e44f717fb856354504f6e94b5d90' },
  { version: '0.27.0', commit: 'c79259872139a43c97164fbc803e3f1e276f04e6',
    sha256: '45bc0fb3e8fc295b5b9bc41e9d424f74b3e80101ffe3eafa91b99fb05f477eaa' },
  { version: '0.26.0', commit: '8732541e13729ec65a96909d467f3028f251f314',
    sha256: '16949a7dd12cc942d6acd79fe2eae5102ea5f225ca239bf28388edd4ad327524' },
  { version: '0.25.1', commit: 'd0c67296c716ce60fb9e179ab0464741fc8fb6f8',
    sha256: 'b75cc92e01b82f0b62734004473851204613e01f38a715954a522b05e043a7b6' },
  { version: '0.25.0', commit: '7dcf1a991258b6e9f4c5922f5f4b9c386558da83',
    sha256: '0a264e6604eddaf68f3c19f880dd95bbb112f9defe8aefcb31ef302a966aa1f7' },
  { version: '0.24.0', commit: '4b25fdeac61328c5a07ead40f18f11a888457ade',
    sha256: 'f79a3b22d4b8d46139025e975dfea521d2a18a5793e8eacb66b2e91b1d83385e' },
  { version: '0.22.0', commit: 'c0eb046e6c48cba399494e232cf03023b25ae22e',
    sha256: '6aeecaa8bbb027fbba2f98c36ca3ad1b28ff4d2d8c1694824256616ef46e04c9' },
  { version: '0.21.0', commit: '3cce45082a0d3ed99534418fb2caa06bfcfd7284',
    sha256: '3a82389cc342a57f9bafe08b7d2d69e2cbdbb8c5916b7e1a1862844856da38b5' },
  { version: '0.20.0', commit: '4883fca1fb2453819782d404a8927b7d398c012b',
    sha256: '6118f1842de9e9f03c9ae1f4af70fd99790751a79c5f156abd99598c5e03ff89' },
  { version: '0.19.0', commit: 'fd9a3ade1bd85d5d9db03a955e827dbf1e451c75',
    sha256: '03415e879c8eb6a3e6ae8b076487e3ae76a37b607362221b5421094734847a8a' },
  { version: '0.16.0', commit: 'e6ee6f52ea7cfb8df244b739bcbd15da64a7c91f',
    sha256: '8a3981ebb369384355789672f0734da044ea671c34f380f5f6f1d2a8bd040987' },
  { version: '0.17.0', commit: '40bd3a5841ab40ef62ea251e64922ddd0269b150',
    sha256: 'c127f5775d53013db8c3ec9550805ed4090b35b4ffb7aca0e2f40d56c39de4a4' },
  { version: '0.18.0', commit: '002f0abdef950be7af8badcc288ad7528ce3da31',
    sha256: '68daac32a722ce01c992309ecf1e85e2f03395d1b65b04428c0471d272fef482' },
  { version: '0.18.1', commit: '43c6db7eb10d9662445249829e61cd40990f2d75',
    sha256: '9e0ac677c9dab46638d810270a40cf77197da302b72a70ecace4b12cfc1d5e30' },
]

// Exercise each distinct data/CLI transition by default. Keep the full historical
// matrix selectable for investigations and changes to legacy decoding.
const matrix = process.env.DSH_UPGRADE_MATRIX ?? 'representative'
assert(['representative', 'all'].includes(matrix), 'unknown DSH_UPGRADE_MATRIX')
const all = matrix === 'all'
const representative = new Set(['0.16.0', '0.17.0', '0.18.1', '0.19.0', '0.20.0', '0.22.0', '0.25.1', '0.27.1', '0.29.2', '0.30.0', '0.31.0', '0.32.0', '0.33.0', '0.34.0', '0.35.0', '0.36.0', '0.36.1', '0.37.0', '0.38.0'])
const mapped = version => hasUserBindings(version) || ['0.30.0', '0.31.0', '0.32.0', '0.33.0'].includes(version)

for (const { version, commit, sha256 } of releases) {
  if (!all && !representative.has(version)) continue
  const userBound = hasUserBindings(version)
  const delivery = !userBound && version !== '0.16.0' ? ', retained responsibility evidence and inbox' : ''
  const evidence = mapped(version) ? 'single-document decisions' : 'read-only legacy evidence'
  const identity = userBound ? 'user bindings, inbox'
    : version === '0.33.0' ? 'document identity, configuration history'
    : version === '0.32.0' ? 'historical identity, interrupted cleanup' : 'historical identity'
  const retired = hasRoleReminders(version) ? ' or replaying old reminders' : ''
  test(`Web upgrades ${version} directly to 0.38.1 and restores the native reader, use, ${identity} and ${evidence}${delivery} without reviving old access${retired}`,
    archiveOptions, t => upgrade(t, version, commit, sha256))
}

test('Web can install the new archive without re-enabling a disabled 0.18.1 bundle', archiveOptions, async t => {
  const { version, commit, sha256 } = releases.find(entry => entry.version === '0.18.1')
  await upgrade(t, version, commit, sha256, true)
})

for (const prior of ['0.26.0', '0.27.0', '0.27.1', '0.28.0', '0.29.0', '0.29.1', '0.29.2', '0.30.0', '0.31.0', '0.32.0', '0.33.0', '0.34.0', '0.35.0', '0.36.0', '0.36.1', '0.37.0', '0.38.0']) {
  if (!all && !['0.27.1', '0.29.2', '0.31.0', '0.32.0', '0.33.0', '0.34.0', '0.35.0', '0.36.0', '0.36.1', '0.37.0', '0.38.0'].includes(prior)) continue
  test(`a disabled ${prior} installation stays disabled after upgrading Workflows`, archiveOptions, async t => {
    const { version, commit, sha256 } = releases.find(entry => entry.version === prior)
    await upgrade(t, version, commit, sha256, true)
  })
}

// Read after the stock HTTP worker has exited. S knowledge may legitimately change
// on startup; instrument rows, binding evidence and lease receipts may not.
async function persistedEvidence(home, saved, oldVersion, disabled) {
  const id = saved.state.instance.instrumentInstanceId
  async function table(name) {
    const bytes = await readFile(join(home, '.dsh', 'storages', `workflows_${name}.json`))
    return JSON.parse(bytes).tables.records
  }
  async function read(name) {
    const row = (await table(name))[id]
    assert.equal(row.instrumentInstanceId, id)
    return row
  }
  if (saved.cleanup) {
    const { id: cleanupId, request, historyIds } = saved.cleanup
    const digest = createHash('sha256').update(cleanupId).digest('hex')
    const { state: journal } = await table('cleanup_' + digest.slice(0, 48))
    const { state: history } = await table('history_' + digest.slice(0, 56))
    const source = (await table('instruments'))[cleanupId]
    assert.equal(journal.rows.length, 1)
    const [plan] = journal.rows
    assert.equal(plan.operationId, request.request.operationId)
    assert.deepEqual(plan.historyIds, [historyIds[0]])
    assert.equal(plan.derivedDone, false)
    assert.equal(plan.result, null)
    assert.equal(history.actions.filter(row => row.cleanupBatchId).length, 1)
    assert.doesNotMatch(JSON.stringify(history), /retire-this-copy/)
    assert.match(JSON.stringify(source), /current-copy/)
    assert.equal(JSON.stringify(source).includes('retire-this-copy'), true)
  }
  const userBound = hasUserBindings(oldVersion)
  const legacyDocumentAssignments = oldVersion === '0.33.0'
  const instruments = legacyDocumentAssignments || userBound ? null : await read('instruments')
  const assignments = userBound ? null : (await table('runtime_bindings')).state.assignments
  // Preserve the raw grant even though it no longer confers effective access.
  const target = { sessionId: saved.child, parentSessionId: saved.session, instrumentInstanceId: id }
  if (legacyDocumentAssignments) {
    assert.match(assignments[0].taskSources[0], /^[a-f0-9]{64}$/)
    assert.deepEqual(assignments, [{ ...target, workflowId: 'flow', ticketIds: ['legacy'], taskSources: [assignments[0].taskSources[0]] }])
  } else if (!userBound) assert.deepEqual(assignments, [{ ...target, workflowId: 'upgrade', ticketIds: ['review-item'] }])
  const evidence = { instruments, assignments }
  if (oldVersion !== '0.16.0') {
    const inbox = await table('delivery')
    const entries = Object.values(inbox).filter(row => row.identity.instrumentInstanceId === id)
    assert.equal(entries.length, 1)
    const { links } = entries[0].responsibility
    if (userBound) {
      assert.deepEqual(links, [])
      if (hasRoleReminders(oldVersion)) {
        // Retiring the tool must not delete or repurpose the archived selection.
        evidence.roles = await table('role_context')
        assert.deepEqual(Object.values(evidence.roles).map(row => row.selected?.skill), ['review'])
      }
      if (disabled) {
        // No live reader in this branch: compare both inbox grants and the use journal on disk.
        evidence.inbox = inbox
        evidence.uses = await table('skill_uses')
        assert.ok(Object.values(evidence.uses).some(row => row.changes.some(change => change.use?.useId === saved.selected.useId)))
      }
    } else {
      assert.equal(links.length, 1)
      assert.equal(links[0].memberRef, saved.delivery.before.link.memberRef)
      assert.equal(links[0].reports.length, saved.delivery.before.exceptions.length)
      if (legacyDocumentAssignments) assert.equal(links[0].taskSource, assignments[0].taskSources[0])
    }
    evidence.links = links
  }
  if (mapped(oldVersion)) {
    if (legacyDocumentAssignments) {
      const { state: grants } = await table('policy_grants')
      assert.deepEqual(grants, saved.history.grants)
      const digest = createHash('sha256').update(id).digest('hex')
      const { state: history } = await table('history_' + digest.slice(0, 56))
      assert.deepEqual(history.rows.filter(row => row.kind === 'configuration'), saved.history.rows)
      assert.deepEqual(history.contexts, [{ kind: 'configuration', recordId: saved.history.rows[1].recordId, included: false }])
      Object.assign(evidence, { grants, history })
    } else if (!userBound) assert.deepEqual(instruments.events.map(event => event.command.action), ['put-workflow', 'put-task-reference'])
    const key = createHash('sha256').update(saved.state.instance.controlWorkspaceId).digest('hex')
    const { state } = await table('decision_map_' + key.slice(0, 40))
    assert.equal(state.key, key)
    assert.deepEqual(state.sessions.map(s => s.receipts.map(r => r.operationId)), [['bind-question']])
    assert.deepEqual(state.barriers.map(b => b.revision), [7])
    const source = await readFile(join(home, 'project', 'questions.yaml'), 'utf8')
    assert.equal(state.barriers[0].hash, createHash('sha256').update(source).digest('hex'))
    Object.assign(evidence, { state, source })
    if (oldVersion === '0.30.0') return evidence
    const delivery = (await table('delivery_workspace_' + key.slice(0, 40))).state
    assert.equal(delivery.key, key)
    const control = oldVersion === '0.37.0'
    if (control) {
      assert.ok(saved.control && saved.control !== saved.session)
      evidence.control = await readFile(join(home, 'project', 'control.yaml'))
    }
    assert.deepEqual(delivery.sessions.map(s => s.receipts.map(r => r.operationId)),
      control ? [['bind'], ['bind-control']] : [['bind']])
    assert.deepEqual(delivery.barriers.map(b => b.revision), control ? [1, 1] : [1])
    const original = await readFile(join(home, 'project', '.agents/worktrees/integration/plans/B07/delivery.md'))
    return { ...evidence, delivery, original }
  }
  assert.deepEqual(instruments.events.map(event => event.command.action),
    ['put-workflow', 'put-task-reference', 'put-decision'])
  assert.equal(instruments.events[2].command.value.question, saved.state.decision.value.question)
  const windows = await read('windows')
  assert.equal(windows.tickets.length, 1)
  assert.equal(windows.tickets[0].generation, 2)
  assert.equal(windows.tickets[0].held, true)
  const receipts = windows.operations.filter(op => op.kind === 'ticket')
  assert.deepEqual(receipts.map(op => op.operationId), ['hold', 'release', 'next'])
  return { ...evidence, tickets: windows.tickets, receipts }
}

// Alpha.1 may only apply the original bundle on startup. install() has already
// checked the on-disk version; the next process must actually load it to seed state.
function checkOriginalInstall(version, result) {
  if (upgradeHost(version, 'install') === '0.4.0-alpha.1' && result.application === 'restart-required') {
    assert.equal(result.restartReason, 'no-hmr')
    assert.equal(result.changed, true)
    return
  }
  assert.equal(result.application, 'applied')
}

async function upgrade(t, oldVersion, commit, sha256, disabled = false) {
  const { home, http } = await isolatedWeb(t)
  const target = await archive(t, home)
  assert.equal(JSON.parse(await readFile(join(target, 'package.json'), 'utf8')).version, '0.38.1')
  const source = join(home, 'old')
  const snapshot = join(home, 'old.tar')
  await mkdir(source)
  const { stdout } = await run('git', ['rev-parse', `v${oldVersion}^{commit}`])
  assert.equal(stdout.trim(), commit)
  await run('git', ['archive', '--output', snapshot, commit])
  await run('tar', ['-xf', snapshot, '-C', source])
  await run('pnpm', ['--dir', source, 'pack', '--json', '--skip-manifest-obfuscation', '--pack-destination', home])
  const file = join(home, `lmgatex-dsh-workflows-${oldVersion}.tgz`)
  await chmod(file, 0o444)
  const check = async () => assert.equal(createHash('sha256').update(await readFile(file)).digest('hex'), sha256)
  await check()
  const cold = (phase, saved) => http(worker, { oldVersion, phase, saved }, result => result, upgradeHost(oldVersion, phase))
  const installed = await cold('install')
  checkOriginalInstall(oldVersion, installed)
  const saved = await cold('seed')
  const readEvidence = () => persistedEvidence(home, saved, oldVersion, disabled)
  const original = await readEvidence()
  const preserved = async () => assert.deepEqual(await readEvidence(), original)
  if (disabled) {
    const stopped = await cold('disable')
    assert.ok(['applied', 'restart-required'].includes(stopped.application))
    const updated = await cold('install-disabled')
    assert.ok(['applied', 'restart-required'].includes(updated.application))
    assert.deepEqual(await cold('verify-disabled'), { disabled: true })
    await preserved()
    await check()
    return
  }
  const updated = await cold('upgrade')
  await preserved()
  t.diagnostic(JSON.stringify(updated))
  assert.equal(updated.changed, true)
  assert.ok(['applied', 'restart-required'].includes(updated.application))
  assert.ok(saved.child && saved.child !== saved.session)
  assert.deepEqual(await cold('cold', saved), { restored: true })
  await preserved()
  assert.deepEqual(await cold('reopen', saved), { restored: true })
  await preserved()
  await check()
}

test('Web refreshes 0.23.0 active uses without replaying old reminders on the first cold Standard and hot PTC requests', archiveOptions, async t => {
  const { home, http } = await isolatedWeb(t)
  await archive(t, home)
  const previous = process.env.DSH_WORKFLOWS_023_TARBALL
  assert.ok(previous && isAbsolute(previous), 'set DSH_WORKFLOWS_023_TARBALL to the published archive')
  const file = join(home, 'previous.tgz')
  await copyFile(previous, file)
  assert.equal(createHash('sha256').update(await readFile(file)).digest('hex'),
    '152818a50d275276c989b86635d2489899fd0a564f86d3f9738eb4a214325c14')
  const refresh = new URL('./fixtures/skill-loader-web/upgrade-refresh.mjs', import.meta.url)
  const cold = (phase, saved) => http(refresh, { phase, saved }, result => result, upgradeHost('0.23.0', phase))
  checkOriginalInstall('0.23.0', await cold('install'))
  const saved = await cold('seed', await cold('configure'))
  const updated = await cold('upgrade')
  t.diagnostic(JSON.stringify(updated))
  assert.equal(updated.changed, true)
  assert.ok(['applied', 'restart-required'].includes(updated.application))
  assert.deepEqual(await cold('refresh', saved), { restored: true })
})
