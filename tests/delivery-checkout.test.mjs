import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFile, link, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { readCheckout } from '../lib/delivery-checkout.js'

const source = 'docs/delivery.yaml'
const linked = '.agents/worktrees/desk'
const signal = new AbortController().signal

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'delivery-checkout-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')))
  const git = (...args) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgSign=false',
    '-c', 'user.name=Example', '-c', 'user.email=test@example.invalid', ...args], { cwd: root, env, encoding: 'utf8', stdio: 'pipe' }).trim()
  git('init', '-q', '-b', 'main')
  await mkdir(join(root, 'docs'))
  await writeFile(join(root, source), 'published\n')
  git('add', source)
  git('commit', '-qm', 'initial')
  const work = (file = source, branch = 'main', read = () => readFile(join(root, file), 'utf8'), control = signal) =>
    readCheckout(root, file, { branch, read: 'working-tree' }, control, read)
  const committed = (file = source, branch = 'main') => readCheckout(root, file, { branch, read: 'git' }, signal,
    async () => assert.fail('git must not request working bytes'))
  return { root, git, work, committed }
}

test('working copy includes untracked sources and identifies the exact checked-out commit', async t => {
  const { root, git, work } = await fixture(t)
  const file = 'docs/draft.json'
  await writeFile(join(root, file), 'draft')
  const { text, token } = await work(file)
  assert.equal(text, 'draft')
  assert.equal(token.split(':')[0], git('rev-parse', 'HEAD'))
  assert.equal((await work(file)).token, token)
})

test('only the registered checkout on the requested branch may supply working bytes', async t => {
  const { root, git, work } = await fixture(t)
  git('worktree', 'add', '-qb', 'feature/actual', linked)
  const file = linked + '/' + source
  await writeFile(join(root, file), 'linked draft')
  assert.equal((await work(file, 'feature/actual')).text, 'linked draft')
  await assert.rejects(work(file, 'main'), { code: 'access-denied' })
  await assert.rejects(work(source, 'feature/actual'), { code: 'access-denied' })
  git('-C', linked, 'switch', '-q', '--detach')
  await assert.rejects(work(file, 'feature/actual'), { code: 'access-denied' })
})

test('copied worktree pointers, nested repositories and linked files grant no working read', async t => {
  const { root, git, work } = await fixture(t)
  git('worktree', 'add', '-qb', 'topic', linked)
  const fake = '.agents/worktrees/copy'
  await mkdir(join(root, fake))
  await writeFile(join(root, fake, 'plan.yaml'), 'copy')
  await copyFile(join(root, linked, '.git'), join(root, fake, '.git'))
  await symlink('docs', join(root, 'alias'))
  await link(join(root, source), join(root, 'hard.yaml'))
  await symlink(source, join(root, 'soft.yaml'))
  git('init', '-q', 'nested')
  await writeFile(join(root, 'nested/plan.yaml'), 'nested')
  const requested = []
  for (const file of [fake + '/plan.yaml', 'nested/plan.yaml', 'alias/delivery.yaml', 'hard.yaml', 'soft.yaml', 'missing.yaml']) {
    await assert.rejects(work(file, file.startsWith(fake) ? 'topic' : 'main', async () => { requested.push(file); return 'x' }),
      { code: 'access-denied' }, file)
  }
  assert.deepEqual(requested, [])
})

test('path and branch rules apply before the working reader can run', async t => {
  const { root, git, work } = await fixture(t)
  await mkdir(join(root, '.internal'))
  await writeFile(join(root, '.internal/notes.yaml'), 'not for mapping')
  const denied = [source.replace('/', '//'), 'docs/../docs/delivery.yaml', '.internal/notes.yaml', '.git/HEAD', join(root, source)]
  for (const file of denied) await assert.rejects(work(file), { code: 'invalid-input' }, file)
  for (const branch of ['HEAD', 'refs/heads/main', 'main~', 'main..x']) {
    await assert.rejects(work(source, branch), { code: 'invalid-input' }, branch)
  }
  assert.equal(git('branch', '--show-current'), 'main')
})

test('a working read rejects a moved HEAD even with unchanged branch name and document', async t => {
  const { git, work } = await fixture(t)
  const before = await work()
  await assert.rejects(work(source, 'main', async () => {
    git('commit', '--allow-empty', '-qm', 'advance')
    return before.text
  }), { code: 'revision-conflict' })
  const after = await work()
  assert.equal(after.text, before.text)
  assert.notEqual(after.token, before.token)
})

test('replacing the working file with identical bytes invalidates the previous cut', async t => {
  const { root, work } = await fixture(t)
  const before = await work()
  await assert.rejects(work(source, 'main', async () => {
    await writeFile(join(root, 'replacement'), before.text)
    await rename(join(root, 'replacement'), join(root, source))
    return before.text
  }), { code: 'revision-conflict' })
  assert.notEqual((await work()).token, before.token)
})

test('git reads exactly the chosen local commit, with no checkout or working source dependency', async t => {
  const { root, git, committed } = await fixture(t)
  const tip = git('rev-parse', 'main')
  git('switch', '-qc', 'different')
  git('rm', '-q', source)
  git('commit', '-qm', 'other state')
  git('worktree', 'add', '-qb', 'topic', linked)
  await writeFile(join(root, 'draft'), 'uncommitted')
  git('pack-refs', '--all')
  const before = git('status', '--porcelain', '--branch')
  for (const file of [source, linked + '/' + source]) {
    const { text, token } = await committed(file)
    assert.equal(text, 'published\n')
    assert.equal(token.split(':')[0], tip)
  }
  assert.equal(git('status', '--porcelain', '--branch'), before)
  assert.equal(git('-C', linked, 'branch', '--show-current'), 'topic')
  assert.equal(await readFile(join(root, 'draft'), 'utf8'), 'uncommitted')
})

test('only bounded regular UTF-8 documents can be read, without link or branch fallback', async t => {
  const { root, git, committed, work } = await fixture(t)
  await symlink('delivery.yaml', join(root, 'docs/symlink.yaml'))
  await writeFile(join(root, 'docs/invalid.yaml'), Buffer.from([0xff]))
  await writeFile(join(root, 'docs/full.yaml'), '字'.repeat(349525) + 'x')
  await writeFile(join(root, 'docs/large.yaml'), '字'.repeat(349526))
  git('add', 'docs')
  git('commit', '-qm', 'various entries')
  git('tag', 'tag-only')
  for (const file of ['symlink', 'invalid', 'large', 'missing']) {
    await assert.rejects(committed(`docs/${file}.yaml`), { code: 'access-denied' }, file)
  }
  await assert.rejects(committed(source, 'tag-only'), { code: 'access-denied' })
  await assert.rejects(work('docs/large.yaml'), { code: 'access-denied' })
  assert.equal(Buffer.byteLength((await committed('docs/full.yaml')).text), 1024 * 1024)
  assert.equal(git('status', '--porcelain'), '')
})

test('cancellation stops a pending working read without waiting for its result', async t => {
  const { work } = await fixture(t)
  const controller = new AbortController()
  const reason = new Error('read cancelled')
  const { promise, resolve } = Promise.withResolvers()
  const reading = work(source, 'main', () => {
    controller.abort(reason)
    return promise
  }, controller.signal)
  try {
    await assert.rejects(Promise.race([reading, new Promise(done => {
      controller.signal.addEventListener('abort', () => setImmediate(() => done('still waiting')))
    })]), error => error === reason)
  } finally { resolve('discarded') }
  await assert.rejects(work(source, 'main', undefined, controller.signal), error => error === reason)
})

test('a different repository root is not authorized by a local-looking checkout path', async t => {
  const { root, git, committed, work } = await fixture(t)
  await mkdir(join(root, 'other'))
  git('config', 'core.worktree', join(root, 'other'))
  await assert.rejects(work(), { code: 'access-denied' })
  await assert.rejects(committed(), { code: 'access-denied' })
  assert.equal(git('config', 'core.worktree'), join(root, 'other'))
})

test('moving a registered checkout invalidates a cut even if the file and commit are unchanged', async t => {
  const { root, git, work, committed } = await fixture(t)
  git('worktree', 'add', '-qb', 'topic', linked)
  const path = join(root, linked), file = linked + '/' + source
  const before = await committed(file)
  await assert.rejects(work(file, 'topic', async () => {
    await rename(path, path + '-old')
    await mkdir(path)
    await rename(path + '-old/.git', join(path, '.git'))
    await rename(path + '-old/docs', join(path, 'docs'))
    return before.text
  }), { code: 'revision-conflict' })
  assert.notEqual((await committed(file)).token, before.token)
})

test('redirected Git metadata is not a local delivery source', async t => {
  const { root, committed, work } = await fixture(t)
  const ref = join(root, '.git/refs/heads/main')
  await rename(ref, ref + '-copy')
  await symlink('main-copy', ref)
  await assert.rejects(committed(), { code: 'access-denied' })
  await assert.rejects(work(), { code: 'access-denied' })
})

test('the branch must identify a commit, not just an object containing the document', async t => {
  const { root, git, committed, work } = await fixture(t)
  const tree = git('rev-parse', 'HEAD^{tree}')
  await writeFile(join(root, '.git/refs/heads/main'), tree + '\n')
  await assert.rejects(committed(), { code: 'access-denied' })
  await assert.rejects(work(), { code: 'access-denied' })
})

test('a checkout switch and return during a working read invalidates the observation', async t => {
  const { git, work } = await fixture(t)
  git('branch', 'other')
  await assert.rejects(work(source, 'main', async () => {
    git('switch', '-q', 'other')
    git('switch', '-q', 'main')
    return 'published\n'
  }), { code: 'revision-conflict' })
  assert.equal(git('branch', '--show-current'), 'main')
})

test('git never reads a branch through a redirected object directory', async t => {
  const { root, committed } = await fixture(t)
  const info = join(root, '.git/objects/info')
  await rename(info, info + '-other')
  await symlink('info-other', info)
  await assert.rejects(committed(), { code: 'access-denied' })
})

test('git observes the branch commit itself, not replacement objects or working edits', async t => {
  const { root, git, committed } = await fixture(t)
  const tip = git('rev-parse', 'HEAD')
  git('switch', '-qc', 'topic')
  await writeFile(join(root, source), 'later')
  git('commit', '-qam', 'new document')
  git('replace', tip, 'HEAD')
  await writeFile(join(root, source), 'local')
  assert.equal((await committed()).text, 'published\n')
  assert.equal(await readFile(join(root, source), 'utf8'), 'local')
  assert.equal(git('replace', '-l'), tip)
})
