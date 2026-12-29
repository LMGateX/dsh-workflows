import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { lstat, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, isAbsolute, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { test } from 'node:test'
import { FIXED_PACKED_FILES, EXPECTED_PACKED_FILES, repositoryRoot, requirePnpmVersion,
  compareCommittedBuild, expectedTarMembers, expectedPackedFileBytes, parseGnuTarListing,
  validatePackagePolicy, validateTarMembers } from '../scripts/verify-package.mjs'
import { verifyCommittedArtifacts } from '../scripts/lib/source-ingestion.mjs'

// Development regression for a dirty working tree. This does NOT run/replace
// runPrepack/runTarball or claim a release-ready source commit/artifact.
test('scratch TypeScript build matches all current runtime code and declarations', async () => {
  const result = await compareCommittedBuild(repositoryRoot)
  const expected = FIXED_PACKED_FILES.filter(path => path.startsWith('lib/')).map(path => path.slice('lib/'.length)).sort()
  assert.deepEqual([...result.paths].sort(), expected)
  assert.equal(result.files, expected.length)
  assert(!result.paths.some(path => path.startsWith('compatibility/') || path.includes('startup-')))
  for (const path of ['host.js', 'runtime.js', 'client.js', 'types/host.d.ts', 'types/runtime.d.ts', 'types/client.d.ts']) assert(result.paths.includes(path))
  assert(result.paths.includes('controls/index.js'))
  assert(result.paths.includes('types/controls/index.d.ts'))
  for (const path of ['model-tools.js', 'types/model-tools.d.ts', 'controls/model-output.js', 'types/controls/model-output.d.ts']) assert(result.paths.includes(path))
})

test('development pack has exact closed inventory and a dependency-free controls entry', async () => {
  requirePnpmVersion()
  const temporary = await mkdtemp(join(tmpdir(), 'dsh-controls-pack-'))
  try {
    const tarball = join(temporary, 'development.tgz')
    execFileSync('pnpm', ['pack', '--json', '--skip-manifest-obfuscation', '--out', tarball], {
      cwd: repositoryRoot, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024,
    })
    const inventory = JSON.parse(await readFile(join(repositoryRoot, 'vendor-files.json'), 'utf8'))
    const expected = await expectedTarMembers(repositoryRoot, inventory)
    const listing = execFileSync('tar', ['--list', '--verbose', '--numeric-owner', '--full-time', '--quoting-style=c', '--file', tarball], { encoding: 'utf8' })
    const summary = validateTarMembers(parseGnuTarListing(listing), expected)
    assert.equal(summary.expectedFiles, EXPECTED_PACKED_FILES)
    assert.equal(summary.files, FIXED_PACKED_FILES.length + inventory.entries.filter(entry => entry.kind === 'file').length)
    assert.equal(summary.symlinks, 0)
    const packed = join(temporary, 'node_modules', '@lmgatex', 'dsh-workflows')
    await mkdir(packed, { recursive: true })
    execFileSync('tar', ['--extract', '--file', tarball, '--directory', packed, '--strip-components=1',
      '--no-same-owner', '--no-same-permissions'])
    for (const path of FIXED_PACKED_FILES) {
      const source = await readFile(join(repositoryRoot, path))
      assert(expectedPackedFileBytes(path, source).equals(await readFile(join(packed, path))), path + ' differs')
    }
    validatePackagePolicy(JSON.parse(await readFile(join(packed, 'package.json'), 'utf8')))
    await verifyCommittedArtifacts(packed)
    // Extraction has no node_modules: this must work without Cordis/DSH imports.
    await assert.rejects(lstat(join(packed, 'node_modules')), { code: 'ENOENT' })
    const entry = pathToFileURL(join(packed, 'lib/controls/index.js')).href
    const controls = await import(entry)
    assert.equal(controls.resolvePolicy(controls.INITIAL_POLICY, 'W', true).extensionEnabled, false)
    assert.equal(typeof controls.WorkspaceControls, 'function')
    assert.equal(typeof controls.SessionInstruments, 'function')
    const core = new controls.WorkspaceControls(new controls.MemoryControlsStorage(), {
      async authorizePolicy() {}, async authorizeSession() {},
      async resolveSession() { return { kind: 'owner', controlWorkspaceId: 'W' } }, async verifyWorkspace() { return true },
    })
    await core.savePolicy('user', { extensionEnabled: true, defaults: { workspace: { enabled: true }, ticketProgress: { enabled: true }, pendingDecisions: { enabled: true } }, workspaceOverrides: {} }, 0)
    await core.ensureSession('user', 'S')
    const authority = { async resolveAccess() {
      return { author: { kind: 'user', principalId: 'user', sessionId: null }, scope: { kind: 'coordinator' } }
    } }
    const instruments = new controls.SessionInstruments(core, new controls.MemoryInstrumentStorage(), authority)
    await instruments.apply('user', 'S', { operationId: 'pack-1', expectedRevision: 0, workflowId: 'task', action: 'put-workflow', value: { title: 'Packed task', axes: [] } })
    const reference = { locator: 'board:sample', source: { kind: 'unverified' }, label: 'Packed identity' }
    await instruments.apply('user', 'S', { operationId: 'pack-2', expectedRevision: 1, workflowId: 'task',
      action: 'put-task-reference', localTicketId: 'sample', value: reference })
    const records = await instruments.read('user', 'S')
    assert.deepEqual(records.taskReferences[0].value, reference)
    assert.deepEqual(records.decisions, [])
    const instrumentSummary = await instruments.readSummary('user', 'S')
    assert.equal(instrumentSummary.summary.pendingUserDecisionCount, 0)
    assert.equal(instrumentSummary.businessRevision, records.businessRevision)
    const current = await instruments.readCurrent('user', 'S')
    assert.equal(current.businessRevision, records.businessRevision)
    assert.deepEqual(current.taskReferences[0].value, reference)
    assert.equal(current.taskReferences[0].history, undefined)
    assert.equal(current.changes, undefined)
    assert.ok(records.taskReferences[0].history.length > 0, 'internal identity history is preserved')
    assert.equal(JSON.stringify(instrumentSummary).includes(reference.label), false)
    for (const factory of ['createWorktreeBindings', 'createWorktreeObservations', 'createResourceModule', 'concreteGitAdapter']) {
      assert.equal(factory in controls, false, factory)
    }
    for (const retired of ['applyTicketWindow', 'worktreeAction', 'resourceAction']) {
      assert.equal(controls.REMOTE_METHODS.includes(retired), false, retired)
    }
    assert.equal(typeof controls.parseSessionSummaryRequest, 'function')
    assert.equal(typeof controls.parseSessionSummaryBatch, 'function')
    assert.ok(controls.REMOTE_METHODS.includes('readSummaries'))
    assert.deepEqual(controls.parseSessionSummaryRequest({ sessions: [{ sessionId: 'S' }] }), { sessions: [{ sessionId: 'S' }] })
    const windows = new controls.SessionWindows(core, new controls.MemoryWindowStorage(), authority, {
      runtimeId: 'packed-runtime', capability: 'unsupported', bindProgram() {},
    })
    const windowSnapshot = await windows.read('user', 'S')
    // No native capability is implied just because the packed core can be constructed.
    assert.equal(windowSnapshot.capability, 'unsupported')
    const session = await core.readSession('user', 'S')
    assert.ok(windowSnapshot.S)
    const consumption = new controls.InstrumentConsumption({ async readSnapshot() {
      return { sessionId: 'S', instance: session.instance, policy: session.policy, records, windows: windowSnapshot,
        capabilities: [{ key: 'native-admission', status: 'unsupported', reason: 'standalone-core' }], health: [] }
    } })
    const consumed = await consumption.readForConsumption({ principalId: 'user', sessionId: 'S',
      instrumentInstanceId: session.instance.instrumentInstanceId, ownerSessionId: 'S' })
    assert.equal(consumed.freshness, 'current')
    assert.match(consumed.text, /Current runtime facts/)
    assert.doesNotMatch(consumed.text, /native-admission|standalone-core|workflows_record/)
    assert.equal(typeof controls.parseHostJson, 'function')
    assert.equal(typeof controls.parseRuntimeDocument, 'function')
    // Exercise Node's package resolver from outside the extracted package. The
    // internal entry tested above is shipped for Host use, not a public API.
    const output = execFileSync(process.execPath, ['--input-type=module', '-e', `
      import assert from 'node:assert/strict'
      import * as api from '@lmgatex/dsh-workflows/controls'
      const initial = api.parsePolicySnapshot(api.INITIAL_POLICY)
      assert.equal(api.resolvePolicy(initial, 'W', true).extensionEnabled, false)
      assert.throws(() => api.parsePolicyIntent({ unknown: true }), api.ControlsError)
      for (const path of ['controls/index.js', 'lib/controls/index.js', 'lib/controls/instruments.js',
        'lib/controls/worktree-bindings.js', 'lib/controls/worktree-observations.js', 'lib/controls/resources.js']) {
        await assert.rejects(import('@lmgatex/dsh-workflows/' + path), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' })
      }
      console.log(JSON.stringify(Object.keys(api).sort()))
    `], { cwd: temporary, encoding: 'utf8' })
    assert.deepEqual(JSON.parse(output), [
      'ControlsError', 'INITIAL_POLICY', 'parsePolicyIntent', 'parsePolicySnapshot', 'resolvePolicy',
    ])
  } finally {
    assert(isAbsolute(temporary) && basename(temporary).startsWith('dsh-controls-pack-'))
    await rm(temporary, { recursive: true, force: true })
  }
})
