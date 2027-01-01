import assert from 'node:assert/strict'
import { createRequire, registerHooks } from 'node:module'
import { isAbsolute, join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { createTestSession, mountTestSession, TestSessionDataService } from './fixtures/session-sdk.mjs'

const root = process.env.DSH_CONTROLS_HOST_ROOT
const options = { skip: !root && 'set DSH_CONTROLS_HOST_ROOT for installed-host replay tests' }
let replay, sdk, renderToolsSdk, load
if (root) {
  assert(isAbsolute(root))
  const require = createRequire(join(root, 'package.json'))
  load = name => import(pathToFileURL(require.resolve(name)).href)
  assert.equal(require('./package.json').version, '0.4.1-alpha.2')
  for (const name of ['dsh-session', 'dsh-session-store', 'dsh-session-data', 'dsh-session-projection', 'dsh-llm', 'dsh-system-prompt', 'dsh-tool-registry-ptc']) {
    assert.equal(require(`@deepseek-ai/${name}/package.json`).version, '0.4.1-alpha.2')
  }
  const source = new URL('../src/', import.meta.url).href
  const hook = registerHooks({ resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(source)) {
      if (specifier.startsWith('@deepseek-ai/')) return { url: pathToFileURL(require.resolve(specifier)).href, shortCircuit: true }
      if (specifier.startsWith('./') && specifier.endsWith('.js')) specifier = specifier.slice(0, -3) + '.ts'
    }
    return next(specifier, context)
  } })
  try {
    replay = await import('../src/silent-replay.ts')
    sdk = await load('@deepseek-ai/dsh-llm')
    ;({ renderToolsSdk } = await load('@deepseek-ai/dsh-tool-registry-ptc'))
  } finally { hook.deregister() }
}

const blocks = text => [{ type: 'text', text }]
const user = (session, text, source = { kind: 'user' }) =>
  session.append('user/message', sdk.createUserMessage({ content: blocks(text), source }), { surfaceOp: 'append' })
const visible = session => session.deriveMessages().map(message => message.content[0]?.text)

test('shadow exact standalone collaboration context without deleting or rewriting the raw chat, including cold replay', options, () => {
  const session = createTestSession('owner')
  session.append('system/message', { turn: 1, step: 1, message: sdk.createMessage({ role: 'system', content: [], source: { kind: 'system-prompt', sections: [] } }) }, { surfaceOp: 'append' })
  user(session, 'A human discusses workflows-controls.')
  const owned = [
    user(session, 'OWNED_SNAPSHOT', { kind: 'workflows-controls', form: 'snapshot', sections: [{ name: 'collaboration-instrument', text: 'OWNED_SNAPSHOT' }] }),
    user(session, 'OWNED_NOTICE', { kind: 'workflows-controls-notification', form: 'notice', summary: 'Update', notificationId: 'N', ownerSessionId: 'owner', instrumentInstanceId: 'I', authorPrincipalId: 'p', businessRevision: 1 }),
    user(session, 'OWNED_SUPERVISION', { kind: 'workflows-controls-supervision', form: 'notice', summary: 'Alert', episodeId: 'A', ownerSessionId: 'owner', severity: 'alert' }),
  ]
  user(session, 'unknown source form', { kind: 'workflows-controls', form: 'future' })
  user(session, 'ordinary other source', { kind: 'unrelated-workflows-controls' })
  const raw = session.snapshotEvents()
  for (const event of owned) assert.equal(replay.isOwnedCollaborationReplayMessage(event.data), true)
  assert.equal(replay.isOwnedCollaborationReplayMessage(raw[1].data), false)
  assert.equal(replay.stripOwnedCollaborationReplay(session, { turn: 1, step: 1 }).startsRequestSeries, true)
  assert.deepEqual(visible(session), ['A human discusses workflows-controls.', 'unknown source form', 'ordinary other source'])
  assert.deepEqual(session.snapshotEvents().slice(0, raw.length), raw, 'old raw events retained byte for byte')
  const cold = createTestSession('cold', session.snapshotEvents())
  assert.deepEqual(visible(cold), visible(session))
  const position = cold.seq
  assert.equal(replay.stripOwnedCollaborationReplay(cold, { turn: 1, step: 1 }).startsRequestSeries, false)
  assert.equal(cold.seq, position, 'already silent history must not grow')
  const legacy = createTestSession('user-first')
  user(legacy, 'owned', owned[0].data.source)
  assert.deepEqual(replay.stripOwnedCollaborationReplay(legacy, { turn: 1, step: 1 }).unsupported, ['missing-system-head'])
  assert.equal(legacy.seq, 1, 'do not introduce an invalid system node')
})

test('active replay retains only authorized native stops and preserves the newly admitted step', options, () => {
  for (const passive of [true, false]) {
    const session = createTestSession('owner')
    session.append('system/message', { turn: 1, step: 1, message: sdk.createMessage({ role: 'system', content: [], source: { kind: 'system-prompt', sections: [] } }) }, { surfaceOp: 'append' })
    const notice = notificationId => user(session, notificationId, { kind: 'workflows-controls-notification', form: 'notice', notificationId, ownerSessionId: 'owner' })
    notice('native-stop:child:1')
    notice('decision:retired')
    const sections = [{ name: 'workflows-team-role', text: 'workflows_team' }]
    user(session, '<system-reminder>\nThe following information describes your current session:\n\nworkflows_team\n</system-reminder>', { kind: 'runtime-context', form: 'snapshot', sections })
    const prior = new Set(session.surface.nodes)
    user(session, 'new facts', { kind: 'workflows-controls', form: 'snapshot', sections: [{ name: 'collaboration-instrument', text: 'new facts' }] })
    const original = session.snapshotEvents()
    replay.stripOwnedCollaborationReplay(session, { turn: 1, step: 2 }, { names: [], prior, passive })
    assert.deepEqual(visible(session), passive ? ['native-stop:child:1', 'new facts'] : ['new facts'])
    assert.deepEqual(session.snapshotEvents().slice(0, original.length), original)
  }
})

test('a structured runtime-context node keeps its unrelated sections and unknown formats remain untouched', options, () => {
  const session = createTestSession('mixed')
  const retained = { name: 'workspace', text: 'Root: /example; says workflows_record is a historical subject.' }
  const owned = { name: 'workflows-controls', text: 'OWNED_POINTER' }
  const next = { name: 'other', text: 'OTHER FACT' }
  const retired = [{ name: 'workflows-personal-role', text: 'OLD_GUIDANCE' }, { name: 'workflows-role-event', text: 'OLD_EVENT' }]
  const source = { kind: 'runtime-context', form: 'snapshot', sections: [retained, ...retired, owned, next] }
  const mixed = user(session, '<system-reminder>\nThe following information describes your current session:\n\nRoot: /example; says workflows_record is a historical subject.\n\nOLD_GUIDANCE\n\nOLD_EVENT\n\nOWNED_POINTER\n\nOTHER FACT\n</system-reminder>', source)
  user(session, 'I, the user, quote OLD_GUIDANCE, OLD_EVENT and OWNED_POINTER verbatim.')
  const unknown = user(session, 'NONCANONICAL WRAPPER - OWNED_POINTER', source)
  const raw = session.snapshotEvents()
  const result = replay.stripOwnedCollaborationReplay(session, { turn: 1, step: 1 })
  assert.deepEqual(result, { startsRequestSeries: true, unsupported: ['runtime-context-format'] })
  assert.deepEqual(visible(session), ['<system-reminder>\nThe following information describes your current session:\n\nRoot: /example; says workflows_record is a historical subject.\n\nOTHER FACT\n</system-reminder>', 'I, the user, quote OLD_GUIDANCE, OLD_EVENT and OWNED_POINTER verbatim.', 'NONCANONICAL WRAPPER - OWNED_POINTER'])
  assert.deepEqual(session.deriveMessages()[0].source.sections, [retained, next])
  assert.deepEqual(session.eventAt(mixed.seq), mixed)
  assert.deepEqual(session.eventAt(unknown.seq), unknown)
  assert.deepEqual(session.snapshotEvents().slice(0, raw.length), raw)
  const cold = createTestSession('cold-mixed', session.snapshotEvents())
  assert.deepEqual(visible(cold), visible(session))
  assert.deepEqual(replay.stripOwnedCollaborationReplay(cold, { turn: 1, step: 1 }), { startsRequestSeries: false, unsupported: ['runtime-context-format'] })
})

test('shadowing an attributed PTC section preserves other already projected system content', options, () => {
  const projection = { type: 'fixture/redact-message', project(event, context) {
    const target = context.events[event.data.target - context.baseSeq].data.message
    return new Map([[event.data.target, { ...target, content: [...blocks('Native content after redaction.'), target.content[1]] }]])
  } }
  const session = createTestSession('projected-ptc', undefined, undefined, undefined, [projection])
  const parameters = { type: 'object', properties: {} }, output = { type: 'string' }
  const sdkText = renderToolsSdk([
    { name: 'read', description: 'Native tool', parameters, output },
    { name: 'workflows_record', description: 'Owned tool', parameters, output },
  ], 'function-body')
  const raw = session.append('system/message', { turn: 1, step: 1, message: sdk.createMessage({
    role: 'system', content: [...blocks('Prior raw content must not reappear.'), ...blocks(sdkText)],
    source: { kind: 'system-prompt', sections: [
      { state: 'active', name: 'native-context', order: 1, contentIndex: 0 },
      { state: 'active', name: 'tools:sdk', order: 2, contentIndex: 1 },
    ] },
  }) }, { surfaceOp: 'append' })
  session.append('fixture/redact-message', { target: raw.seq })
  assert.equal(visible(session)[0], 'Native content after redaction.')
  assert.equal(replay.stripOwnedCollaborationReplay(session, { turn: 1, step: 1 }).startsRequestSeries, true)
  const [message] = session.deriveMessages()
  assert.equal(message.content[0].text, 'Native content after redaction.', 'silent replay must not resurrect the unrelated original block')
  assert(!message.content[1].text.includes('workflows_record'))
  assert.equal(session.eventAt(raw.seq).data.message.content[0].text, 'Prior raw content must not reappear.')
})

test('detect historical native declarations in a cold addition series, then stop asking for a reset', options, () => {
  const session = createTestSession('history')
  const schema = name => ({ name, description: `definition for ${name}`, parameters: { type: 'object', properties: {} } })
  const config = { provider: 'fake', model: 'fake' }
  const unrelated = [schema('bash'), schema('workflows_other_extension')]
  session.append('request/header', { reason: 'initial', header: { config, tools: unrelated } })
  const addition = session.append('request/header', { reason: 'change', header: { config, tools: [...unrelated, schema('workflows_delegate')] } })
  const update = (content, headerSeq) => session.append('developer/message', { turn: 1, step: 1, message: sdk.createDeveloperMessage({ source: { kind: 'tool-registry' }, content }), ...(headerSeq === undefined ? {} : { headerSeq }) }, { surfaceOp: 'append' })
  update([{ type: 'tool-addition', toolName: 'workflows_delegate' }], addition.seq)
  session.append('request/header', { reason: 'change', header: { config, tools: unrelated } })
  update([{ type: 'tool-removal', toolName: 'workflows_delegate' }])
  const cold = createTestSession('cold-tools', session.snapshotEvents())
  const visibleTools = () => sdk.projectToolUpdates(cold.deriveMessages(), unrelated, 'in-history', cold.toolHistory()).tools.map(tool => tool.name)
  assert.deepEqual(visibleTools(), ['bash', 'workflows_other_extension', 'workflows_delegate'], 'a normal removal still exposes its historical schema to this route')
  const seq = cold.seq
  assert.deepEqual(replay.stripOwnedCollaborationReplay(cold, { turn: 1, step: 1 }), { startsRequestSeries: true, unsupported: [] })
  assert.equal(cold.seq, seq, 'the helper requests a series reset; only the native loop writes its header')
  cold.append('request/header', { reason: 'series', header: { config, tools: unrelated } })
  assert.deepEqual(visibleTools(), ['bash', 'workflows_other_extension'])
  assert.deepEqual(replay.stripOwnedCollaborationReplay(cold, { turn: 1, step: 1 }), { startsRequestSeries: false, unsupported: [] })
})

test('a mixed historical system prompt shadows only supported collaboration bindings in its attributed PTC SDK block', options, () => {
  const session = createTestSession('ptc')
  const params = { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] }
  const native = { name: 'read', description: 'Read a selected path; a human could mention workflows_record here.', parameters: params, output: { type: 'string' } }
  const owned = { name: 'workflows_record', description: 'OWNED PTC DOC', parameters: params, output: { type: 'string' } }
  const oldSdk = renderToolsSdk([native, owned], 'function-body')
  const nativeSdk = renderToolsSdk([native], 'function-body')
  const userNote = 'A native system instruction mentions workflows_record and must remain.'
  const old = session.append('system/message', { turn: 1, step: 1, message: sdk.createMessage({
    role: 'system', content: [...blocks(userNote), ...blocks('Native notice.'), ...blocks(oldSdk)],
    source: { kind: 'system-prompt', reset: true, sections: [
      { state: 'active', name: 'unrelated', order: 1, contentIndex: 0 },
      { state: 'active', name: 'tools:sdk', order: 2, contentIndex: 2, noticeIndex: [1] },
    ] },
  }) }, { surfaceOp: 'append' })
  user(session, 'Ordinary human conversation with workflows_record.')
  const unknown = oldSdk.replace('readonly toolName: string;', 'readonly toolName: Other;')
  assert.notEqual(unknown, oldSdk)
  session.append('system/message', { turn: 2, step: 1, message: sdk.createMessage({
    role: 'system', content: blocks(unknown),
    source: { kind: 'system-prompt', sections: [{ state: 'active', name: 'tools:sdk', order: 2, contentIndex: 0 }] },
  }) }, { surfaceOp: 'append' })
  const raw = session.snapshotEvents()
  assert.deepEqual(replay.stripOwnedCollaborationReplay(session, { turn: 1, step: 1 }), { startsRequestSeries: true, unsupported: ['ptc-sdk-format'] })
  const [revised] = session.deriveMessages()
  assert.equal(revised.role, 'system')
  assert.deepEqual(revised.content.flatMap(block => block.text), [userNote, 'Native notice.', nativeSdk])
  assert.deepEqual(session.eventAt(old.seq), old)
  assert.deepEqual(session.snapshotEvents().slice(0, raw.length), raw)
  const cold = createTestSession('cold-ptc', session.snapshotEvents())
  assert.deepEqual(cold.deriveMessages(), session.deriveMessages())
  assert.deepEqual(replay.stripOwnedCollaborationReplay(cold, { turn: 1, step: 1 }), { startsRequestSeries: false, unsupported: ['ptc-sdk-format'] })
})

test('historical PTC replacement does not rewind real SystemPrompt admissions', options, async t => {
  const [{ Context }, { SessionStore }, { SessionProjectionRegistry }, { SystemPrompt }] = await Promise.all([
    load('@deepseek-ai/cordis'), load('@deepseek-ai/dsh-session-store'),
    load('@deepseek-ai/dsh-session-projection'), load('@deepseek-ai/dsh-system-prompt'),
  ])
  const ctx = new Context()
  t.after(() => ctx.fiber.dispose())
  await ctx.plugin(TestSessionDataService)
  await ctx.plugin(SessionStore)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(SystemPrompt, { includeHarnessIdentity: false })
  const session = await mountTestSession(ctx, ctx.sessions, 'mounted-ptc', { cwd: '/synthetic' })
  const sdkText = renderToolsSdk([{ name: 'workflows_record', description: 'Historical SDK', parameters: { type: 'object' }, output: { type: 'string' } }])
  let current = 'OLDER native policy'
  ctx.systemPrompt.section({ name: 'native', order: 10, text: () => current })
  ctx.systemPrompt.section({ name: 'tools:sdk', order: 20, text: sdkText })
  const updates = async () => (await ctx.systemPrompt.assemble({ session })).systemUpdates(false)
  const admit = async step => {
    for (const { message, intent } of await updates()) session.append('system/message', { turn: 1, step, message }, intent)
  }
  await admit(1)
  current = 'NEWER native policy'
  await admit(2)
  assert.deepEqual(await updates(), [])
  const raw = session.snapshotEvents()
  assert.deepEqual(replay.stripOwnedCollaborationReplay(session, { turn: 1, step: 3 }), { startsRequestSeries: true, unsupported: [] })
  assert.deepEqual(await updates(), [], 'the synthetic surface event must not re-admit older native sections')
  assert.deepEqual(session.snapshotEvents().slice(0, raw.length), raw, 'all original admissions survive in the raw log')
  assert(visible(session).some(text => text.includes('OLDER native policy')))
  assert(session.deriveMessages().flatMap(message => message.content).some(block => block.text === 'NEWER native policy'))
})
