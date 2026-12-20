import assert from 'node:assert/strict'
import test from 'node:test'
import { loadSDK, sdk } from './fixtures/runtime-host.mjs'
import { createTestSessionStore, mountTestSession } from './fixtures/session-sdk.mjs'

const { parseUseDocument } = await import('../src/workflows/use-storage.ts')
const { projectUses } = await import('../src/workflows/use-budget.ts')
const origin = { source: 'a'.repeat(64), version: 'b'.repeat(64), kind: 'workflow' }
function row(...names) {
  return parseUseDocument({ schemaVersion: 2, legacyRevision: 0, revision: names.length, workspace: 'W',
    changes: names.map((skill, index) => ({ action: 'select', operationId: 'op-' + index,
      use: { ...origin, skill, reason: 'test', useId: `ref-${index}` } })) })
}
const method = content => ({ ...origin, resources: '\nResource base: fixture', content })
const pressure = { windowTokens: 10000, answerTokens: 1000, toolTokens: 500, errorTokens: 100, pendingTokens: 40,
  logRevision: 9, measurement: { totalTokens: 8500, logRevision: 9, nodes: [{ seq: 5, tokens: 300 }] },
  replaced: new Set([5]), estimate: () => 160 }

test('a confirmed old block counts only once; exact safe edge admits, one unit over and stale credit do not', () => {
  const active = row('review')
  const methods = new Map([['review', method('BEGIN BODY END')]])
  const render = patch => projectUses(active, methods, 0, { ...pressure, ...patch })
  const edge = render({})
  assert.equal(edge.budget.totalTokens, 8400)
  assert.equal(edge.budget.limitTokens, 8400)
  assert.match(edge.text, /BEGIN BODY END/)
  assert.deepEqual(edge.provided, ['review'])
  for (const patch of [{ estimate: () => 161 }, { pendingTokens: 41 }, { replaced: new Set([7]) },
    { windowTokens: 9999 }, { compressionTokens: 8400 }]) {
    const refused = render(patch)
    assert.equal(refused.budget.fits, false)
    assert.doesNotMatch(refused.text, /BEGIN BODY END/)
    assert.deepEqual(refused.provided, [])
  }
  assert.equal(render({ compressionTokens: 8401 }).budget.fits, true)
  assert.equal(render({ logRevision: 10 }).budget.replacedTokens, 0)
})

test('real rc.4 estimates include wrapping, pending declaration notices and reasons, deduplicate only exact versions', {
  skip: !process.env.DSH_CONTROLS_HOST_ROOT && 'requires installed DSH meter',
}, async () => {
  const { estimateMessage } = await loadSDK('@deepseek-ai/dsh-token-meter/estimate')
  const priced = []
  const wide = { ...pressure, windowTokens: 100000, estimate(text) {
    priced.push(text)
    return estimateMessage({ role: 'user', content: [{ type: 'text', text }] })
  } }
  const changes = structuredClone(row('review').changes)
  changes[0].use.required = ['editor', 'review']
  const current = () => parseUseDocument({ ...row('review'), changes, revision: changes.length })
  const body = 'BEGIN' + 'x'.repeat(70000) + 'END'
  const methods = new Map([['review', method(body)]])
  const once = projectUses(current(), methods, 0, wide)
  assert.ok(once.text.includes(body))
  assert.match(once.text, /editor: not selected/)
  assert.match(once.text, /Resource base: fixture/)
  assert.equal(once.text, priced.at(-1))
  assert.deepEqual(once.missing, ['editor'])
  changes.push({ action: 'add', useId: 'ref-0', operationId: 'add',
    use: { ...origin, skill: 'review', useId: 'ref-1', reason: 'second use' } })
  const twice = projectUses(current(), methods, 0, wide)
  assert.equal(twice.text.split(body).length, 2)
  assert.match(twice.text, /ref-1: "second use"/)
  assert.ok(twice.budget.candidateTokens > once.budget.candidateTokens)
  assert.ok(twice.budget.candidateTokens < once.budget.candidateTokens + 20)
  const changed = projectUses(current(), new Map([['review', { ...method('NEW VERSION'), version: 'd'.repeat(64) }]]), 0, wide)
  assert.deepEqual(changed.unverified, ['review'])
  assert.doesNotMatch(changed.text, /NEW VERSION/)
  changes.push({ action: 'end', operationId: 'end', useId: 'ref-0' })
  const remaining = projectUses(current(), methods, 0, wide)
  assert.ok(remaining.text.includes(body))
  assert.doesNotMatch(remaining.text, /editor|last use ended/)
  changes.push({ action: 'end', operationId: 'last', useId: 'ref-1' })
  const final = projectUses(current(), methods, 0, wide)
  assert.match(final.text, /review: last use ended/)
  assert.equal(final.text, priced.at(-1))
  assert.equal(projectUses(current(), methods, 4, wide).text, '')
})

test('rc.4 live measurement credits the exact replaced node, not other context nor an earlier log revision', {
  skip: !process.env.DSH_CONTROLS_HOST_ROOT && 'requires installed DSH meter',
}, async t => {
  const ctx = new sdk.Context()
  t.after(() => ctx.fiber.dispose())
  const store = createTestSessionStore(ctx)
  await ctx.plugin(sdk.SessionProjectionRegistry)
  await ctx.plugin((await loadSDK('@deepseek-ai/dsh-token-meter')).TokenMeter)
  await ctx.fiber.await()
  const session = await mountTestSession(ctx, store, 'pricing', { cwd: '/fixture' })
  const message = text => sdk.createUserMessage({ source: { kind: 'workflows-skill-use', form: 'snapshot', revision: 1 },
    content: [{ type: 'text', text }] })
  const peer = sdk.createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'retain this' }] })
  session.append('user/message', peer, { surfaceOp: 'append' })
  const prev = message('previous use')
  const seq = session.seq
  session.append('user/message', prev, { surfaceOp: 'append' })
  const measurement = ctx.tokenMeter.measure(session)
  const plan = () => projectUses(row('review'), new Map([['review', method('next use')]]), 0, {
    windowTokens: 128000, measurement, logRevision: session.seq, replaced: new Set([seq]),
    estimate: text => ctx.tokenMeter.estimateMessage(message(text)),
  })
  const next = plan()
  assert.equal(next.budget.replacedTokens, ctx.tokenMeter.estimateMessage(prev))
  assert.equal(next.budget.totalTokens, ctx.tokenMeter.estimateMessage(peer) + ctx.tokenMeter.estimateMessage(message(next.text)))
  session.append('user/message', peer, { surfaceOp: 'append' })
  assert.equal(plan().budget.fits, false)
})

test('unmetered context has a bounded fallback, not invented headroom or an exception on failed estimates', () => {
  const run = (content, p) => projectUses(row('editor'), new Map([['editor', method(content)]]), 0, p)
  const conservative = run('示例'.repeat(5000), {})
  assert.equal(conservative.budget.mode, 'fallback')
  assert.equal(conservative.budget.totalTokens, null)
  assert.equal(conservative.budget.limitTokens, null)
  assert.equal(conservative.budget.fits, true)
  assert.equal(run('示例'.repeat(6000), {}).budget.fits, false)
  assert.equal(run('text', { windowTokens: 1000 }).budget.fits, false)
  assert.equal(run('text', { ...pressure, estimate() { throw new Error('meter unavailable') } }).budget.fits, false)
})

test('loss of route certainty does not grow confirmed occupancy', () => {
  const { windowTokens, ...unrouted } = pressure
  const render = estimate => projectUses(row('editor'), new Map([['editor', method('text')]]), 0, { ...unrouted, estimate })
  assert.equal(render(() => 300).budget.fits, true)
  assert.equal(render(() => 301).budget.fits, false)
})

test('last close cause follows exit order even when the older use is retired last', () => {
  const first = row('editor')
  const second = { action: 'add', useId: 'ref-0', operationId: 'next', use: { ...first.changes[0].use, useId: 'ref-1' } }
  const history = parseUseDocument({ ...first, revision: 4, changes: [...first.changes, second,
    { action: 'end', useId: 'ref-1', operationId: 'end' },
    { action: 'invalidate', losses: [{ useId: 'ref-0', cause: 'access-revoked' }] }] })
  assert.match(projectUses(history, new Map(), 0, pressure).text, /access-revoked/)
})
