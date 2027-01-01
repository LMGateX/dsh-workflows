import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createWorkflowHost } from '../lib/workflows/host.js'
import { WorkflowManager } from '../lib/workflows/manager.js'
import { SourceCache } from '../lib/workflows/cache.js'
import { encodeSnapshot, loadSource, publicationIdentity, restoreSnapshot } from '../lib/workflows/loader.js'

const hash = bytes => createHash('sha256').update(bytes).digest('hex')
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'workflow-version-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const source = { id: 'plan', name: 'Plan', path: root, subdir: 'v1.0.0', versioned: true }
  const dir = join(root, source.subdir)
  const put = (path, text) => writeFile(join(dir, path), text)
  const files = { VERSION: '1.0.0\n', 'docs/note': 'notes', 'skills/plan/SKILL.md': 'Plan', 'skills/plan/SKILL.zh-CN.md': '计划' }
  await mkdir(join(dir, 'skills/plan'), { recursive: true })
  await mkdir(join(dir, 'docs'))
  for (const [path, text] of Object.entries(files)) await put(path, text)
  const load = (options = {}) => loadSource({ ...source, ...options }, root, join(root, 'cache'))
  const manifest = Object.entries(files).map(([path, text]) => `${hash(text)}  ${path}\n`).join('')
  return { root, dir, source, put, load, manifest }
}

test('only an explicitly versioned source labels a release, even when an ordinary alias shares its publication', async t => {
  const { root, source } = await fixture(t)
  const cache = new SourceCache(() => {})
  t.after(() => cache.close())
  const alias = { id: 'ordinary', name: 'v9.0.0', path: join(root, source.subdir) }
  for (const input of [alias, source, alias]) {
    const row = await cache.read(input, root, false)
    assert.equal(row.releaseVersion, input.subdir)
    assert.equal(row.releaseEvidence?.status, input.versioned ? 'unverified' : undefined)
  }
})

async function gitFixture(t) {
  const { root, manifest, put, load } = await fixture(t)
  await put('SHA256SUMS', manifest)
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'main')
  git('add', 'v1.0.0')
  git('-c', 'user.name=Fixture', '-c', 'user.email=test@example.org', 'commit', '-qm', 'release', '--no-gpg-sign')
  return { root, manifest, put, load, git }
}

test('the raw full release manifest identifies both actual projections, independently of the checkout for Git', async t => {
  const { manifest, put, load, git } = await gitFixture(t)
  const pinned = { branch: 'main', commit: git('rev-parse', 'HEAD'), tree: git('rev-parse', 'HEAD:v1.0.0') }
  const all = await load()
  const filtered = await load({ hideCompanions: true })
  assert.notEqual(filtered.revision, all.revision)
  await put('docs/note', 'unpublished')
  const committed = await load({ git: pinned, hideCompanions: true })
  assert.equal(committed.revision, filtered.revision)
  for (const row of [all, filtered, committed]) {
    assert.deepEqual(row.releaseEvidence, { workflowId: 'plan', status: 'verified', manifestSha256: hash(manifest),
      revision: row.revision, hideCompanions: row !== all, sourceKind: row === committed ? 'git' : 'directory',
      ...(row === committed && { sourceCommit: pinned.commit }) })
  }
  assert.equal((await load()).releaseEvidence.status, 'unverified')
})

test('the actual winning definition reports the pinned release, not the workspace default or the execution digest', async t => {
  const { root, source, put, manifest } = await fixture(t)
  await put('SHA256SUMS', manifest)
  const newer = { ...source, id: 'next', subdir: 'v2.0.0' }
  await mkdir(join(root, newer.subdir, 'skills/plan'), { recursive: true })
  await writeFile(join(root, newer.subdir, 'skills/plan/SKILL.md'), 'Plan')
  const other = { id: 'other', name: 'Other', path: join(root, 'other') }
  await mkdir(join(other.path, 'plan'), { recursive: true })
  await writeFile(join(other.path, 'plan/SKILL.md'), 'Other')
  const binding = id => ({ primary: other.id, extras: [id], winners: { plan: id } })
  const library = { sources: [source, newer, other], fallback: binding(newer.id) }
  const host = {
    scope: async agent => ({ agent, root, workspaceId: 'w', sessionId: agent.id }),
    read: async () => ({ library, binding: null, revision: 1 }),
    session: async id => ({ ...binding(id), sessionMode: 'pin' }),
    guard: async key => ({ key, revision: 0, held: false, manual: false, active: null }),
    protect: async guard => ({ ...guard, revision: 1 }),
  }
  const manager = new WorkflowManager('stable', () => {}, () => {})
  t.after(() => manager.close())
  const provider = manager.provider(async () => host)
  for (const selected of [source, newer, source]) {
    const options = { scope: { id: selected.id } }
    const [candidate] = await provider.list(options)
    const def = await provider.get(candidate, options)
    assert.equal(def.content, 'Plan')
    const origin = manager.originOf(def)
    assert.equal(origin.releaseVersion, selected.subdir)
    assert.equal(origin.releaseEvidence.workflowId, selected.id)
    assert.equal(origin.releaseEvidence.revision, origin.version)
    assert.match(origin.version, /^[a-f0-9]{64}$/)
    assert.equal(origin.releaseEvidence.manifestSha256, selected === source ? hash(manifest) : undefined)
    assert.equal(manager.originOf({ ...def }), undefined)
  }
})

test('a versioned refresh uses its own read scope even after an ordinary preview primed the cache', async t => {
  const { root, source, dir, put, manifest } = await fixture(t)
  const cache = new SourceCache(() => {})
  t.after(() => cache.close())
  await put('SHA256SUMS', manifest)
  const alias = { id: 'local', name: 'Local', path: dir }
  await cache.preview(alias, root)
  const loaded = await cache.read(source, root, true, true)
  assert.equal(loaded.releaseEvidence.manifestSha256, hash(manifest))
  const ordinary = await cache.read(alias, root, false, true)
  assert.equal(ordinary.releaseVersion, undefined)
  assert.equal(ordinary.releaseEvidence, undefined)
})

test('a digest-only protected publication cannot acquire release evidence from a later checkout', async t => {
  const { root, source, load, manifest, put } = await fixture(t)
  const { revision } = await load()
  await put('SHA256SUMS', manifest)
  const cache = new SourceCache(() => {})
  t.after(() => cache.close())
  const host = {
    guard: async key => ({ key, revision: 1, manual: true, held: false, active: revision }),
    protect: async guard => ({ ...guard, revision: 2 }),
  }
  const restored = await cache.read(source, root, false, false, host)
  assert.equal(restored.revision, revision)
  assert.equal(restored.releaseEvidence.status, 'unverified')
  assert.equal(restored.releaseEvidence.manifestSha256, undefined)
})

test('invalid or incomplete provenance never blocks ordinary Skill loading or yields a package digest', async t => {
  const { root, dir, put, load, manifest } = await fixture(t)
  const check = async label => {
    const row = await load({ hideCompanions: true })
    assert.equal(row.skills[0].content, 'Plan', label)
    assert.equal(row.releaseVersion, 'v1.0.0', label)
    assert.equal(row.releaseEvidence.status, 'unverified', label)
    assert.equal(row.releaseEvidence.manifestSha256, undefined, label)
  }
  for (const [label, content] of Object.entries({
    malformed: 'bad', duplicate: manifest + manifest, missing: manifest.split('\n').slice(1).join('\n'),
    traversal: manifest + `${hash('external')}  ../external\n`, extra: manifest + `${hash('lost')}  missing\n`,
  })) {
    await put('SHA256SUMS', content)
    await check(label)
  }
  await put('VERSION', '9.0.0')
  await put('SHA256SUMS', manifest.replace(hash('1.0.0\n'), hash('9.0.0')))
  await check('self-consistent manifest, wrong version')
  await put('VERSION', '1.0.0\n')
  await put('SHA256SUMS', manifest)
  await put('skills/plan/SKILL.zh-CN.md', 'changed')
  await check('changed excluded translation')
  await put('skills/plan/SKILL.zh-CN.md', '计划')
  await rename(join(dir, 'docs'), join(root, 'elsewhere'))
  await symlink(join(root, 'elsewhere'), join(dir, 'docs'), 'dir')
  await check('same contents through a linked parent')
})

test('an offline execution snapshot never borrows a replacement manifest for the same version and projection', async t => {
  const { root, source, dir, load, put, manifest } = await fixture(t)
  await put('SHA256SUMS', manifest)
  const original = await load()
  const payload = await encodeSnapshot(original)
  await put('docs/note', 'other package')
  const replacement = manifest.replace(hash('notes'), hash('other package'))
  await put('SHA256SUMS', replacement)
  const current = await load()
  assert.equal(current.releaseEvidence.manifestSha256, hash(replacement))
  assert.notEqual(current.releaseEvidence.manifestSha256, original.releaseEvidence.manifestSha256)
  assert.equal(current.revision, original.revision)
  await rename(dir, join(root, 'offline'))
  const restored = await restoreSnapshot(source, original.revision, payload, join(root, 'restored'))
  assert.equal(restored.releaseVersion, source.subdir)
  assert.equal(restored.skills[0].content, 'Plan')
  assert.equal(restored.releaseEvidence.status, 'unverified')
  assert.equal(restored.releaseEvidence.manifestSha256, undefined)
})

async function sessionFixture(t, running) {
  const { root, source, put, manifest } = await fixture(t)
  await put('SHA256SUMS', manifest)
  const next = { ...source, id: 'next', subdir: 'v2.0.0' }
  const other = { id: 'other', name: 'Other', path: join(root, 'other') }
  for (const dir of [join(root, next.subdir), other.path]) {
    await mkdir(join(dir, 'plan'), { recursive: true })
    await writeFile(join(dir, 'plan/SKILL.md'), 'Other body')
  }
  const binding = { primary: source.id, extras: [other.id], winners: { plan: source.id } }
  const library = { sources: [source, next, other], fallback: { primary: next.id, extras: [], winners: {} } }
  const agent = { id: 'pinned', session: {} }
  const scope = { agent, root, workspaceId: 'w', sessionId: agent.id, running }
  const host = {
    scope: async who => ({ ...scope, agent: who, sessionId: who.id }),
    read: async () => ({ library, binding: null, revision: 1 }),
    session: async () => running ? { ...binding, sessionMode: 'pin' } : binding, // legacy idle pin
    guard: async key => ({ key, revision: 0, held: false, manual: false, active: null }),
    protect: async guard => ({ ...guard, revision: 1 }),
    impact: async () => ({}),
  }
  const native = new Set()
  const manager = new WorkflowManager('stable', () => {}, () => {}, async () => native)
  t.after(() => manager.close())
  const provider = manager.provider(async () => host)
  const signal = new AbortController().signal
  const read = (target = scope, changes = {}) => manager.request(host, target, { action: 'read',
    workspaceId: target.workspaceId, sessionId: target.sessionId, ...changes }, signal)
  return { read, scope, host, manager, agent, native, source, manifest, signal, provider }
}

test('a running session reports its own loaded winners without opening its old release for a workspace read', async t => {
  const { read, scope, host, manager, agent, native, source, manifest, signal } = await sessionFixture(t, true)
  assert.equal((await read()).sessionReleases, undefined)
  await manager.begin(host, agent, signal)
  await rename(join(source.path, source.subdir), join(source.path, 'offline'))
  const guarded = host.guard
  const probes = new Set()
  host.guard = key => { probes.add(key); return guarded(key) }
  const view = await read()
  assert.ok(!probes.has(publicationIdentity(source, scope.root).key))
  assert.equal(view.sources[0].releaseVersion, 'v2.0.0')
  assert.deepEqual(view.sessionReleases?.map(row => [row.id, row.releaseVersion, row.skills, row.releaseEvidence.manifestSha256]),
    [['plan', 'v1.0.0', ['plan'], hash(manifest)]])
  assert.doesNotMatch(JSON.stringify(view.sessionReleases), /Other body|resourcePath|description|SKILL.md/)
  const refreshed = await read(scope, { action: 'refresh' })
  assert.deepEqual(refreshed.sessionReleases, view.sessionReleases)
  native.add('plan')
  assert.equal((await read()).sessionReleases, undefined)
})

test('a legacy idle session needs its own still-authorized live observation, not another session’s last good entry', async t => {
  const { read, scope, host, agent, provider } = await sessionFixture(t, false)
  const peer = { id: 'peer', session: {} }
  await provider.list({ scope: peer })
  assert.equal((await read()).sessionReleases, undefined)
  const [plan] = await provider.list({ scope: agent })
  assert.equal((await provider.get(plan, { scope: agent })).content, 'Plan')
  assert.equal((await read()).sessionReleases[0].releaseVersion, 'v1.0.0')
  for (const changes of [{ sessionId: undefined }, { sessionId: peer.id }, { fromAgent: true }]) {
    assert.equal((await read(scope, changes)).sessionReleases, undefined)
  }
  for (const changes of [{ agent: undefined }, { agent: { ...agent } }, { running: true }]) {
    assert.equal((await read({ ...scope, ...changes })).sessionReleases, undefined)
  }
  const prior = host.scope
  host.scope = async () => undefined
  assert.equal((await read()).sessionReleases, undefined)
  host.scope = prior
  agent.session = {}
  assert.equal((await read()).sessionReleases, undefined)
})

async function registeredGit(t) {
  const { root, manifest, put, git } = await gitFixture(t)
  const signal = new AbortController().signal
  const agent = { id: 'session', session: {} }
  const scope = { root, workspaceId: 'w', sessionId: agent.id, agent, running: false }
  const records = new Map()
  const store = async key => ({
    read: async () => records.get(key),
    async compareAndSwap(revision, next) {
      if ((records.get(key)?.revision ?? 0) !== revision) return false
      records.set(key, structuredClone(next))
      return true
    },
  })
  const host = createWorkflowHost(() => store('bindings'), async who => who === agent ? scope : undefined,
    signal, undefined, undefined, store)
  const setup = new WorkflowManager('stable', () => {}, () => {})
  const parent = { id: 'inspect', path: root, name: 'Plan', branch: 'main' }
  const request = { workspaceId: 'w', source: parent }
  try {
    const { inspection, revision } = await setup.request(host, scope, { ...request, action: 'inspect' }, signal)
    const saved = await setup.request(host, scope, { ...request, action: 'subscribe', inspection, revision }, signal)
    const [source] = saved.library.sources
    const binding = { primary: source.id, extras: [], winners: {}, sessionMode: 'pin' }
    await host.bind(agent.id, binding, 'w')
    const key = publicationIdentity(source, root).key
    const guard = await host.guard(key)
    assert.ok(guard.payload)
    return { root, manifest, put, git, agent, host, source, key, guard, records }
  } finally { await setup.close() }
}

test('first Skill lookup after Git registration and cold reopen proves the exact projection without publishing', async t => {
  const { manifest, put, agent, host, source, guard, records } = await registeredGit(t)
  const before = structuredClone(records)
  await put('skills/plan/SKILL.md', 'checkout only')
  const manager = new WorkflowManager('stable', () => {}, () => {})
  t.after(() => manager.close())
  const provider = manager.provider(async () => host)
  const [candidate] = await provider.list({ scope: agent })
  const def = await provider.get(candidate, { scope: agent })
  assert.equal(def.content, 'Plan')
  assert.deepEqual(manager.originOf(def).releaseEvidence, { status: 'verified', sourceKind: 'git',
    workflowId: source.id, sourceCommit: source.git.commit, hideCompanions: true, revision: guard.active,
    manifestSha256: hash(manifest) })
  assert.deepEqual(records, before)
})

test('an offline Git restore stays usable and rechecks provenance only on explicit refresh', async t => {
  const { root, source, host, guard, manifest, records } = await registeredGit(t)
  const cache = new SourceCache(() => {})
  t.after(() => cache.close())
  const before = structuredClone(records)
  const read = force => cache.read(source, root, true, force, host)
  const repo = join(root, '.git'), offline = join(root, 'offline')
  await rename(repo, offline)
  const restored = await read(false)
  assert.equal(restored.skills[0].content, 'Plan')
  assert.equal(restored.releaseEvidence.status, 'unverified')
  await rename(offline, repo)
  assert.equal((await read(false)).releaseEvidence.status, 'unverified')
  const online = await read(true)
  assert.equal(online.releaseEvidence.manifestSha256, hash(manifest))
  await rename(repo, offline)
  assert.deepEqual((await read(false)).releaseEvidence, online.releaseEvidence)
  const unavailable = await read(true)
  assert.equal(unavailable.revision, guard.active)
  assert.deepEqual(unavailable.skills, restored.skills)
  assert.equal(unavailable.releaseEvidence.status, 'unverified')
  assert.equal(unavailable.releaseEvidence.manifestSha256, undefined)
  assert.deepEqual(records, before)
})

test('a matching commit and body cannot certify another projection or a mismatched pinned tree', async t => {
  const { root, source, git, guard, host, key, records } = await registeredGit(t)
  const cache = new SourceCache(() => {})
  t.after(() => cache.close())
  const wrong = { ...source, git: { ...source.git, tree: git('rev-parse', 'HEAD^{tree}') } }
  const wrongKey = publicationIdentity(wrong, root).key
  records.set(wrongKey, { ...guard, key: wrongKey })
  // Same commit and SKILL.md, different resource paths in the execution projection.
  const inner = await loadSource({ id: 'other', name: 'Other', path: root, branch: 'main',
    subdir: 'v1.0.0/skills', hideCompanions: true }, root, join(root, 'cache'))
  assert.equal(inner.sourceCommit, source.git.commit)
  assert.notEqual(inner.revision, guard.active)
  records.set(key, { ...guard, active: inner.revision, payload: await encodeSnapshot(inner) })
  const before = structuredClone(records)
  for (const input of [source, wrong]) {
    const row = await cache.read(input, root, false, false, host)
    assert.equal(row.skills[0].content, 'Plan')
    assert.equal(row.releaseEvidence.status, 'unverified')
    assert.equal(row.releaseEvidence.manifestSha256, undefined)
  }
  assert.deepEqual(records, before)
})

test('revoking Skill access prevents both cold Git snapshot reads and reuse of a verified candidate', async t => {
  const { host, agent, records } = await registeredGit(t)
  const manager = new WorkflowManager('stable', () => {}, () => {})
  t.after(() => manager.close())
  const before = structuredClone(records)
  let allowed = false, guards = 0
  const restricted = { ...host, scope: who => allowed ? host.scope(who) : undefined,
    guard: key => { guards++; return host.guard(key) } }
  const provider = manager.provider(async () => restricted)
  assert.deepEqual(await provider.list({ scope: agent }), { candidates: [], complete: false })
  assert.equal(guards, 0)
  allowed = true
  const [candidate] = await provider.list({ scope: agent })
  const def = await provider.get(candidate, { scope: agent })
  assert.equal(manager.originOf(def).releaseEvidence.status, 'verified')
  const prior = guards
  allowed = false
  assert.equal(await provider.get(candidate, { scope: agent }), undefined)
  assert.equal(guards, prior)
  assert.deepEqual(records, before)
})
