import assert from 'node:assert/strict'
import { ready, saveNext } from './switch.mjs'
import { capacity, lifecycle } from './consumption-uses.mjs'
import { capabilities, policy } from './consumption-policy.mjs'
import { direct, restricted, shadow } from './consumption-access.mjs'
import { body, calls, configure, driver, persist, section, skill, sources, text, use } from './consumption-agent.mjs'

const modes = ['standard', 'ptc']
const history = 'Keep this first message.'
const requirement = /MUST load with `mode="persistent"`/

function catalog(request, preset, enhanced, expected) {
  const catalogs = sources(request, 'skill-catalog')
  // rc.4 keeps the old list in history; only an explicit replacement supersedes it.
  assert.equal(catalogs.length, expected)
  for (const update of catalogs.slice(1)) {
    assert.equal(update.source.update, true)
    assert.match(text(update), /replaces (all|every) earlier/i)
  }
  const active = catalogs.at(-1)
  assert.deepEqual(active.source.entries.map(e => e.name), catalogs[0].source.entries.map(e => e.name))
  const message = text(active)
  assert.match(message, /editor.*\[mode=persistent\]/)
  assert.match(message, /local-note/)
  const entry = active.source.entries.find(row => row.name === 'editor')
  assert.ok(entry.description.length <= 500)
  assert.equal(requirement.test(message), enhanced)
  assert.equal(/If the user names a (listed )?skill/.test(message), !enhanced)
  capabilities(request, preset, enhanced)
}

async function retain(run, ids) {
  const uses = {}
  for (const preset of modes) {
    await run(preset, ids[preset], async (turn, agent) => {
      const name = preset === 'standard' ? 'review' : 'local-note'
      const step = await calls(turn, agent)(persist(name))
      catalog(step.before, preset, true, 2)
      const receipt = JSON.parse(step.output)
      assert.equal(receipt.status, 'selected')
      assert.equal(receipt.use.skill, name)
      assert.ok(receipt.use.useId && receipt.use.version)
      assert.ok(section(step.after).includes(body(name)))
      uses[preset] = receipt.use
    })
  }
  return uses
}

async function stock(run, ids, retained) {
  const result = {}
  for (const preset of modes) {
    result[preset] = await run(preset, ids?.[preset], async (turn, agent) => {
      const call = calls(turn, agent)
      const { before, after, output } = await call(skill('editor'), ids ? 'Back to stock.' : history)
      catalog(before, preset, false, ids ? 3 : 1)
      assert.ok(output.includes(body('editor')))
      assert.match(output, /Base directory for this skill:/)
      if (!ids) return
      assert.ok(before.messages.some(m => text(m) === 'Adopted.'))
      const { skill: name, useId, version } = retained[preset]
      const list = await call(use({ action: 'list' }))
      const { uses, revision } = JSON.parse(list.output)
      assert.equal(revision, 1)
      assert.deepEqual(uses.map(row => [row.skill, row.useId, row.version]), [[name, useId, version]])
      for (const request of [before, after, list.after]) {
        assert.equal(section(request).split(body(name)).length, 2)
        assert.ok(section(request).includes(useId))
      }
    })
  }
  return result
}

async function adoption(run, ids) {
  for (const preset of modes) {
    await run(preset, ids[preset], async (turn, agent) => {
      const call = calls(turn, agent)
      const { before, output } = await call(skill('editor'), 'Adopted.', true)
      assert.ok(before.messages.some(m => text(m) === history))
      catalog(before, preset, true, 2)
      assert.match(output, /Requires mode="persistent"/)
      assert.doesNotMatch(output, /BEGIN-/)
      const explicit = await call(skill('editor', { mode: 'normal' }), undefined, true)
      assert.match(explicit.output, /Requires mode="persistent"/)
      assert.doesNotMatch(explicit.output, /BEGIN-/)
      const example = await call(skill('example'))
      assert.ok(example.output.includes(body('example')))
      assert.equal((await call(skill('example', { mode: 'normal' }))).output, example.output)
      const empty = await call(use({ action: 'list' }))
      assert.equal(JSON.parse(empty.output).revision, 0)
      assert.equal(section(empty.after), '')
    })
  }
}

export async function exercise(ctx, { install, ids, retained, phase }, load) {
  if (install) {
    const result = await ctx.pluginManager.installBundle(install)
    assert.equal(result.application, 'applied', JSON.stringify(result))
    assert.equal(result.bundle, '@lmgatex/dsh-workflows')
  }
  // Only an operator request before the first Agent needs the provider ready.
  // Cold Agents must get correct declarations on step one, without a warmup.
  if (install) await ready(ctx)
  const rpc = (method, args) => ctx.typertGateway.invoke({ namespace: 'workflowsControls', method, args,
    peer: ctx.connection.browserPeer, signal: new AbortController().signal })
  const run = await driver(ctx, load)
  if (install) {
    await configure(ctx, rpc)
    const sessions = await stock(run)
    await saveNext(ctx, true)
    return sessions
  }
  if (phase === 'adopt') await adoption(run, ids)
  else if (phase === 'lifecycle') await lifecycle(run)
  else if (phase === 'capacity') await capacity(ctx, run)
  else if (phase === 'direct') await direct(ctx, run)
  else if (phase === 'permissions') await restricted(ctx, run)
  else if (phase === 'shadow') await shadow(run)
  else if (phase === 'policy') await policy(run, rpc)
  else if (phase === 'return') {
    const uses = await retain(run, ids)
    await saveNext(ctx, false)
    return uses
  } else if (phase === 'stock') return stock(run, ids, retained)
  else assert.fail('Unknown phase: ' + phase)
  return phase
}
