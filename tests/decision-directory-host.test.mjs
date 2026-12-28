import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { link, mkdir, mkdtemp, rename, rm, symlink, writeFile } from 'node:fs/promises'
import fs from 'node:fs'
import files from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { loadSDK, mountedFixture, operator, policy, signal } from './fixtures/runtime-host.mjs'

const local = { skip: !process.env.DSH_CONTROLS_HOST_ROOT && 'requires the real SDK filesystem' }
const source = 'docs/decisions'
const collection = { id: 'project', branch: 'main', layout: 'monthly', prefix: 'DEC', extension: 'yaml' }
const mapping = { workflowId: 'flow', source, collection, rows: 'decisions', revision: 'revision', fields: {} }
const member = '2026-12/DEC-20261228-0001.yaml'

async function directory(t) {
  const { default: LocalFs } = await loadSDK('@deepseek-ai/dsh-fs-local')
  const root = await mkdtemp(join(tmpdir(), 'decision-directory-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' })
  git('init', '-b', 'main')
  const permission = { mode: 'workspace-write', workspaceRoot: root }
  const f = await mountedFixture(t, { workspacePath: root, async configureBeforeMount({ ctx }) {
    await ctx.plugin(LocalFs, { cwd: root, diffBasisMaxBytes: 10485760 })
    ctx.provide('sandboxPolicy', { resolve: () => ({ ...permission }) })
  } })
  await f.saveEnabledFixturePolicy(policy())
  const { ports } = f.mounted
  const { instances } = await ports.controlsStorage.read()
  const instance = instances.find(row => row.ownerSessionId === 'root')
  assert.ok(instance)
  const read = (previous, spec = mapping, control = signal()) => ports.readDecisionDirectory(instance, spec, control, previous)
  const dir = join(root, source)
  await mkdir(join(dir, '2026-12'), { recursive: true })
  return { ...f, root, dir, git, read, permission, ports, instance }
}

test('the authorized working copy yields a complete layout-specific manifest, not file contents', local, async t => {
  const { read, root, dir } = await directory(t)
  assert.deepEqual((await read()).files, [])
  await writeFile(join(dir, member), 'uncommitted')
  await mkdir(join(root, 'docs/flat'))
  await writeFile(join(root, 'docs/flat/QA-20261228-0002.yml'), 'uncommitted')
  const cut = await read()
  assert.equal(cut.root, root)
  assert.deepEqual(cut.files, [member])
  assert.equal('changed' in cut, false)
  assert.ok(cut.identity && cut.token && await cut.verify(signal()))
  const flat = await read(cut.token, { ...mapping, source: 'docs/flat', collection: { ...collection, layout: 'flat', prefix: 'QA', extension: 'yml' } })
  assert.deepEqual(flat.files, ['QA-20261228-0002.yml'])
  assert.notEqual(flat.token, cut.token)
})

test('branch and physical root must still match, including an unborn checkout and replaced directory', local, async t => {
  const { root, read, git, dir } = await directory(t)
  const first = await read()
  git('symbolic-ref', 'HEAD', 'refs/heads/lead/current')
  assert.equal(await first.verify(signal()), false)
  await assert.rejects(read(first.token))
  const branch = { ...mapping, collection: { ...collection, branch: 'lead/current' } }
  const second = await read(undefined, branch)
  await rename(dir, dir + '-retired')
  await mkdir(dir)
  assert.equal(await second.verify(signal()), false)
  assert.notEqual((await read(second.token, branch)).identity, second.identity)
  await writeFile(join(root, '.git', 'HEAD'), 'a'.repeat(40) + '\n')
  await assert.rejects(read(undefined, branch))
})

test('a linked authority uses its own symbolic branch and both sides of the worktree registration', local, async t => {
  const { root, git, read } = await directory(t)
  const path = '.agents/worktrees/authority'
  git('worktree', 'add', '--orphan', '-b', 'lead/docs', path)
  const linked = { ...mapping, source: path + '/' + source, collection: { ...collection, branch: 'lead/docs' } }
  const dir = join(root, linked.source)
  await mkdir(join(dir, '2026-12'), { recursive: true })
  await writeFile(join(dir, member), 'working copy')
  const cut = await read(undefined, linked)
  assert.deepEqual(cut.files, [member])
  assert.deepEqual((await read()).files, [])
  await assert.rejects(read(undefined, { ...linked, collection }))
  await writeFile(join(root, '.git/worktrees/authority/gitdir'), root + '/.git')
  assert.equal(await cut.verify(signal()), false)
  await assert.rejects(read(cut.token, linked))
})

test('an unregistered nested repository cannot impersonate the workspace branch', local, async t => {
  const { git, read } = await directory(t)
  const cut = await read()
  git('init', '-b', 'main', 'docs')
  assert.equal(await cut.verify(signal()), false)
  await assert.rejects(read(cut.token))
})

test('matching links and non-files invalidate the whole cut, and permission is checked before reuse', local, async t => {
  const { root, dir, read, permission, ports, instance } = await directory(t)
  const cut = await read()
  permission.workspaceRoot = dir
  assert.equal(await cut.verify(signal()), false)
  await assert.rejects(read(cut.token))
  permission.workspaceRoot = root
  await assert.rejects(ports.readDecisionDirectory({ ...instance, instrumentInstanceId: 'other' }, mapping, signal()))
  await assert.rejects(read(undefined, { ...mapping, source: 'docs/../docs/decisions' }))
  await mkdir(join(dir, member))
  await assert.rejects(read())
  await rm(join(dir, member), { recursive: true })
  await symlink(join(root, '.git/HEAD'), join(dir, member))
  await assert.rejects(read())
  await symlink(join(dir, '2026-12'), join(dir, '2026-11'))
  await rm(join(dir, member))
  await assert.rejects(read())
  await rename(dir, dir + '-other')
  await symlink(dir + '-other', dir)
  await assert.rejects(read())
})

test('hot readers share a cut and receive only coalesced edits, including removals', local, async t => {
  const { dir, read } = await directory(t)
  await writeFile(join(dir, member), 'first')
  const [first, peer] = await Promise.all([read(), read()])
  assert.equal(first.token, peer.token)
  const hot = await read(first.token)
  assert.deepEqual(hot.changed, [])
  assert.equal('files' in hot, false)
  assert.equal(hot.token, first.token)
  await writeFile(join(dir, member), 'other')
  await writeFile(join(dir, member), 'third')
  const added = '2026-12/DEC-20261228-0002.yaml'
  await writeFile(join(dir, added), 'new')
  assert.equal(await first.verify(signal()), false)
  const delta = await read(first.token)
  assert.notEqual(delta.token, first.token)
  assert.deepEqual(delta.changed, [member, added])
  assert.equal(await delta.verify(signal()), true)
  assert.deepEqual((await read(peer.token)).changed, [member, added])
  await rm(join(dir, member))
  assert.deepEqual((await read(delta.token)).changed, [member])
  assert.deepEqual((await read('foreign')).files, [added])
  assert.deepEqual((await read()).files, [added])
})

test('stopping an instance retires its cuts, including in-flight work; policy OFF does not revive on re-enable', local, async t => {
  const { read, runtime, ports, instance, saveEnabledFixturePolicy } = await directory(t)
  const first = await read()
  const inflight = read(first.token)
  ports.stopDecisionDirectory(instance)
  await assert.rejects(inflight)
  assert.equal(await first.verify(signal()), false)
  const next = await read(first.token)
  assert.deepEqual(next.files, [])
  assert.notEqual(next.token, first.token)
  await runtime.savePolicy(operator, { ...policy(), extensionEnabled: false }, 1, signal())
  await assert.rejects(read(next.token))
  await saveEnabledFixturePolicy(policy(), 2)
  assert.equal(await next.verify(signal()), false)
  assert.deepEqual((await read(next.token)).files, [])
})

test('a new month forces full coverage; a nested checkout within a month or a changed link cannot pass', local, async t => {
  const { read, dir, git } = await directory(t)
  const empty = await read()
  await mkdir(join(dir, '2027-01'))
  const january = '2027-01/DEC-20270101-0001.yaml'
  await writeFile(join(dir, january), 'january')
  assert.equal(await empty.verify(signal()), false)
  const first = await read(empty.token)
  assert.deepEqual(first.files, [january])
  await symlink(join(dir, january), join(dir, member))
  await assert.rejects(read(first.token))
  await rm(join(dir, member))
  const next = await read()
  git('init', '-b', 'main', source + '/2027-01')
  assert.equal(await next.verify(signal()), false)
  await assert.rejects(read(next.token))
})

// Count external filesystem work, not calls to plugin internals. All directory
// reads and subscriptions still reach the actual local filesystem.
function observeFilesystem(t) {
  const listing = t.mock.method(files, 'opendir')
  const watching = t.mock.method(fs, 'watch')
  syncBuiltinESMExports()
  t.after(() => { listing.mock.restore(); watching.mock.restore(); syncBuiltinESMExports() })
  return { listing, watching }
}

test('a disconnected watcher invalidates the cut before subsequent reuse', local, async t => {
  const { read, dir } = await directory(t)
  const { watching } = observeFilesystem(t)
  const cut = await read()
  const watcher = watching.mock.calls.find(call => call.arguments[0] === join(dir, '2026-12')).result
  await new Promise(resolve => { watcher.once('close', resolve); watcher.close() })
  await writeFile(join(dir, member), 'not watched')
  assert.equal(await cut.verify(signal()), false)
  assert.deepEqual((await read(cut.token)).files, [member])
})

test('ten thousand names: one concurrent census, zero hot rescans and bounded reconciliation despite repeated use', local, async t => {
  const { dir, read } = await directory(t)
  const expected = []
  for (const day of ['27', '28']) for (let n = 1; n <= 5000; n++) {
    const name = `2026-12/DEC-202612${day}-${String(n).padStart(4, '0')}.yaml`
    fs.writeFileSync(join(dir, name), '')
    expected.push(name)
  }
  const { listing, watching } = observeFilesystem(t)
  // Count only member metadata: branch and root proofs still run on hot reads.
  let probes = 0
  const stat = files.lstat
  files.lstat = (name, ...args) => {
    if (String(name).endsWith('.yaml')) probes++
    return stat(name, ...args)
  }
  syncBuiltinESMExports()
  t.after(() => { files.lstat = stat; syncBuiltinESMExports() })
  let clock = performance.now()
  t.mock.method(performance, 'now', () => clock)
  const [first, peer] = await Promise.all([read(), read()])
  assert.deepEqual(first.files, expected)
  assert.equal(first.token, peer.token)
  assert.equal(watching.mock.callCount(), 2)
  assert.equal(listing.mock.callCount(), 2)
  assert.ok(probes >= expected.length)
  const cold = probes
  for (let i = 0; i < 4; i++) {
    clock += 60_000
    const hot = await read(first.token)
    assert.deepEqual(hot.changed, [])
    assert.equal(await hot.verify(signal()), true)
  }
  assert.equal(probes, cold)
  await writeFile(join(dir, member), 'one edit')
  const delta = await read(first.token)
  assert.deepEqual(delta.changed, [member])
  assert.equal(listing.mock.callCount(), 2)
  assert.ok(probes > cold && probes <= cold + 3, `single member used ${probes - cold} probes`)
  clock += 60_001
  const renewed = await read(delta.token)
  assert.deepEqual(renewed.files, expected)
  assert.notEqual(renewed.token, delta.token)
  assert.equal(listing.mock.callCount(), 4)
})

test('an owner moved to another workspace cannot keep reading the old retained instance', local, async t => {
  const { ctx, read, root } = await directory(t)
  const cut = await read()
  ctx.workspaceRegistry.get('W').sessionIds.splice(0)
  ctx.workspaceRegistry.add({ id: 'another', path: root, sessionIds: ['root'] })
  assert.equal(ctx.workspaceRegistry.resolveBySession('root').id, 'another')
  assert.equal(await cut.verify(signal()), false)
  await assert.rejects(read(cut.token))
})

test('an aborted verification or a read that loses its local filesystem cannot publish a valid cut', local, async t => {
  const { ctx, read, mounted } = await directory(t)
  const before = await read()
  assert.equal(await before.verify(AbortSignal.abort()), false)
  await assert.rejects(read(before.token, mapping, AbortSignal.abort()))
  const provider = ctx.get('fs')
  const localPath = t.mock.method(provider, 'processPathFromHostPath', () => undefined)
  try {
    assert.equal(await before.verify(signal()), false)
    await assert.rejects(read(before.token))
  } finally { localPath.mock.restore() }
  const after = await read()
  await mounted.dispose()
  assert.equal(await after.verify(signal()), false)
  await assert.rejects(read(after.token))
})

test('an explicit census never accepts a simultaneous hot read as a substitute', local, async t => {
  const { read } = await directory(t)
  const first = await read()
  const [hot, strong, peer] = await Promise.all([read(first.token), read(), read()])
  assert.deepEqual(hot.changed, [])
  assert.deepEqual(strong.files, [])
  assert.equal(peer.token, strong.token)
  assert.notEqual(strong.token, first.token)
  assert.equal(await hot.verify(signal()), false)
  assert.equal(await strong.verify(signal()), true)
})

test('retiring a different instance with the same owner does not cancel the live cut', local, async t => {
  const { ports, instance, read } = await directory(t)
  const live = await read()
  ports.stopDecisionDirectory({ ...instance, instrumentInstanceId: 'retired' })
  assert.equal(await live.verify(signal()), true)
  assert.deepEqual((await read(live.token)).changed, [])
})

test('only the exact exclusive layout is admissible; stray names invalidate a live cut and cannot hide in a census', local, async t => {
  const { read, dir } = await directory(t)
  for (const name of ['README', 'DEC-20261228-0001.yaml', '2026-12/draft.yaml', '2026-12/QA-20261228-0002.yml',
    '2026-12/DEC-20261128-0001.yaml', '2026-12/DEC-20261228-0000.yaml', '2026-12/DEC-20261232-0001.yaml']) {
    const cut = await read()
    await writeFile(join(dir, name), 'unexpected')
    assert.equal(await cut.verify(signal()), false, name)
    await assert.rejects(read(cut.token), name)
    await assert.rejects(read(), name)
    await rm(join(dir, name))
  }
  for (const name of ['extra', '2026-00', '2026-13', '0000-01', '2026-12/extra']) {
    await mkdir(join(dir, name))
    await assert.rejects(read(), name)
    await rm(join(dir, name), { recursive: true })
  }
})

test('a hard-linked member is not an independent original, on a first read or on a single change', local, async t => {
  const { root, dir, read } = await directory(t)
  const before = await read()
  const outside = join(root, 'another-file')
  await writeFile(outside, 'not a member')
  await link(outside, join(dir, member))
  await assert.rejects(read(before.token))
  await assert.rejects(read())
  await rm(join(dir, member))
  await writeFile(join(dir, member), 'independent')
  assert.deepEqual((await read()).files, [member])
})

test('an observed source replacement cannot be undone by putting the original directory back', local, async t => {
  const { read, dir } = await directory(t)
  const original = await read()
  await rename(dir, dir + '-saved')
  await mkdir(dir)
  assert.equal(await original.verify(signal()), false)
  await rm(dir, { recursive: true })
  await rename(dir + '-saved', dir)
  assert.equal(await original.verify(signal()), false)
  const fresh = await read(original.token)
  assert.notEqual(fresh.token, original.token)
  assert.deepEqual(fresh.files, [])
})

test('a failed last month never returns partial coverage and recovery requires a fresh census', local, async t => {
  const { read, dir } = await directory(t)
  await writeFile(join(dir, member), 'existing')
  const first = await read()
  const { listing } = observeFilesystem(t)
  listing.mock.mockImplementationOnce(async () => { throw new Error('month unreadable') }, 1)
  await assert.rejects(read(), /month unreadable/u)
  assert.equal(await first.verify(signal()), false)
  assert.deepEqual((await read(first.token)).files, [member])
})
