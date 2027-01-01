import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { isAbsolute, join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { stripSilentPtcSdk } from '../src/silent-ptc-sdk.ts'

const owned = [
  'workflows_assign', 'workflows_audit', 'workflows_controls', 'workflows_delegate',
  'workflows_history', 'workflows_inbox', 'workflows_recommendation', 'workflows_record', 'workflows_mapping', 'workflows_responsibility', 'workflows_team',
  // Stale historical declarations must also disappear from replay.
  'workflows_role', 'workflows_window', 'workflows_resource', 'workflows_worktree', 'workflows_decision',
]

test('unknown SDK layouts retain definite old declarations and report unsupported', () => {
  for (const text of [
    'interface ToolOutputMap { workflows_record: string; }',
    'interface ToolArgsMap\r\n{\r\n  readonly "workflows_audit"?: string\r\n}',
    "type ToolArgsMap = { native_run: string, 'workflows_delegate': unknown }",
    'declare const tools: { workflows_history(): string; native_run(): void }',
    'declare const tools: { native_run: (x: string) => Promise<unknown>; workflows_mapping: () => string; }',
    '```typescript\ninterface ToolArgsMap { workflows_assign: unknown }\n```',
  ]) assert.deepEqual(stripSilentPtcSdk(text), { status: 'unsupported', text })
})

test('prose, comments, literals, nested members, near names and retired tools are not declarations', () => {
  for (const text of [
    'Do not call tools.workflows_record, or use workflows_delegate: unknown in an example.',
    '/* interface ToolArgsMap { workflows_record: string; } */',
    'type Reminder = "interface ToolArgsMap { workflows_record: string; }"',
    'interface ToolArgsMap { native_run: { workflows_record: string; }; }',
    'interface ThirdParty { workflows_record: string; }',
    'interface ToolOutputMap { workflows_recording: string; workflows_execute: unknown; }',
  ]) assert.deepEqual(stripSilentPtcSdk(text), { status: 'unchanged', text })
})

const hostRoot = process.env.DSH_CONTROLS_HOST_ROOT
test('exact 0.4.1-alpha.2 renderer: paired projection is identical to rendering with only unrelated tools', {
  skip: !hostRoot && 'set DSH_CONTROLS_HOST_ROOT to the exact installed 0.4.1-alpha.2 Host',
}, async () => {
  assert(isAbsolute(hostRoot))
  const requireHost = createRequire(pathToFileURL(join(hostRoot, 'package.json')))
  const packageName = '@deepseek-ai/dsh-tool-registry-ptc'
  assert.equal(requireHost(`${packageName}/package.json`).version, '0.4.1-alpha.2')
  const { renderToolsSdk } = await import(pathToFileURL(requireHost.resolve(packageName)).href)

  const request = { type: 'object', properties: { request: {} }, required: ['request'] }
  const tool = (name, parameters = request, output = {}, description = `Documentation for ${name}`) => ({ name, parameters, output, description })
  const nested = { type: 'object', properties: {
    workflows_record: { type: 'string', description: 'Keep this nested data key and */ text.' },
    'symbols :};': { type: 'array', items: { oneOf: [
      { type: 'string', enum: ['literal workflows_record: unknown;', ') => Promise<', '\n};', '\u2028literal', '*/', '\"'] },
      { type: 'object', properties: { inside: { type: 'boolean' } }, additionalProperties: false },
    ] } },
  } }
  const other = [
    tool('bash', { type: 'object', properties: { command: { type: 'string' }, description: { type: 'string' } }, required: ['command', 'description'] }),
    tool('schedule_view', request, { title: 'ScheduledTask', oneOf: [
      { type: 'object', properties: { id: { type: 'string' }, after: { type: 'number' } } },
      { type: 'object', properties: { id: { type: 'string' }, daily: { type: 'string' } } },
    ] }),
    tool('a-third-party'),
    tool('cua'),
    tool('workflows_audit-extra', nested, nested, 'References workflows_audit and workflows_record: unknown; must remain verbatim. */'),
    tool('workflows_delegate\n}\ninterface ToolOutputMap {'),
    tool('workflows_execute'),
    tool('workflows_recording'),
    tool('quoted\"\\\u2028tool'),
    tool('read_image'),
    tool('工具'),
  ]
  const { ordinarySkillSdk, declaredBindings } = await import('../src/silent-ptc-sdk.ts')
  const enhanced = tool('skill', { type: 'object', properties: { name: { type: 'string' }, mode: { type: 'string' } }, required: ['name'] }, {}, 'Our loader')
  const reader = tool('skill', { type: 'object', properties: { name: { type: 'string' } } }, { type: 'string' }, 'Our reader')
  const narrow = text => ordinarySkillSdk(text, renderToolsSdk([enhanced]), renderToolsSdk([reader]))
  for (const format of ['repl', 'function-body']) {
    const current = renderToolsSdk([...other, enhanced], format)
    assert.match(current, /type SdkScheduledTask = /)
    assert.ok(declaredBindings(current)?.has('skill'))
    assert.equal(declaredBindings(current.replace('type SdkScheduledTask', 'type Other')), undefined)
    assert.equal(narrow(current), renderToolsSdk([...other, reader], format))
    for (const untouched of [renderToolsSdk([...other, tool('workflows_skill_use'), enhanced], format),
      current.replace('Our loader', 'Their loader'), current.replace('readonly toolName: string;', 'readonly toolName: Other;'),
      renderToolsSdk([...other, { ...enhanced, output: { type: 'string' } }], format)]) {
      assert.equal(narrow(untouched), untouched)
    }
  }

  const current = renderToolsSdk([tool('workflows_mapping'), tool('team_task_get')])
  assert.equal(stripSilentPtcSdk(current, { names: ['workflows_mapping'], prior: new Set() }).status, 'unchanged')
  assert.deepEqual(stripSilentPtcSdk(current, { names: [], prior: new Set() }),
    { status: 'stripped', text: renderToolsSdk([tool('team_task_get')]) })
  for (const name of ['workflows_team', 'workflows_record']) {
    const previous = renderToolsSdk([tool(name), tool('team_task_get')])
    const scope = { names: [name, 'workflows_inbox'], prior: new Set() }
    assert.deepEqual(stripSilentPtcSdk(previous, scope), { status: 'stripped', text: renderToolsSdk([tool('team_task_get')]) })
  }
  const collaboration = owned.map(name => tool(name)).reverse()
  for (const format of ['function-body', 'repl', 'script', 'scoped-repl']) {
    for (const remaining of [other, other.filter(({ name }) => name !== 'bash'), []]) {
      for (const removed of [collaboration, [collaboration[0]]]) {
        const text = renderToolsSdk([...remaining, ...removed], format)
        const expected = renderToolsSdk(remaining, format)
        assert.deepEqual(stripSilentPtcSdk(text), { status: 'stripped', text: expected })
        assert.deepEqual(stripSilentPtcSdk(expected), { status: 'unchanged', text: expected })
      }
    }
  }

  const text = renderToolsSdk([tool('workflows_record'), tool('native_run')])
  for (const changed of [
    text.replace('tools.workflows_record:', 'tools.native_run:'),
    text + text.slice(text.lastIndexOf('\n\nAvailable ')),
    text.replace('tool `workflows_record`:', 'tool `other`:'),
    text.replace('readonly toolName: string;', 'readonly toolName: Other;'),
    text.replaceAll('\n', '\r\n'),
  ]) assert.deepEqual(stripSilentPtcSdk(changed), { status: 'unsupported', text: changed })
})
