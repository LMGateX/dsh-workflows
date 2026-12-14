import assert from 'node:assert/strict'
import { link, mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { resolveProtection } from '../lib/workflows/protection.js'

const binding = (primary, ...extras) => ({ primary, extras, winners: {} })
const source = (id, path, options) => ({ id, name: id, path, ...options })
const local = (path, options) => ({ ...binding('local'), local: source('private-name', path, options) })
const pin = (workspaceId, binding) => ({ workspaceId, binding })
const required = (...sourceIds) => ({ protection: 'required', sourceIds })
const restricted = { protection: 'restricted' }
const unknown = { protection: 'unknown' }
const unbound = { protection: 'not_required' }

async function fixture(t, current = binding(null)) {
  const root = await mkdtemp(join(tmpdir(), 'workflow-protection-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const scope = { workspaceId: 'W', sessionId: 'S', running: true, root }
  const doc = { library: { fallback: binding('matt'), sources: [] },
    workspaces: { W: current }, sessions: { S: pin('W', current) } }
  return { root, scope, doc, check: (path, roots) => resolveProtection(doc, scope, path, roots) }
}

test('resolve covers nonexistent descendants and parent operations without creating files or pins', async t => {
  const { check, root, doc, scope } = await fixture(t, local('project', { subdir: 'skills' }))
  doc.library.sources.push(source('only-registered', join(root, 'draft')))
  const before = structuredClone(doc)
  assert.deepEqual(await check('project/skills/new/SKILL.md'), required('local'))
  assert.deepEqual(await check('project/skills'), required('local'))
  assert.deepEqual(await check('project'), required('local'))
  assert.deepEqual(await check('.'), required('local'))
  assert.deepEqual(await check('project/skills-extra'), unbound)
  assert.deepEqual(await check('draft'), unbound)
  assert.deepEqual(await resolveProtection(undefined, scope, 'draft'), unbound)
  assert.deepEqual(doc, before)
  assert.deepEqual(await readdir(root), [])
})

test('overlap uses all publication keys, deduplicating aliases but not branches or filters', async t => {
  const { check, doc, root } = await fixture(t, binding('outer', 'inner', 'alias', 'branch', 'filtered'))
  const path = join(root, 'packs')
  doc.library.sources.push(source('outer', path), source('inner', join(path, 'inner')),
    source('alias', root, { subdir: 'packs' }), source('branch', path, { branch: 'main' }),
    source('filtered', path, { hideCompanions: true }))
  doc.workspaces.B = local(path)
  doc.sessions.other = pin('B', local(path, { branch: 'main' }))
  assert.deepEqual(await check('packs/inner/new'), required('outer', 'inner', 'branch', 'filtered'))
  assert.deepEqual(await check('packs/other'), required('outer', 'branch', 'filtered'))
  doc.sessions.hidden = pin('B', local(path, { branch: 'private-branch' }))
  assert.deepEqual(await check('packs/inner/new'), restricted)
})

test('foreign relative bindings use their own trusted root or stop with unknown', async t => {
  const { check, doc, root } = await fixture(t)
  doc.workspaces.B = local('private-pack')
  const roots = new Map([['B', join(root, 'elsewhere')]])
  assert.deepEqual(await check('private-pack'), unknown)
  assert.deepEqual(await check('private-pack', roots), unbound)
  assert.deepEqual(await check('elsewhere/private-pack/new', roots), restricted)
  delete doc.workspaces.B
  doc.sessions.archived = pin('B', local('private-pack'))
  assert.deepEqual(await check('elsewhere/private-pack/new', roots), restricted)
  assert.deepEqual(await check('elsewhere/private-pack/new'), unknown)
  doc.sessions.archived = pin('B', local(join(root, 'elsewhere/private-pack')))
  assert.deepEqual(await check('elsewhere/private-pack/new'), restricted)
})

test('fallback, override and pinned session must agree on editable IDs', async t => {
  const { check, doc, scope, root } = await fixture(t, binding('global'))
  doc.library.sources.push(source('global', join(root, 'shared')))
  doc.library.fallback = binding('global')
  delete doc.workspaces.W
  assert.deepEqual(await check('shared'), required('global'))
  doc.workspaces.W = local('different')
  assert.deepEqual(await check('shared'), restricted)
  assert.deepEqual(await check('different'), restricted)
  doc.sessions.S = pin('W', local('different'))
  assert.deepEqual(await check('shared'), restricted)
  assert.deepEqual(await check('different'), required('local'))
  doc.sessions.S = pin('B', local('different'))
  assert.deepEqual(await check('different'), restricted)
  delete doc.sessions.S
  assert.deepEqual(await check('different'), restricted)
  assert.deepEqual(await check('draft'), unbound)
  assert.deepEqual(await resolveProtection(doc, { ...scope, sessionId: undefined }, 'draft'), restricted)
  assert.deepEqual(doc.sessions, {})
})

test('protection never offers an edit that the publication tool cannot close', async t => {
  const { check, doc, root } = await fixture(t, local('draft'))
  doc.sessions.S = pin('W', local('draft', { id: 'other-inline-id' }))
  assert.deepEqual(await check('draft'), restricted)
  const legacy = '@dsh/superpowers'
  doc.library.sources = [source(legacy, join(root, 'draft'))]
  doc.workspaces.W = binding(legacy)
  doc.sessions.S = pin('W', binding(legacy))
  assert.deepEqual(await check('draft'), restricted)
})

test('oversized protection answers never return a partial list of guards', async t => {
  const ids = Array.from({ length: 40 }, (_, i) => 'x'.repeat(220) + i)
  const { check, doc, root } = await fixture(t, binding(...ids))
  doc.library.sources = ids.map((id, i) => source(id, root, { branch: 'branch-' + i }))
  assert.deepEqual(await check('draft'), unknown)
})

test('unsafe or unresolvable paths never produce an unprotected answer', async t => {
  const { check, root, doc } = await fixture(t)
  assert.deepEqual(await check('~/private'), unknown)
  await writeFile(join(root, 'file'), 'not a directory')
  for (const path of ['', ' ', '../escape', 'dir/../escape', root, 'file/new', 'a\0b', 'C:\\other']) {
    assert.deepEqual(await check(path), unknown)
  }
  assert.deepEqual(await check('file'), unbound)
  doc.workspaces.W = binding('missing')
  assert.deepEqual(await check('file'), unknown)
})

test('configured aliases use physical overlap but not another guard; links are not missing targets',
  { skip: process.platform === 'win32' }, async t => {
    const { check, root, doc } = await fixture(t, local('live'))
    await mkdir(join(root, 'live'))
    await symlink('live', join(root, 'alias'))
    await symlink('missing', join(root, 'dangling'))
    await writeFile(join(root, 'live', 'file'), 'existing file')
    await link(join(root, 'live', 'file'), join(root, 'other'))
    assert.deepEqual(await check('alias/new'), unknown)
    assert.deepEqual(await check('dangling/new'), unknown)
    assert.deepEqual(await check('other'), unknown)
    doc.workspaces.B = local(join(root, 'alias'))
    assert.deepEqual(await check('live/new'), restricted)
    doc.workspaces.B = local(join(root, 'dangling'))
    assert.deepEqual(await check('draft'), unknown)
  })
