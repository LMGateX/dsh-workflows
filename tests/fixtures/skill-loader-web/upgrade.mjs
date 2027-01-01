import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { dshVersion, workflowsVersion } from '../../../scripts/lib/release.mjs'
import { mapping, writeDocument } from './delivery-document.mjs'
import { restoreHistory, seedHistory, interruptCleanup, verifyInterruptedCleanup } from './upgrade-history.mjs'
import { hasRoleReminders, hasUserBindings, sameEngine, upgradeHost } from './upgrade-host.mjs'
import { body, calls, configure, driver, program, section, skill, sources, text, use } from './consumption-agent.mjs'
import { sdk } from './consumption-policy.mjs'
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
const documentGrant = { workflowId: 'flow', ticketIds: ['legacy'] }
const documentHandle = { workflowId: 'flow', localTicketId: 'legacy' }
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

function checkReceipt(receipt, replayed) {
  assert.equal(receipt.appliedRevision, 1)
  assert.equal(receipt.configuration, 1)
  assert.equal(receipt.replayed, replayed)
}

// From 0.34.0 the operator binds both originals without a task assignment.
const bindDelivery = { action: 'map', kind: 'delivery', operationId: 'bind', expectedRevision: 0, mapping }
async function seedUserBindings(ctx, rpc, agent) {
  await writeFile(join('project', bind.mapping.source), document, { flag: 'wx' })
  await writeDocument('project')
  for (const request of [bind, bindDelivery]) {
    checkReceipt(await rpc('documentMapping', { sessionId: agent.id, request }), false)
  }
  return settle(ctx, agent, 'reviewer')
}

// 0.37.0 restored the model tool. Its control binding belongs to another
// session: the old reader explicitly forbids combining it with a row table.
const bindControl = { ...bindDelivery, operationId: 'bind-control',
  mapping: { mode: 'control', workflowId: 'flow', batch: 'B08', source: 'control.yaml' } }

async function verifyControl(rpc, sessionId) {
  const { deliveryMap: view } = await rpc('readSession', { sessionId })
  assert.deepEqual([view.mode, view.configuration, view.progress, view.used], ['control', 1, null, null])
  assert.deepEqual(view.sources.map(s => [s.source, s.revision, s.status]), [['control.yaml', 1, 'current']])
  assert.deepEqual(view.rows.map(r => [r.node, r.title, r.stage, r.status, r.owner]), [
    ['D01', 'Layout', 'claimed', 'reference', null],
  ])
}

async function seedControl(rpc, turn, agent) {
  await writeFile(join('project', bindControl.mapping.source), [
    'schema: delivery-reference/1', 'source: P', 'role: P', 'actor: Editor', 'plan: B08', 'events:',
    '- published_in: 1', '  items:',
    '  - {seq: 1, id: P:1, kind: display, node: D01, label: Layout}',
    '  - {seq: 2, id: P:2, kind: claimed, node: D01, scan: M:1}',
  ].join('\n'), { flag: 'wx' })
  const step = await calls(turn, agent)({ name: 'workflows_mapping', args: { request: bindControl } })
  assert.match(sdk(step.before), /^tools\.workflows_mapping:/m)
  checkReceipt(JSON.parse(step.output), false)
  await verifyControl(rpc, agent.id)
}

// Read each old source in one configuration turn. Rely on the real guide
// result, not on declarations in a previous request or a fixture tool.
async function verifyUserBindings(turn, agent, bindings, slash = false) {
  const ptc = agent.session.header.agentPreset === 'ptc'
  const visible = request => ptc ? /^tools\.workflows_mapping:/m.test(sdk(request))
    : request.tools.some(t => t.name === 'workflows_mapping')
  const read = ptc ? program('inspect((await tools.skill({ name: "workflows-mapping" })).content)') : skill('workflows-mapping')
  const queries = bindings.map(({ kind }) => {
    const args = { request: { action: 'mapped', kind } }
    return ptc ? program(`inspect(JSON.stringify(await tools.workflows_mapping(${JSON.stringify(args)})))`)
      : { name: 'workflows_mapping', args }
  })
  // /name is committed during pre-step. Advance one real tool step before
  // using the new declaration; do not insert another user request.
  const script = slash ? [use({ action: 'list' }), ...queries,
    { name: 'workflows_mapping', args: { request: { action: 'end' } } }] : [read, ...queries]
  const steps = await turn(script, slash ? '/workflows-mapping' : 'Inspect the configured sources.')
  assert.equal(visible(steps[0]), false)
  const catalog = sources(steps[0], 'skill-catalog').at(-1).source.entries
  assert.equal(catalog.filter(entry => entry.name === 'workflows-mapping').length, 1)
  const output = request => {
    const result = request.messages.findLast(m => m.role === 'tool')
    assert.equal(result?.isError, false)
    return text(result)
  }
  if (slash) {
    const guide = sources(steps[0], 'skill-invocation').findLast(m => m.source.name === 'workflows-mapping')
    assert.ok(guide)
    assert.match(text(guide), /workflows_mapping/)
    output(steps[1])
  } else assert.match(output(steps[1]), /workflows_mapping/)
  for (const [i, { kind, mapping }] of bindings.entries()) {
    assert.equal(visible(steps[i + 1]), true)
    const page = JSON.parse(output(steps[i + 2]))
    assert.equal(page.documentKind, kind)
    assert.equal(page.configuration, 1)
    assert.equal(page.next, null)
    assert.deepEqual(page.sources.map(row => [row.source, row.status]), [[mapping.source, 'current']])
    if (kind === 'decisions') assert.equal(page.sources[0].mapping.fields.id, mapping.fields.id)
    else if (mapping.mode === 'control') assert.equal(page.sources[0].mapping.mode, 'control')
    else assert.deepEqual(page.sources[0].mapping.handles, mapping.handles)
  }
  if (slash) {
    assert.equal(visible(steps.at(-2)), true)
    const ended = JSON.parse(output(steps.at(-1)))
    assert.equal(ended.action, 'end')
    assert.equal(ended.tool, 'workflows_mapping')
    assert.equal(visible(steps.at(-1)), false)
  }
  assert.equal(visible((await turn()).before), false)
}

// These operations run exclusively on the archived package. 0.33.0 needs
// document-backed grants; older versions still use the original registry.
async function seed(ctx, agent, call, documents, fromDocuments) {
  const apply = (expectedRevision, command) => call({ name: 'workflows_record', args: { request: { action: 'apply',
    command: { workflowId, expectedRevision, operationId: command.action, ...command } } } })
  if (!fromDocuments) {
    await apply(0, { action: 'put-workflow', value: { title: 'Upgrade', axes: [] } })
    await apply(1, { action: 'put-task-reference', localTicketId, value: reference })
  }
  if (documents) {
    await writeFile(join('project', bind.mapping.source), document, { flag: 'wx' })
    checkReceipt(JSON.parse((await call({ name: 'workflows_mapping', args: { request: bind } })).output), false)
  } else {
    await apply(2, { action: 'put-decision', decisionId: 'choice', value: decision })
    await call(windowAction('reserve', 'hold'))
    await call(windowAction('release', 'release', 1))
    await call(windowAction('reacquire', 'next', 1))
  }
  if (fromDocuments) await bindLegacyDocument(call)
  const child = await settle(ctx, agent, 'reviewer')
  await call({ name: 'workflows_assign', args: { request: { sessionId: child, ...(fromDocuments ? documentGrant : grant) } } })
  return child
}

async function bindLegacyDocument(call) {
  await writeDocument('project')
  const legacy = async request => JSON.parse((await call({ name: 'workflows_mapping', args: { request } })).output)
  const receipt = await legacy({ action: 'map', operationId: 'bind', expectedRevision: 0, mapping })
  checkReceipt(receipt, false)
  const page = await legacy({ action: 'mapped' })
  assert.equal(page.configuration, 1)
  assert.equal(page.sources.length, 1)
  assert.equal(page.sources[0].source, mapping.source)
  assert.equal(page.sources[0].status, 'current')
  assert.equal(page.next, null)
  for (const result of [receipt, page]) {
    assert.doesNotMatch(JSON.stringify(result), /"(?:rows|nodes|used|capacity|available|progress|counts|pending|stage|question|answer|events)":/)
  }
}

// Read the authorized copy on the original CLI too. A new package must neither
// publish old identities as current work nor silently regenerate the history.
async function historicalIdentity(rpc, sessionId) {
  const send = request => rpc('historyAction', { sessionId, request })
  const historyIds = []
  for (const kind of ['workflow', 'task-reference']) {
    const { rows } = await send({ action: 'query', query: { kind } })
    assert.equal(rows.length, 1, kind)
    historyIds.push(rows[0].historyId)
  }
  const { rows } = await send({ action: 'detail', historyIds })
  assert.equal(rows[0].snapshot.title, 'Upgrade')
  const { locator, source, label } = rows[1].snapshot
  assert.deepEqual({ locator, source, label }, reference)
  return rows
}

// Independent operator reads must succeed before installation and on cold restart.
async function observe(rpc, agent, child, { documents, fromDocuments, userBound }, previous) {
  const sessionId = agent.id
  const { records, windows, instance, policyGrants } = await rpc('readSession', { sessionId })
  assert.equal(records.businessRevision, fromDocuments ? 0 : documents ? 2 : 3)
  assert.equal(records.tickets.length, 0)
  if (fromDocuments || previous) {
    assert.deepEqual(records.taskReferences, [])
    assert.deepEqual(records.workflows, [])
    assert.doesNotMatch(JSON.stringify(records), /board:review-item/)
  } else {
    assert.equal(records.taskReferences.length, 1)
    assert.equal(records.taskReferences[0].localTicketId, localTicketId)
    assert.deepEqual(records.taskReferences[0].value, reference)
  }
  if (previous) {
    assert.deepEqual(instance, previous.instance)
    assert.deepEqual(policyGrants.grants, [])
  }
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
  if (previous || userBound) assert.equal(Object.hasOwn(view, 'assignment'), false)
  else assert.deepEqual(view.assignment, fromDocuments ? documentGrant : grant)
  const notices = agent.session.ownEvents().filter(({ type, data }) => type === 'user/message'
    && data.source.kind === 'subagent-settled' && data.source.senderSessionId === child)
  assert.equal(notices.length, 1)
  const { id, source, content } = notices[0].data
  assert.equal(source.stopReason, 'completed')
  assert.equal(content.at(-1).text, 'done')
  const identity = fromDocuments ? [] : await historicalIdentity(rpc, sessionId)
  if (previous) {
    assert.deepEqual(identity, previous.identity)
    assert.equal(id, previous.noticeId)
    return
  }
  return { instance, businessRevision: records.businessRevision, identity,
    decision: records.decisions[0], ticket: windows.tickets?.[0], noticeId: id }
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
  assert.deepEqual(Object.keys(state.presets).sort(), ['ptc', 'standard'])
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

// An upgrade must withdraw old guidance from the request, not erase its original event.
export function verifyRetiredReminder(agent, request, marker) {
  assert.ok(agent.session.ownEvents().some(e => e.type === 'user/message' && e.data.source?.kind === 'runtime-context'
    && marker.test(text(e.data))))
  const snapshots = sources(request, 'runtime-context').filter(m => m.source.form === 'snapshot')
  assert.ok(snapshots.length)
  for (const message of snapshots) {
    assert.ok(!message.source.sections.some(s => s.name === 'workflows-personal-role' || s.name === 'workflows-role-event'))
    assert.doesNotMatch(text(message), marker)
  }
}

// Check registration as well as actual declarations: a hidden tool is not enough.
function verifySurface(ctx, agent, request) {
  const ptc = agent.session.header.agentPreset === 'ptc'
  const declarations = ptc ? sdk(request) : JSON.stringify(request.tools)
  const names = ptc ? declarations.split('\n').map(line => /^tools\.(workflows_\w+):/.exec(line)?.[1])
    : request.tools.map(tool => tool.name)
  assert.ok(names.includes('workflows_skill_use'))
  assert.ok(names.includes('workflows_recommendation'))
  assert.ok(!names.includes('workflows_mapping'))
  assert.equal(ctx.tools.getRegistration('workflows_mapping', agent), undefined)
  for (const key of ['window', 'decision', 'resource', 'worktree', 'record', 'assign', 'delegate', 'responsibility',
    'team', 'audit', 'role', 'controls', 'history']) {
    const name = 'workflows_' + key
    assert.equal(declarations.includes(name), false, name)
    assert.equal(ctx.tools.getRegistration(name, agent), undefined, name)
  }
}

async function verifyCutover(rpc, call, saved) {
  const sessionId = saved.session
  const command = { action: 'put-workflow', workflowId: 'after', operationId: 'after-upgrade',
    expectedRevision: saved.state.businessRevision, value: { title: 'New workflow', axes: [] } }
  await call({ name: 'workflows_record', args: { request: { action: 'apply', command } } }, undefined, true)
  const scope = saved.history ? documentGrant : grant
  await call({ name: 'workflows_assign', args: { request: { sessionId: saved.child, ...scope } } }, undefined, true)
  if (saved.history) {
    const { policy, draft } = saved.history
    const request = { action: 'save', expectedRevision: policy.revision, intent: draft }
    await call({ name: 'workflows_controls', args: { request } }, undefined, true)
  }
  for (const [method, args] of [
    ['applyInstrument', { sessionId, command }],
    ['grantPolicy', { sessionId, enabled: false, expectedRevision: saved.history?.grants.revision ?? 0 }],
    ['responsibility', { input: { sessionId, request: saved.delivery?.report ?? { action: 'list' } } }],
    ['readSupervisionConfig', {}], ['saveSupervisionConfig', {}],
  ]) await assert.rejects(rpc(method, args), { code: 'gateway/invocation-unavailable', endpoint: 'workflowsControls/' + method })
}

export async function exercise(ctx, { oldVersion, phase, saved }, load) {
  const userBound = hasUserBindings(oldVersion)
  const fromDocuments = userBound || oldVersion === '0.33.0'
  const slots = fromDocuments || oldVersion === '0.31.0' || oldVersion === '0.32.0'
  const documents = slots || oldVersion === '0.30.0'
  const schema = { documents, fromDocuments, userBound }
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
    const reviewMetadata = hasRoleReminders(oldVersion) ? 'metadata:\n  dsh-workflows-role-context: REVIEW_REMINDER\n' : ''
    const workspace = await configure(ctx, rpc, { reviewMetadata })
    await rpc('savePolicy', { expectedRevision: 0, intent: { policyVersion: 2, extensionEnabled: true, defaults: {},
      workspaceOverrides: { [workspace]: { workspace: { enabled: true }, ticketProgress: { enabled: true },
        pendingDecisions: { enabled: true }, windows: { enabled: true, ticketWindowSize: 2, runningSubagentLimit: 2 } } } } })
    if (supportsInbox) {
      await rpc('saveInboxSettings', { input: { workspaceId: workspace, enabled: false, expectedRevision: 0 } })
      await rpc('saveInboxSettings', { input: { workspaceId: null, enabled: true, expectedRevision: 1 } })
    }
    const run = await driver(ctx, load)
    const cleanup = oldVersion === '0.32.0' ? await interruptCleanup(ctx, rpc, run) : undefined
    let selected, child, state, delivery, closed, history
    const revoked = supportsDelivery ? await revokeDelivery(ctx, rpc, run, userBound) : undefined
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
      const call = calls(turn, agent)
      if (hasRoleReminders(oldVersion)) {
        const role = await call({ name: 'workflows_role', args: { request: { action: 'select', skill: 'review' } } })
        const context = sources(role.after, 'runtime-context').at(-1)
        assert.ok(context.source.sections.some(s => s.name === 'workflows-personal-role' && s.text.includes('REVIEW_REMINDER')))
        assert.match(text(context), /REVIEW_REMINDER/)
      }
      if (userBound) child = await seedUserBindings(ctx, rpc, agent)
      else child = await seed(ctx, agent, call, documents, fromDocuments)
      state = await observe(rpc, agent, child, schema)
      if (supportsDelivery) delivery = await seedDelivery(ctx, rpc, agent, state, child, {
        documents, documentHandle: fromDocuments ? documentHandle : undefined, inboxOnly: userBound,
      })
      if (slots) {
        if (!fromDocuments) await bindLegacyDocument(call)
        await verifySlots(rpc, agent.id, oldVersion === '0.31.0' ? 9 : 8)
      }
      if (oldVersion === '0.33.0') history = await seedHistory(rpc, agent.id, workspace, call)
    })
    const ptc = oldVersion === '0.33.0' ? await run('ptc', undefined, async (turn, agent) => {
      const { before } = await calls(turn, agent)({ name: 'workflows_record', args: { request: { action: 'read' } } })
      assert.match(sdk(before), /^tools\.workflows_record:/m)
    }) : undefined
    const control = oldVersion === '0.37.0'
      ? await run('ptc', undefined, (turn, agent) => seedControl(rpc, turn, agent)) : undefined
    result = { workspace, session, selected, child, state, delivery, revoked, closed, history, cleanup, control, ptc }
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
      await observe(rpc, agent, saved.child, schema, saved.state)
      if (supportsDelivery) await restoreDelivery(rpc, saved)
      if (slots) await verifySlots(rpc, agent.id, 8)
      const call = calls(turn, agent)
      const prior = await call(use({ action: 'operation', operationId: 'before' }))
      const receipt = JSON.parse(prior.output)
      assert.deepEqual(receipt.use, saved.selected)
      assert.equal(receipt.current, 'active')
      assert.equal(section(prior.before).split(body('review')).length, 2)
      if (supportsClosedUses) {
        assert.ok(sources(prior.before, 'workflows-skill-use').every(m => m.source.formatVersion === 2))
        assert.doesNotMatch(section(prior.before), /BEGIN-editor/)
        assert.deepEqual(JSON.parse((await call(use({ action: 'list', state: 'closed' }))).output), saved.closed)
        assert.deepEqual(JSON.parse((await call(use({ action: 'check', required: ['review'] }))).output), { status: 'complete' })
      }
      if (documents) checkReceipt(await rpc('documentMapping', { sessionId: agent.id, request: bind }), true)
      if (userBound) {
        checkReceipt(await rpc('documentMapping', { sessionId: agent.id, request: bindDelivery }), true)
        if (hasRoleReminders(oldVersion)) verifyRetiredReminder(agent, prior.before, /REVIEW_REMINDER/)
        await verifyUserBindings(turn, agent, [bind, bindDelivery], oldVersion === '0.37.0' && phase === 'reopen')
      }
      verifySurface(ctx, agent, prior.before)
      await verifyCutover(rpc, call, saved)
      if (saved.history) await restoreHistory(rpc, saved)
      if (saved.cleanup) await verifyInterruptedCleanup(rpc, saved.cleanup)
      if (phase === 'cold') return
      const ended = await call(use({ action: 'end', useId: saved.selected.useId, expectedRevision: saved.closed?.revision ?? 1, operationId: 'after' }))
      assert.equal(JSON.parse(ended.output).status, 'ended')
      assert.ok(section(ended.after).includes(body('review')))
      assert.match(section(ended.after), /review: last use ended/)
      assert.deepEqual(JSON.parse((await call(use({ action: 'list' }))).output).uses, [])
    })
    if (saved.control) await run('ptc', saved.control, async (turn, agent) => {
      await verifyControl(rpc, agent.id)
      checkReceipt(await rpc('documentMapping', { sessionId: agent.id, request: bindControl }), true)
      await verifyUserBindings(turn, agent, [bindControl])
    })
    if (saved.ptc) await run('ptc', saved.ptc, async (turn, agent) => {
      const start = agent.session.ownEvents().length
      const { before, result } = await turn(program('await tools.workflows_record({ request: { action: "read" } })'))
      verifySurface(ctx, agent, before)
      assert.equal(result.isError, true)
      assert.equal(agent.session.ownEvents().slice(start).some(e => e.type === 'tool/ptc-dispatch'), false)
    })
    result = { restored: true }
  }
  const closed = once(process, 'disconnect')
  process.send(result)
  await closed
}
