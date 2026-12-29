import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mountedFixture, operator, policy, signal, sdk, loadSDK } from './fixtures/runtime-host.mjs'
import { executeRegistryTool } from './fixtures/nested-tool.mjs'

const value = result => {
  assert.notEqual(result.isError, true, result.error?.message)
  const text = result.content.find(row => row.type === 'text').text
  assert.deepEqual(JSON.parse(text), result.value, 'typed and rendered output carry the same facts')
  assert.equal(text, JSON.stringify(result.value))
  assert.ok(Buffer.byteLength(text) <= (result.value.kind === 'receipt' ? 8192 : 65536))
  return result.value
}
const constraints = 'Wait for the maintainer to supply a qualified read-only runtime; no installation, download or SDK modification by this session.'
const recommendation = 'workflows_recommendation'
const question = {
  id: 'runtime-path', questionRevision: 1, addressee: 'user', question: 'Who supplies the read-only runtime?',
  options: [{ key: 'maintainer-runtime', label: 'Maintainer supplies a read-only runtime' }, { key: 'defer', label: 'Defer this path' }],
  recommendation: 'maintainer-runtime', context: constraints, impact: 'Wait for a trusted source rather than installing one.',
}

test('admitted recommendation guidance explains new-question proof and verification without granting adoption', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const ownerPolicy = await f.runtime.readOwnerDecisionPolicy(operator, 'root', signal())
  assert.equal(ownerPolicy.effective.status, 'disabled', 'writing guidance is also needed without preauthorization')
  const toolStep = sdk.ToolStep.capture(f.ctx.tools, f.root)
  const { tools } = await f.ctx.systemPrompt.assemble({ scope: f.root, toolStep })
  const schema = tools.find(tool => tool.name === recommendation)
  assert.ok(schema, 'recommendation is visible in the real model request')
  assert.ok(!tools.some(tool => ['workflows_decision', 'workflows_mapping', 'workflows_record'].includes(tool.name)))
  assert.match(schema.description, /prepare.*before proposing.*help/)
  assert.match(schema.description, /personal confirmation take priority/i)
  assert.match(schema.description, /Never self-enable or renew recommendation authorization/)
  assert.match(schema.description, /Adoption is not a user reply or permission to execute/)
  const { contract } = value(await f.execute(recommendation, { request: { action: 'help' } }))
  assert.match(contract, /action:"adopt".*questionRevision.*documentRevision.*optionKey.*policyEpochId.*policyRevision.*challenge/)
  assert.match(contract, /new question in the next consecutive document revision.*only proposed with that challenge/)
  assert.match(contract, /human input.*Never adopt if a reply exists.*personal confirmation.*eligibility is uncertain/)
  assert.match(contract, /verify the adopted receipt against the exact question before recording it in the original/i)
  assert.doesNotMatch(contract, /maintainer-provided read-only runtime|put-decision|adopt-decision-recommendation/)
  if (process.env.DSH_CONTROLS_HOST_ROOT) {
    const { renderToolsSdk } = await loadSDK('@deepseek-ai/dsh-tool-registry-ptc')
    const declaration = renderToolsSdk([schema])
    assert.match(declaration, /tools[.]workflows_recommendation/)
    assert.match(declaration, /prepare.*before proposing.*help/)
    assert.match(declaration, /not a user reply or permission to execute/)
  }
})

test('an explicit nested adoption binds the exact document question without granting external permission or recording a reply', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const initial = await f.runtime.readOwnerDecisionPolicy(operator, 'root', signal())
  await f.runtime.saveOwnerDecisionPolicy(operator, 'root', { operationId: 'enable', expectedRevision: 0, expectedScope: initial.instance, action: 'enable', durationMs: null }, signal())
  const invoke = async request => value(await f.execute(recommendation, { request }))
  const document = { revision: 1, decisions: [] }
  f.mounted.ports.readDeliverySource = async () => ({ root: '/fixture', text: JSON.stringify(document) })
  const bound = await f.documentMapping({ action: 'map', kind: 'decisions', operationId: 'bind', expectedRevision: 0,
    mapping: { workflowId: 'flow', source: 'decisions.yaml' } })
  assert.equal(bound.configuration, 1)
  const before = await invoke({ action: 'prepare' })
  assert.equal(before.next, null)
  assert.doesNotMatch(JSON.stringify(before), /sources|configuration|decisions.yaml/)
  assert.equal(before.recommendations.length, 1)
  const grant = before.recommendations[0]
  assert.equal(grant.workflowId, 'flow')
  assert.match(grant.challenge, /^[0-9a-f]{32}$/)
  document.revision++
  document.decisions.push({ ...question, events: [{ kind: 'proposed', ref: 'p1', challenge: grant.challenge }] })
  const published = structuredClone(document)
  const mapped = await f.documentMapping({ action: 'mapped', kind: 'decisions' })
  assert.equal(mapped.recommendations, undefined)
  const fresh = await invoke({ action: 'prepare' })
  assert.equal(mapped.configuration, 1)
  assert.equal(mapped.sources[0].revision, 2)
  assert.equal(mapped.sources[0].status, 'current')
  assert.doesNotMatch(JSON.stringify(mapped), /runtime-path|maintainer-runtime|Who supplies|pending/)
  const pending = (await f.runtime.readSession(operator, 'root', signal())).records.decisions[0]
  assert.equal(pending.value.pending, true)
  assert.equal(pending.policySelection, undefined)
  assert.equal(pending.value.recommendation, 'maintainer-runtime')

  // A native permission boundary, not a plugin business-risk classifier. The simulator's
  // bodies would only count dispatches; they never install, download or change any files.
  let effects = 0
  const denied = ['fixture_install', 'fixture_download', 'fixture_modify_sdk']
  for (const name of denied) f.ctx.tools.register(sdk.defineTool({ name, description: 'mechanical forbidden external effect', parameters: {}, output: { schema: { type: 'null' }, render: () => [] }, async execute() { effects++; return null } }))
  t.after(f.ctx.tools.guard(exec => denied.includes(exec.name) ? constraints : undefined))
  const checkPermissions = async () => {
    for (const name of denied) {
      const result = await f.execute(name)
      assert.equal(result.isError, true)
      assert.match(JSON.stringify(result), /Wait for the maintainer/)
    }
  }
  await checkPermissions()
  const command = { action: 'adopt', operationId: 'adopt', ...grant, decisionId: question.id,
    questionRevision: 1, documentRevision: 2, optionKey: question.recommendation }
  // Current binding revision, previous document revision and question revision are not interchangeable.
  for (const change of [{ documentRevision: 1 }, { questionRevision: 2 }, { optionKey: 'defer' },
    { policyRevision: grant.policyRevision + 1 }, { challenge: fresh.recommendations[0].challenge }]) {
    const stale = await f.execute(recommendation, { request: { ...command, ...change } })
    assert.equal(stale.isError, true)
    assert.match(stale.error.message, /revision/i)
  }

  // PTC uses this same typed nested dispatch boundary. This is an explicit test invocation,
  // not an automatic adopter, scanner, or a claim that a full PTC program/model ran.
  let parent, nestedParent
  f.ctx.on('tools/post-execute', async (exec, result, next) => {
    if (exec.name === recommendation && exec.parent !== undefined) nestedParent = exec.parent
    return next()
  })
  f.ctx.tools.register(sdk.defineTool({ name: 'fixture_adopt_path', description: 'explicit nested adoption probe', parameters: {}, output: { schema: { type: 'json' }, render: (_, result) => [{ type: 'text', text: JSON.stringify(result) }] }, async execute(_, exec) {
    parent = { token: exec.token, host: exec.host }
    return value(await executeRegistryTool(f.ctx, { name: recommendation, arguments: { request: command }, callId: 'nested-path-adopt', rootCallId: exec.rootCallId, parent, agent: exec.agent, signal: exec.signal, toolStep: exec.toolStep }, loadSDK))
  } }))
  const adopted = value(await f.execute('fixture_adopt_path'))
  assert.equal(nestedParent?.token, parent.token)
  assert.equal(nestedParent.host, parent.host)
  assert.equal(adopted.kind, 'receipt')
  assert.equal(adopted.status, 'adopted')
  assert.equal(adopted.replayed, false)
  for (const key of ['operationId', 'workflowId', 'decisionId', 'optionKey', 'questionRevision', 'documentRevision', 'policyEpochId', 'policyRevision'])
    assert.equal(adopted.receipt[key], command[key], key)
  assert.match(adopted.receipt.documentHash, /^[a-f0-9]{64}$/)
  assert.match(adopted.receipt.proposalHash, /^[a-f0-9]{64}$/)
  const replay = await invoke(command)
  assert.equal(replay.replayed, true)
  assert.deepEqual(replay.receipt, adopted.receipt)
  assert.deepEqual(document, published)
  const full = await f.runtime.readSession(operator, 'root', signal())
  const row = full.records.decisions[0]
  assert.equal(row.value.context, constraints)
  assert.equal(row.value.result, undefined, 'do not invent a human reply or completed runtime input')
  assert.equal(row.value.pending, true, 'only recording a conclusion in the source can close the question')
  assert.deepEqual(row.history, [])
  await checkPermissions()
  assert.equal(effects, 0, 'adopting a path neither executes nor authorizes external effects')
  const forbiddenPolicy = await f.execute('workflows_controls', { request: { action: 'save', intent: policy(), expectedRevision: 1 } })
  assert.equal(forbiddenPolicy.isError, true, 'adoption does not grant agent policy-write authority')
})
