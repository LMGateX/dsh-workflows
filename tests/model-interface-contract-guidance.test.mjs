import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import ts from 'typescript'
import { mountedFixture, policy } from './fixtures/runtime-host.mjs'

test('record publishes identity-only declarations and rejects legacy writes', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const description = f.ctx.tools.get('workflows_record', f.root).description
  const { contract } = (await f.execute('workflows_record', { request: { action: 'help' } })).value
  assert.ok(contract.includes('references?: string[]'))
  assert.equal(description.split('Delivery nodes: localTicketId=mapped handle (B07/D20), not requirement ID.').length, 2)
  assert.doesNotMatch(description + contract, /put-ticket|put-decision|set-decision-view|set-task-progress|adopt-decision|window-ticket|worktree-binding|status-count/)
  assert.match(contract, /axes: \[\]/)
  assert.match(description, /put-\* declares this operation’s references without merging history/u)
  const before = f.snapshotUnits()
  for (const command of [
    { action: 'put-workflow', value: { title: 'x', axes: [{ axisKey: 'a', label: 'a', counting: 'exclusive', statuses: [{ statusKey: 's', label: 's' }] }] } },
    { action: 'put-ticket', localTicketId: 'x', value: { title: 'legacy', statuses: {} } },
    { action: 'put-decision', decisionId: 'x', value: { question: 'Proceed?', status: 'pending' } },
    { action: 'set-decision-view', decisionId: 'x', value: { read: true, hidden: false } },
    { action: 'set-task-progress', localTicketId: 'x', value: { status: 'in-progress' } },
    { action: 'adopt-decision-recommendation', decisionId: 'x', value: { optionKey: 'A', decisionRevision: 1, policyEpochId: 'a', policyRevision: 1 } },
  ]) {
    const request = { action: 'apply', command: { workflowId: 'flow', operationId: 'op', expectedRevision: 0, ...command } }
    const result = await f.execute('workflows_record', { request })
    assert.equal(result.isError, true, command.action)
    assert.match(result.error.message, /put-workflow/)
  }
  assert.deepEqual(f.snapshotUnits(), before)
})

test('all mounted tools expose only their own action contract and share truthful output guidance', async t => {
  const f = await mountedFixture(t, { delegate: true })
  const description = name => f.ctx.tools.get(name).description
  for (const name of ['controls', 'record', 'mapping', 'assign', 'history', 'delegate']) {
    const text = description('workflows_' + name)
    assert.match(text, /representationVersion:2/u)
    if (['mapping', 'assign', 'delegate'].includes(name)) {
      assert.match(text, /bounded receipt/u)
      assert.doesNotMatch(text, /canonical JSON/u)
    } else {
      assert.match(text, /next.*tool.*request/u)
      assert.match(text, /workflows_record.*detail/u)
    }
    if (name === 'record') assert.match(text, /canonical JSON.*UTF-8/u)
    assert.doesNotMatch(text, /Read queries use query=/u)
    assert.match(text, /Action contract:/u)
  }
  assert.match(description('workflows_controls'), /complete sparse intent replacement, not a patch/u)
  assert.match(description('workflows_controls'), /completeIntent:false/u)
  assert.match(description('workflows_controls'), /same policy revision/u)
  assert.match(description('workflows_controls'), /Never .*self-grant/u)
  await f.saveEnabledFixturePolicy(policy())
  const { contract } = (await f.execute('workflows_controls', { request: { action: 'help' } })).value
  assert.match(contract, /false explicitly disables/u)
  assert.match(contract, /null is not an inheritance marker/u)
  const mapped = (await f.execute('workflows_mapping', { request: { action: 'help' } })).value.contract
  assert.match(mapped, /action:"map".*action:"unmap".*action:"adopt"/)
  assert.match(mapped, /kind:"decisions"/)
  assert.match(mapped, /fields may rename [^.]*challenge[^.]*personalConfirmation/)
  assert.doesNotMatch(mapped, /generation|workflows_window|action:"sync"/)
  assert.match(description('workflows_history'), /coordinator-only/u)
  assert.match(description('workflows_history'), /cursor unchanged/u)
  assert.ok(description('workflows_assign').includes('ticketIds: string[]'))
})

test('delivery tool contracts use their own cursors and exact revisions, never old content locators', async () => {
  const { modelToolDescription } = await import('../src/model-tool-contract.ts')
  const facts = modelToolDescription('workflows_responsibility', 'Responsibilities')
  const inbox = modelToolDescription('workflows_inbox', 'Returns')
  for (const text of [facts, inbox]) {
    assert.match(text, /representationVersion:2/u)
    assert.match(text, /cursor.*next/u)
    assert.doesNotMatch(text, /workflows_record|locator|configureDelivery/u)
  }
  for (const key of ['propose', 'decide', 'inquire', 'capabilities', 'delivery', 'expectedProposalRevision', 'partialException', 'link', 'supersede', 'expectedDelegationVersion', 'expectedExceptionRevision', 'rechecked', 'versionRef', 'partialRow', 'partialLink']) assert.ok(facts.includes(key), key)
  assert.doesNotMatch(facts, /generation/i)
  for (const key of ['versions', 'expectedStateRevision', 'current', 'pending', 'done', 'refreshFailed', 'UTF-8']) assert.ok(inbox.includes(key), key)
  assert.match(inbox, /"action":"list"/u)
  assert.match(inbox, /excludeVersions[?]:[{]itemId:string,version:string[}]/u)
  assert.match(inbox, /never both/u)
  assert.match(inbox, /keep the same filter/u)
  for (const field of ['delivery=uncertain', 'replyTo.agent', 'bodyRef']) assert.ok(inbox.includes(field), field)
})

test('published read examples execute through typed and rendered mounted tools', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  for (const name of ['workflows_controls', 'workflows_record', 'workflows_mapping']) {
    const result = await f.execute(name, { request: { action: name === 'workflows_mapping' ? 'mapped' : 'read' } })
    assert.notEqual(result.isError, true, JSON.stringify(result))
    const rendered = result.content.filter(block => block.type === 'text').map(block => block.text).join('')
    assert.deepEqual(JSON.parse(rendered), result.value)
    assert.equal(result.value.schemaVersion, 2)
  }
})

const supervisionConfig = { schemaVersion: 1, revision: 0, defaults: { enabled: true, dryRun: true }, workspaceOverrides: {} }
const episodeStore = 'workflows_supervision_state_' + createHash('sha256').update('root').digest('hex').slice(0, 32)

test('standalone audit shares output guidance and distinguishes current memory summary from unrecorded durable episodes', async t => {
  const f = await mountedFixture(t, { seedUnits: new Map([
    ['workflows_supervision_config', new Map([['state', supervisionConfig]])],
  ]) })
  const description = f.ctx.tools.get('workflows_audit').description
  for (const expected of ['representationVersion:2', 'next:{tool,request}', 'workflows_record {action:"detail"', 'durable source', 'unknown and not-recorded']) {
    assert.ok(description.includes(expected), expected)
  }
  await f.saveEnabledFixturePolicy(policy())
  const result = await f.execute('workflows_audit', { request: { action: 'read' } })
  assert.notEqual(result.isError, true)
  assert.equal(result.value.coverage.persistence, 'mixed')
  assert.deepEqual(result.value.coverage.summary, { persistence: 'memory-only', status: 'current' })
  assert.deepEqual(result.value.coverage.episodes, { persistence: 'durable', status: 'not-recorded', retained: null })
  const denied = await f.execute('workflows_audit', { request: { action: 'read' } }, f.child)
  assert.equal(denied.isError, true, 'the independent registration still enforces actual owner identity')
})

test('audit retains durable episode provenance and reports unreadable storage as unknown instead of zero', async t => {
  const { initialSupervisionDocument, parseSupervisionDocument } = await import('../src/controls/supervision-audit.ts')
  const state = parseSupervisionDocument(initialSupervisionDocument('root', 'W', Date.now()))
  for (const [source, expected] of [[state, { persistence: 'durable', status: 'current', retained: 0 }],
    [{ schemaVersion: 99 }, { persistence: 'durable', status: 'unknown', retained: null }]]) {
    const f = await mountedFixture(t, { seedUnits: new Map([
      ['workflows_supervision_config', new Map([['state', supervisionConfig]])],
      [episodeStore, new Map([['state', source]])],
    ]) })
    await f.saveEnabledFixturePolicy(policy())
    const result = await f.execute('workflows_audit', { request: { action: 'read' } })
    assert.notEqual(result.isError, true, 'failed durable episodes do not hide available live memory observations')
    assert.deepEqual(result.value.coverage.episodes, expected)
    assert.deepEqual(result.value.coverage.summary, { persistence: 'memory-only', status: 'current' })
  }
})

function firstActionShape(description) {
  const start = description.indexOf('Action contract: ') + 'Action contract: '.length
  assert.equal(description[start], '{')
  let depth = 0, quoted = false
  for (let index = start; index < description.length; index += 1) {
    const char = description[index]
    if (char === '"') quoted = !quoted
    if (quoted) continue
    if (char === '{') depth += 1
    if (char === '}' && --depth === 0) return description.slice(start, index + 1)
  }
  assert.fail('published action shape is not balanced')
}

test('controls and standalone audit publish parseable read types with limit prose outside the shape', async t => {
  const f = await mountedFixture(t, { seedUnits: new Map([
    ['workflows_supervision_config', new Map([['state', supervisionConfig]])],
  ]) })
  for (const name of ['workflows_controls', 'workflows_audit']) {
    const description = f.ctx.tools.get(name).description
    const shape = firstActionShape(description)
    const parsed = ts.transpileModule('type Request = ' + shape, {
      reportDiagnostics: true, compilerOptions: { target: ts.ScriptTarget.ES2022 },
    })
    assert.deepEqual(parsed.diagnostics.map(item => ts.flattenDiagnosticMessageText(item.messageText, '\n')), [], name)
    assert.doesNotMatch(shape, /limit is/u)
    assert.match(description.slice(description.indexOf(shape) + shape.length), /limit is 1\.\.100 \(default 20\)/u)
  }
})

test('one action contract owns request mechanics while legacy authority and recovery guidance remain', async t => {
  const f = await mountedFixture(t, { delegate: true, seedUnits: new Map([
    ['workflows_supervision_config', new Map([['state', supervisionConfig]])],
  ]) })
  for (const suffix of ['controls', 'record', 'mapping', 'history', 'assign', 'delegate', 'audit']) {
    const description = f.ctx.tools.get('workflows_' + suffix).description
    const purpose = description.slice(0, description.indexOf('Action contract:'))
    assert.doesNotMatch(purpose, /Requests are|Request: \{|Request keys:|Value shapes:|Each sparse PolicyPatch accepts|The request is one of these shapes/u, suffix)
  }
  const record = f.ctx.tools.get('workflows_record').description
  for (const safety of ['Source identity is immutable', 'No statuses/summary/disposition/claim/body/author/time']) {
    assert.ok(record.includes(safety), safety)
  }
  assert.match(f.ctx.tools.get('workflows_controls').description, /explicitly delegated policy change/u)
  assert.match(f.ctx.tools.get('workflows_history').description, /source cleanup preserving current state/u)
  assert.doesNotMatch(f.ctx.tools.get('workflows_delegate').description, /worktree|binding/u)
})
