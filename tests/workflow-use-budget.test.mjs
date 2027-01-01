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
  replaced: new Set([5]), estimate: text => text.includes('Skill: ') ? 100 : 60 }

test('release labels replace header digests but never admit different bytes under the same label', () => {
  const active = row('review')
  const render = patch => projectUses(active, new Map([['review', { ...method('BODY'), ...patch }]]), 0, pressure)
  const releaseVersion = 'v1.0.0'
  const versioned = render({ releaseVersion })
  assert.match(versioned.text, /^Skill: review \(workflow, v1\.0\.0\)\./)
  assert.ok(!versioned.text.includes(origin.version))
  assert.match(render({}).text, /^Skill: review \(workflow, unversioned\)\./)
  const changed = render({ releaseVersion, version: 'c'.repeat(64), content: 'CHANGED' })
  assert.deepEqual(changed.unverified, ['review'])
  assert.doesNotMatch(changed.text, /CHANGED/)
})

test('a confirmed old block counts only once; exact safe edge admits, one unit over and stale credit do not', () => {
  const active = row('review')
  const methods = new Map([['review', method('BEGIN BODY END')]])
  const render = patch => projectUses(active, methods, 0, { ...pressure, ...patch })
  const edge = render({})
  assert.equal(edge.budget.totalTokens, 8400)
  assert.equal(edge.budget.limitTokens, 8400)
  assert.match(edge.text, /BEGIN BODY END/)
  assert.deepEqual(edge.provided, ['review'])
  for (const patch of [{ estimate: text => text.includes('Skill: ') ? 101 : 60 }, { pendingTokens: 41 }, { replaced: new Set([7]) },
    { windowTokens: 9999 }]) {
    const refused = render(patch)
    assert.equal(refused.budget.fits, false)
    assert.doesNotMatch(refused.text, /BEGIN BODY END/)
    assert.deepEqual(refused.provided, [])
  }
  for (const compressionTokens of [8401, 8400]) {
    const allowed = render({ compressionTokens })
    assert.equal(allowed.budget.fits, true)
    assert.deepEqual(allowed.provided, ['review'])
    assert.equal(render({ compressionTokens, pendingTokens: 41 }).budget.fits, false)
  }
  assert.equal(render({ logRevision: 10 }).budget.replacedTokens, 0)
})

test('real DSH estimates include wrapping, pending declaration notices and reasons, deduplicate only exact versions', {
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
  assert.equal(once.blocks.length, 2)
  assert.deepEqual(once.blocks.map(block => block.text), priced)
  assert.ok(!once.blocks[0].text.includes('ref-0'))
  assert.deepEqual(once.missing, ['editor'])
  changes.push({ action: 'add', useId: 'ref-0', operationId: 'add',
    use: { ...origin, skill: 'review', useId: 'ref-1', reason: 'second use' } })
  const twice = projectUses(current(), methods, 0, wide)
  assert.equal(twice.text.split(body).length, 2)
  assert.match(twice.text, /ref-1: "second use"/)
  assert.deepEqual(once.blocks[0], twice.blocks[0])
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

test('DSH live measurement credits the exact replaced node, not other context nor an earlier log revision', {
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
  assert.equal(next.budget.totalTokens, ctx.tokenMeter.estimateMessage(peer) + next.blocks.reduce((sum, block) => sum + ctx.tokenMeter.estimateMessage(message(block.text)), 0))
  session.append('user/message', peer, { surfaceOp: 'append' })
  assert.equal(plan().budget.fits, false)
})

test('an unpriced exit cannot leave an old body without its inactivation event', () => {
  const first = row('editor')
  const ended = parseUseDocument({ ...first, revision: 2, changes: [...first.changes, { action: 'end', operationId: 'stop', useId: 'ref-0' }] })
  const scope = 'd'.repeat(64), key = 'c'.repeat(64), text = 'HISTORICAL'
  const history = { scope, state: { revision: 1, active: ['ref-0'], missing: [], unverified: [], omitted: [] }, blocks: [{ key, text, priorId: 'm' }] }
  const prior = new Map([[key, { seq: 5, text, source: { scope } }]])
  const unknown = projectUses(ended, new Map(), 1, { prior, history, sameRoute: true })
  assert.equal(unknown.text, '')
  const metered = projectUses(ended, new Map(), 1, { ...pressure, prior, history, windowTokens: 12000 })
  assert.equal(metered.budget.replacedTokens, 0)
  assert.equal(metered.budget.totalTokens, 8600)
  assert.match(metered.text, /last use ended/)
})

test('neither missing route nor missing meter proves room for a new method', () => {
  const run = p => projectUses(row('editor'), new Map([['editor', method('tiny')]]), 0, p)
  const { windowTokens, ...unrouted } = pressure
  for (const p of [{}, { windowTokens }, unrouted, { ...pressure, estimate() { throw new Error() } }]) {
    const plan = run(p)
    assert.equal(plan.budget.mode, 'unknown')
    assert.equal(plan.budget.fits, false)
    assert.deepEqual(plan.provided, [])
    assert.equal(plan.budget.totalTokens, null)
  }
})

test('overlapping required bodies precede current originals, then smaller independent methods', () => {
  const seed = structuredClone(row('large', 'other', 'first', 'second', 'tiny'))
  seed.changes[2].use.required = ['second', 'first']
  seed.changes[3].use.required = ['second', 'large']
  const active = parseUseDocument(seed)
  const methods = new Map(seed.changes.map(c => [c.use.skill, method('text')]))
  const p = { ...pressure, pendingTokens: 0, currentTokens: [35], hintTokens: 10,
    estimate: text => text.startsWith('Skill: large') ? 400 : text.startsWith('Skill: tiny') ? 5 : 50 }
  const plan = projectUses(active, methods, 0, p)
  assert.deepEqual(plan.provided, ['first', 'second', 'tiny'])
  assert.deepEqual(plan.current, [0])
  assert.equal(plan.hint, false)
  assert.deepEqual(plan.omitted, ['large', 'other'])
  assert.match(plan.text, /large: not supplied/)
  assert.equal(plan.budget.totalTokens, 8390)
})

test('on the 450k route crossing the host trigger does not withdraw a complete set', () => {
  const active = row('review')
  const methods = new Map([['review', method('entire method')]])
  const p = { ...pressure, windowTokens: 450000, answerTokens: 128000, toolTokens: 2048, errorTokens: 22500,
    compressionTokens: 256464, measurement: { totalTokens: 255861, logRevision: 9, nodes: [{ seq: 5, tokens: 160 }] } }
  const plan = (pendingTokens, optionalTokens = 0) => projectUses(active, methods, 0, { ...p, pendingTokens, optionalTokens })
  for (const total of [256463, 256464, 260805, 297452]) {
    const allowed = plan(total - 255861)
    assert.equal(allowed.budget.limitTokens, 297452)
    assert.equal(allowed.budget.totalTokens, total)
    assert.deepEqual(allowed.provided, ['review'])
  }
  assert.deepEqual(plan(41592).provided, [])
  const relieved = plan(41592, 1)
  assert.equal(relieved.shed, true)
  assert.deepEqual(relieved.provided, ['review'])
})

test('last close cause follows exit order even when the older use is retired last', () => {
  const first = row('editor')
  const second = { action: 'add', useId: 'ref-0', operationId: 'next', use: { ...first.changes[0].use, useId: 'ref-1' } }
  const history = parseUseDocument({ ...first, revision: 4, changes: [...first.changes, second,
    { action: 'end', useId: 'ref-1', operationId: 'end' },
    { action: 'invalidate', losses: [{ useId: 'ref-0', cause: 'access-revoked' }] }] })
  assert.match(projectUses(history, new Map(), 0, pressure).text, /access-revoked/)
})

test('a current-item recovery notice wins over an optional method and an L1 hint', () => {
  const active = row('ordinary')
  const methods = new Map([['ordinary', method('small')]])
  const plan = projectUses(active, methods, 0, { ...pressure, currentTokens: [200], gapTokens: 30, hintTokens: 1 })
  assert.equal(plan.gap, true)
  assert.equal(plan.hint, false)
  assert.deepEqual(plan.current, [])
  assert.deepEqual(plan.omitted, ['ordinary'])
})

test('partial current recovery reserves its notice even when the first original alone would fit', () => {
  const plan = (currentTokens, missing = false) => projectUses({ workspace: '', revision: 0, changes: [] }, new Map(), 0,
    { ...pressure, currentTokens, missing, gapTokens: 30 })
  // 160 available. The first item fits alone but would hide the missing second item.
  for (const partial of [plan([150, 200]), plan([150], true)]) {
    assert.equal(partial.gap, true)
    assert.deepEqual(partial.current, [])
    assert.equal(partial.actual.totalTokens, 8270)
  }
  const exact = plan([130, 200])
  assert.equal(exact.gap, true)
  assert.deepEqual(exact.current, [0])
  assert.equal(exact.actual.totalTokens, 8400)
  const complete = plan([150, 10])
  assert.deepEqual(complete.current, [0, 1])
  assert.equal(complete.gap, false)
})

test('a very long use list cannot prevent a short, precise capacity notice and fitting body', () => {
  const active = row('small', 'large')
  const methods = new Map([['small', method('small')], ['large', method('X'.repeat(500))]])
  const plan = projectUses(active, methods, 0, { ...pressure, pendingTokens: 0,
    estimate: text => text.startsWith('Skill: small') ? 80 : text.length })
  assert.deepEqual(plan.provided, ['small'])
  assert.match(plan.text, /large: not supplied/)
})

test('cold recovery replaces a digest heading from the old history without changing its method key', async () => {
  const { useHistory } = await import('../src/workflows/use-history.ts')
  const { ownerToken } = await import('../src/workflows/cache.ts')
  const current = row('review')
  const key = ownerToken(JSON.stringify(['workflow', origin.source, origin.version, 'review']))
  const text = `Skill: review (workflow, ${origin.version}). Historical unless active in the latest Workflows baseline and changes.\nResource base: fixture\nBODY`
  const source = { scope: 'scope', form: 'method', methodKey: key, useId: 'ref-0' }
  const prior = new Map([[key, { seq: 5, id: 'old', text, source }]])
  const live = { ...method('BODY'), releaseVersion: 'v1.0.0' }
  const history = await useHistory(current, 'scope', { prior }, undefined, async () => live)
  const plan = projectUses(current, new Map([['review', live]]), 1, { ...pressure, prior, history, windowTokens: 12000 })
  assert.deepEqual(plan.blocks.filter(b => b.key === key).map(b => b.text.split('\n')[0]), [
    'Skill: review (workflow, v1.0.0). Historical unless active in the latest Workflows baseline and changes.',
  ])
  assert.match(plan.text, /Baseline r1/)
  assert.ok(!plan.text.includes(origin.version))
})

test('a changed release rebuilds the baseline even when the active IDs and method text have not changed', async () => {
  const { useHistory } = await import('../src/workflows/use-history.ts')
  const { ownerToken } = await import('../src/workflows/cache.ts')
  const before = row('review')
  const to = { ...origin, source: 'c'.repeat(64) }
  const current = parseUseDocument({ ...before, schemaVersion: 3, v2Revision: 1, revision: 2,
    changes: [...before.changes, { action: 'refresh', moves: [{ useId: 'ref-0', from: origin, to }], losses: [] }] })
  const scope = 'scope'
  const text = 'Baseline r1'
  const eventKey = ownerToken(text)
  const key = 'event:' + eventKey
  const prior = new Map([[key, { seq: 5, id: 'old', text, source: { scope, form: 'uses', revision: 1, eventKey, useIds: ['ref-0'] } }]])
  const previous = { state: { revision: 1, active: ['ref-0'], missing: [], unverified: [], omitted: [] },
    checkpoint: 0, events: new Map([[key, 'old']]) }
  const next = { ...method('SAME BODY'), ...to }
  const history = await useHistory(current, scope, { prior }, previous, async () => next)
  const plan = projectUses(current, new Map([['review', next]]), 1, { ...pressure, windowTokens: 12000, history })
  assert.match(plan.text, /Baseline r2/)
  assert.doesNotMatch(plan.text, /Baseline r1/)
  assert.match(plan.text, /SAME BODY/)
})
