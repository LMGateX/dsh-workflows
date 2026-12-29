import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { dshVersion, workflowsVersion } from '../../../scripts/lib/release.mjs'
import { bindDocument } from './delivery-document.mjs'
import { sameEngine, upgradeHost } from './upgrade-host.mjs'
import { body, calls, configure, driver, section, sources, use } from './consumption-agent.mjs'
import { operatorGateway, ready, verifyInstalledArchive } from './switch.mjs'
import { restoreDelivery, revokeDelivery, seedDelivery, settle } from './upgrade-delivery.mjs'
export { prepare } from './browser-host.mjs'

const bundle = '@lmgatex/dsh-workflows'
export const version = workflowsVersion

// Absence alone could also mean a missing package or a broken profile.
export async function verifyRefusal(ctx, oldVersion) {
  const entry = (await ctx.pluginManager.listBundles()).find(row => row.name === bundle)
  assert.equal(entry?.installed, true)
  assert.equal(entry.enabled, true)
  assert.equal(entry.version, oldVersion)
  assert.equal(entry.error?.code, 'incompatible-version')
  assert.deepEqual(entry.error.incompatible, [{ name: bundle, version: oldVersion, runtimeVersion: dshVersion,
    requirements: { 'engines.dsh': upgradeHost(oldVersion, 'seed') } }])
  assert.equal(ctx.get('workflowsControls'), undefined)
}

const workflowId = 'upgrade'
const localTicketId = 'review-item'
const grant = { workflowId, ticketIds: [localTicketId] }
const reference = { locator: 'board:review-item', source: { kind: 'unverified' }, label: 'Review the change' }
const decision = { ticketIds: grant.ticketIds, question: 'Use the revised sample?', status: 'open', pending: true,
  addressee: { kind: 'user', label: null, principalId: null } }

const windowAction = (action, operationId, generation) => ({ name: 'workflows_window',
  args: { request: { action, operationId, workflowId, localTicketId, generation } } })

// 0.30.0 retired session decisions and ticket leases. Use a real single-file
// binding and distinguish its configuration, document and question revisions.
const bind = { action: 'map', kind: 'decisions', operationId: 'bind-question', expectedRevision: 0,
  mapping: { workflowId, source: 'questions.yaml', fields: { id: 'issue' } } }
const document = JSON.stringify({ revision: 7, decisions: [
  { issue: 'choice', questionRevision: 2, addressee: 'user', question: decision.question, events: [
    { kind: 'proposed', ref: 'proposal' },
    { kind: 'partial', target: 'proposal', sourceRef: 'reply', answer: 'Use page one', remaining: 'Use page two?' },
  ] },
] })

async function mapQuestion(call, replayed) {
  const { output } = await call({ name: 'workflows_mapping', args: { request: bind } })
  const receipt = JSON.parse(output)
  assert.equal(receipt.appliedRevision, 1)
  assert.equal(receipt.configuration, 1)
  assert.equal(receipt.replayed, replayed)
}

// Seed through the previous release and the stock subagent service, with only the model peer scripted.
async function seed(ctx, agent, call, documents) {
  const apply = (expectedRevision, command) => call({ name: 'workflows_record', args: { request: { action: 'apply',
    command: { workflowId, expectedRevision, operationId: command.action, ...command } } } })
  await apply(0, { action: 'put-workflow', value: { title: 'Upgrade', axes: [] } })
  await apply(1, { action: 'put-task-reference', localTicketId, value: reference })
  if (documents) {
    await writeFile(join('project', bind.mapping.source), document, { flag: 'wx' })
    await mapQuestion(call, false)
  } else {
    await apply(2, { action: 'put-decision', decisionId: 'choice', value: decision })
    await call(windowAction('reserve', 'hold'))
    await call(windowAction('release', 'release', 1))
    await call(windowAction('reacquire', 'next', 1))
  }
  const child = await settle(ctx, agent, 'reviewer')
  await call({ name: 'workflows_assign', args: { request: { sessionId: child, ...grant } } })
  return child
}

// Independent operator reads must succeed before installation and on cold restart.
async function observe(rpc, agent, child, documents, previous) {
  const sessionId = agent.id
  const { records, windows, instance } = await rpc('readSession', { sessionId })
  assert.equal(records.businessRevision, documents ? 2 : 3)
  assert.equal(records.tickets.length, 0)
  assert.equal(records.taskReferences.length, 1)
  assert.equal(records.taskReferences[0].localTicketId, localTicketId)
  assert.deepEqual(records.taskReferences[0].value, reference)
  if (previous) assert.deepEqual(instance, previous.instance)
  if (documents || previous) {
    if (documents) {
      assert.equal(records.summary.decisionSource, 'current')
      assert.equal(records.summary.pendingUserDecisionCount, 1)
      assert.equal(records.decisions.length, 1)
      const [row] = records.decisions
      assert.equal(row.decisionId, 'choice')
      assert.equal(row.workflowId, workflowId)
      assert.equal(row.source, bind.mapping.source)
      assert.equal(row.documentRevision, 7)
      assert.equal(row.revision, 2)
      assert.equal(row.value.question, decision.question)
      assert.equal(row.value.status, 'partial')
      assert.equal(row.value.pending, true)
      assert.equal(row.value.result.excluded, 'Use page two?')
      assert.ok(row.episode)
      if (previous) assert.deepEqual(row, previous.decision)
    } else {
      assert.deepEqual(records.decisions, [])
      assert.equal(JSON.stringify(records).includes(decision.question), false)
    }
    assert.ok(windows.S)
    assert.equal(Object.hasOwn(windows, 'T'), false)
    assert.deepEqual(windows.tickets ?? [], [])
  } else {
    assert.equal(records.decisions.length, 1)
    assert.equal(records.decisions[0].decisionId, 'choice')
    assert.deepEqual(records.decisions[0].value, decision)
    assert.equal(windows.T.used, 1)
    assert.equal(windows.tickets.length, 1)
    const [ticket] = windows.tickets
    assert.equal(ticket.workflowId, workflowId)
    assert.equal(ticket.localTicketId, localTicketId)
    assert.equal(ticket.held, true)
    assert.equal(ticket.generation, 2)
  }
  const view = await rpc('readSession', { sessionId: child })
  assert.deepEqual(view.instance, instance)
  assert.deepEqual(view.assignment, previous ? { workflowId: null, ticketIds: [] } : grant)
  const notices = agent.session.ownEvents().filter(({ type, data }) => type === 'user/message'
    && data.source.kind === 'subagent-settled' && data.source.senderSessionId === child)
  assert.equal(notices.length, 1)
  const { id, source, content } = notices[0].data
  assert.equal(source.stopReason, 'completed')
  assert.equal(content.at(-1).text, 'done')
  if (previous) {
    assert.deepEqual(records.taskReferences[0], previous.task)
    assert.equal(id, previous.noticeId)
    return
  }
  return { instance, task: records.taskReferences[0], decision: records.decisions[0], ticket: windows.tickets?.[0], noticeId: id }
}

export async function install(ctx, file, expected) {
  const result = await ctx.pluginManager.installBundle(join(process.cwd(), file))
  const { application, restartReason, changed } = result
  assert.equal(result.bundle, bundle, JSON.stringify({ application, restartReason, changed }))
  assert.equal(result.version, expected)
  assert.equal(result.packageResult.exitCode, 0)
  const profile = ctx.profileContext.dir
  const manifest = JSON.parse(await readFile(join(profile, 'package.json'), 'utf8'))
  assert.deepEqual(manifest.dsh.profile.bundles.filter(name => name === bundle), [bundle])
  const root = join(profile, 'node_modules', bundle)
  assert.equal(JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version, expected)
  if (expected === version) assert.ok((await readFile('package/lib/bridge.js')).equals(await readFile(join(root, 'lib/bridge.js'))))
  return { application, restartReason, changed }
}

async function verifyNative(ctx, rpc) {
  await ready(ctx)
  await verifyInstalledArchive(ctx)
  const state = await rpc('readLoader', {})
  assert.equal(state.startup, false)
  assert.equal(state.next, false)
  assert.deepEqual(Object.keys(state.presets).sort(), ['cordis', 'ptc', 'standard'])
  for (const row of Object.values(state.presets)) assert.equal(row.current, 'native')
}

async function verifySlots(rpc, sessionId, used) {
  const { deliveryMap: map } = await rpc('readSession', { sessionId })
  assert.equal(map.configuration, 1)
  assert.equal(map.sources[0].revision, 1)
  assert.equal(map.sources[0].status, 'current')
  assert.equal(map.progress.inProgress, 8)
  assert.equal(map.progress.blocked, 1)
  assert.equal(map.used, used)
}

// Use well-formed old requests at the live revision. Authorization failures or
// stale commands alone cannot establish that the write endpoints are gone.
async function verifyReadOnly(rpc, call, saved, revision) {
  const { before, output } = await call({ name: 'workflows_record', args: { request: { action: 'read' } } })
  assert.equal(JSON.parse(output).revisions.business, revision)
  const record = before.tools.find(tool => tool.name === 'workflows_record')
  assert.ok(before.tools.some(tool => tool.name === 'workflows_assign'))
  assert.doesNotMatch(JSON.stringify(record.parameters), /"apply"|put-workflow|put-task-reference/)
  const command = { action: 'put-workflow', workflowId: 'after', operationId: 'after-upgrade',
    expectedRevision: revision, value: { title: 'New workflow', axes: [] } }
  const retired = await call({ name: 'workflows_record', args: { request: { action: 'apply', command } } }, undefined, true)
  assert.match(retired.output, /request[.]action.*read, detail, or help/)
  await assert.rejects(rpc('applyInstrument', { sessionId: saved.session, command }), {
    code: 'gateway/invocation-unavailable', endpoint: 'workflowsControls/applyInstrument',
  })
  const denied = await call({ name: 'workflows_assign', args: { request: { sessionId: saved.child, ...grant } } }, undefined, true)
  assert.match(denied.output, /invalid-input|Invalid request/)
}

export async function exercise(ctx, { oldVersion, phase, saved }, load) {
  const documents = ['0.30.0', '0.31.0', '0.32.0'].includes(oldVersion)
  const slots = oldVersion === '0.31.0' || oldVersion === '0.32.0'
  const checksAuthoring = documents || ['0.26.0', '0.27.0', '0.27.1', '0.28.0', '0.29.0', '0.29.1', '0.29.2'].includes(oldVersion)
  const supportsClosedUses = checksAuthoring || ['0.19.0', '0.20.0', '0.21.0', '0.22.0', '0.24.0', '0.25.0', '0.25.1'].includes(oldVersion)
  const supportsInbox = supportsClosedUses || oldVersion === '0.18.0' || oldVersion === '0.18.1'
  const supportsDelivery = supportsInbox || oldVersion === '0.17.0'
  assert.ok(supportsDelivery || oldVersion === '0.16.0')
  assert.match(ctx.webServer.getOrigin(), /^http:\/\/127\.0\.0\.1:\d+$/)
  const rpc = operatorGateway(ctx)
  let result
  if (phase === 'install') {
    result = await install(ctx, `lmgatex-dsh-workflows-${oldVersion}.tgz`, oldVersion)
  } else if (phase === 'disable') {
    const stopped = await ctx.pluginManager.setBundleEnabled(bundle, false)
    assert.equal(stopped.changed, true)
    result = { application: stopped.application }
  } else if (phase === 'install-disabled' || phase === 'verify-disabled') {
    const entry = (await ctx.pluginManager.listBundles()).find(row => row.name === bundle)
    assert.equal(entry?.enabled, false)
    assert.equal(entry.installed, true)
    if (phase === 'install-disabled') {
      assert.equal(entry.version, oldVersion)
      const installed = await ctx.pluginManager.installBundle(join(process.cwd(), 'workflows.tgz'), { enabled: false })
      assert.equal(installed.packageResult.exitCode, 0)
      assert.equal(installed.version, version)
      result = { application: installed.application }
    } else {
      assert.equal(entry.version, version)
      const installed = join(ctx.profileContext.dir, 'node_modules', bundle, 'lib/host.js')
      assert.ok((await readFile(installed)).equals(await readFile('package/lib/host.js')))
      result = { disabled: true }
    }
  } else if (phase === 'seed') {
    await ready(ctx)
    assert.equal(ctx.pluginPackages.packageOf(bundle, ctx.baseUrl).version, oldVersion)
    const workspace = await configure(ctx, rpc)
    await rpc('savePolicy', { expectedRevision: 0, intent: { policyVersion: 2, extensionEnabled: true, defaults: {},
      workspaceOverrides: { [workspace]: { workspace: { enabled: true }, ticketProgress: { enabled: true },
        pendingDecisions: { enabled: true }, windows: { enabled: true, ticketWindowSize: 2, runningSubagentLimit: 2 } } } } })
    if (supportsInbox) {
      await rpc('saveInboxSettings', { input: { workspaceId: workspace, enabled: false, expectedRevision: 0 } })
      await rpc('saveInboxSettings', { input: { workspaceId: null, enabled: true, expectedRevision: 1 } })
    }
    const run = await driver(ctx, load)
    let selected, child, state, delivery, closed
    const revoked = supportsDelivery ? await revokeDelivery(ctx, rpc, run) : undefined
    const session = await run('standard', undefined, async (turn, agent) => {
      const selection = await calls(turn, agent)(use({ action: 'select', skill: 'review', reason: 'Read back',
        expectedRevision: 0, operationId: 'before' }))
      assert.ok(section(selection.after).includes(body('review')))
      selected = JSON.parse(selection.output).use
      assert.equal(selected.skill, 'review')
      if (supportsClosedUses) {
        assert.ok(sources(selection.after, 'workflows-skill-use').some(m => m.source.formatVersion === (oldVersion === '0.19.0' ? 1 : 2)))
        const call = calls(turn, agent)
        const extra = await call(use({ action: 'select', skill: 'editor', reason: 'Archive a completed use',
          expectedRevision: 1, operationId: 'prior-editor' }))
        await call(use({ action: 'end', useId: JSON.parse(extra.output).use.useId, expectedRevision: 2, operationId: 'prior-end' }))
        closed = JSON.parse((await call(use({ action: 'list', state: 'closed' }))).output)
        assert.deepEqual(closed.uses.map(row => row.skill), ['editor'])
      }
      child = await seed(ctx, agent, calls(turn, agent), documents)
      state = await observe(rpc, agent, child, documents)
      if (supportsDelivery) delivery = await seedDelivery(ctx, rpc, agent, state, child, documents)
      if (slots) {
        const call = calls(turn, agent)
        await bindDocument('project', async (name, request) => JSON.parse((await call({ name, args: { request } })).output))
        await verifySlots(rpc, agent.id, oldVersion === '0.31.0' ? 9 : 8)
      }
    })
    result = { workspace, session, selected, child, state, delivery, revoked, closed }
  } else if (phase === 'upgrade') {
    if (sameEngine(oldVersion)) {
      await ready(ctx)
      const entry = (await ctx.pluginManager.listBundles()).find(row => row.name === bundle)
      assert.ok(entry?.enabled && entry.installed && !entry.error)
      assert.equal(entry.version, oldVersion)
      assert.equal(ctx.pluginPackages.packageOf(bundle, ctx.baseUrl).version, oldVersion)
    } else await verifyRefusal(ctx, oldVersion)
    result = await install(ctx, 'workflows.tgz', version)
    if (sameEngine(oldVersion)) {
      // An already mounted same-engine package can remain in the SDK inventory
      // for this boot. Check disk in install(), then verify the actual product
      // and the new endpoint on BOTH cold starts, not from this receipt.
      result.runningInventory = ctx.pluginPackages.packageOf(bundle, ctx.baseUrl).version
      assert.ok([oldVersion, version].includes(result.runningInventory))
    } else if (result.application === 'applied') await verifyNative(ctx, rpc)
  } else {
    assert.ok(phase === 'cold' || phase === 'reopen')
    await verifyNative(ctx, rpc)
    assert.equal(ctx.pluginPackages.packageOf(bundle, ctx.baseUrl).version, version)
    if (checksAuthoring) {
      const view = await rpc('authoringSession', { request: { action: 'read', workspaceId: saved.workspace } })
      assert.deepEqual(view, { revision: 0, pending: false })
      const status = await rpc('authoringSession', { request: { action: 'status', sessionId: saved.session } })
      assert.equal(status.active, false)
    }
    for (const workspaceId of [null, saved.workspace]) {
      const settings = await rpc('readInboxSettings', { input: { workspaceId } })
      assert.equal(settings.workspaceId, workspaceId)
      if (supportsInbox) {
        assert.equal(settings.revision, 2)
        assert.equal(settings.source, workspaceId === null ? 'global' : 'workspace')
        assert.equal(settings.enabled, workspaceId === null)
        assert.equal(settings.configured, workspaceId === null)
        continue
      }
      assert.equal(settings.source, 'global')
      assert.equal(settings.enabled, workspaceId === null ? false : null)
      assert.equal(settings.configured, false)
      assert.equal(settings.effective, false)
      assert.equal(settings.reason, 'off')
    }
    const run = await driver(ctx, load)
    await run('standard', saved.session, async (turn, agent) => {
      await observe(rpc, agent, saved.child, documents, saved.state)
      if (supportsDelivery) await restoreDelivery(rpc, saved, slots)
      if (slots) await verifySlots(rpc, agent.id, 8)
      const call = calls(turn, agent)
      const prior = await call(use({ action: 'operation', operationId: 'before' }))
      assert.deepEqual(JSON.parse(prior.output).use, saved.selected)
      assert.equal(section(prior.before).split(body('review')).length, 2)
      if (supportsClosedUses) {
        assert.ok(sources(prior.before, 'workflows-skill-use').every(m => m.source.formatVersion === 2))
        assert.doesNotMatch(section(prior.before), /BEGIN-editor/)
        assert.deepEqual(JSON.parse((await call(use({ action: 'list', state: 'closed' }))).output), saved.closed)
        assert.deepEqual(JSON.parse((await call(use({ action: 'check', required: ['review'] }))).output), { status: 'complete' })
      }
      const names = prior.before.tools.map(tool => tool.name)
      assert.ok(names.includes('workflows_skill_use'))
      for (const retired of ['workflows_window', 'workflows_decision', 'workflows_resource', 'workflows_worktree']) {
        assert.equal(names.includes(retired), false, retired)
      }
      if (documents) await mapQuestion(call, true)
      await verifyReadOnly(rpc, call, saved, documents ? 2 : 3)
      if (phase === 'cold') return
      const ended = await call(use({ action: 'end', useId: saved.selected.useId, expectedRevision: saved.closed?.revision ?? 1, operationId: 'after' }))
      assert.equal(JSON.parse(ended.output).status, 'ended')
      assert.ok(section(ended.after).includes(body('review')))
      assert.match(section(ended.after), /review: last use ended/)
      assert.deepEqual(JSON.parse((await call(use({ action: 'list' }))).output).uses, [])
    })
    result = { restored: true }
  }
  const closed = once(process, 'disconnect')
  process.send(result)
  await closed
}
