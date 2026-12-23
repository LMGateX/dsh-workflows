import { withoutRecent } from './checkpoint.mjs'
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { installArchive, verifyInstalledArchive, operatorGateway, ready, saveNext } from './switch.mjs'
import { body, calls, configure, driver, persist, program, section, skill, sources, text, use } from './consumption-agent.mjs'
import { capabilities, sdk } from './consumption-policy.mjs'
import { authoring } from './authoring.mjs'
import { requestProof } from './request-proof.mjs'
import { leadSession, offline } from './delivery-agent.mjs'
import { send } from './delivery-takeover.mjs'

const pair = ['editor', 'local-note']
const check = required => use({ action: 'check', required })
const invoke = call => `await tools.${call.name}(${JSON.stringify(call.args)})`
const report = call => `inspect(JSON.stringify(${invoke(call)}))`
const evidence = 'Proof: four edits received.'
const work = "inspect((await tools.read({ file_path: 'proof.txt' })).lines[0].text)"
const list = use({ action: 'list' })
const end = (useId, expectedRevision) => use({ action: 'end', useId, expectedRevision, operationId: `end-${expectedRevision}` })
const complete = { status: 'complete' }
const incomplete = (skill, reason) => ({ status: 'incomplete', missing: [{ skill, reason }] })
const unknown = { status: 'unknown', reason: 'unverified' }

function bodies(request, present, absent = []) {
  const block = section(request)
  for (const name of present) {
    assert.equal(block.split(body(name)).length, 2, `expected one complete ${name}`)
    assert.equal(block.split(`BEGIN-${name}`).length, 2)
  }
  for (const name of absent) assert.ok(!block.includes(`BEGIN-${name}`), `unexpected ${name}`)
}

// Check the actual nested dispatches, not just the text run_code printed.
async function sequence(turn, agent, code, names) {
  const start = agent.session.ownEvents().length
  const step = await turn(program(code.join('\n')))
  const inner = agent.session.ownEvents().slice(start).filter(e => e.type === 'tool/ptc-dispatch').map(e => e.data)
  assert.deepEqual(inner.map(e => e.name), names, step.output.slice(0, 300))
  assert.equal(step.result.isError, false, step.output.slice(0, 300))
  return { ...step, inner }
}

function printed(step, index, expected) {
  const inner = step.inner[index]
  assert.ok(!inner.isError)
  assert.deepEqual(JSON.parse(text(inner)), expected)
  const rendered = text(inner)
  assert.equal(step.output.split(rendered).length, 2, step.output.slice(0, 300))
}

async function tail(turn, agent) {
  const call = calls(turn, agent)
  const first = await call(persist('editor', pair))
  const editor = JSON.parse(first.output)
  assert.equal(editor.revision, 1)
  const warning = /local-note: not selected/
  assert.match(section(first.after), warning)
  const unchecked = await sequence(turn, agent, [work], ['read'])
  assert.ok(unchecked.output.includes(evidence))
  assert.doesNotMatch(unchecked.output, /complete|not-selected/)
  assert.match(section(unchecked.after), warning)
  bodies(unchecked.after, ['editor'], ['local-note'])

  const step = await sequence(turn, agent, [
    work, report(check(pair)), invoke(persist('local-note')), report(check(pair)),
  ], ['read', 'workflows_skill_use', 'skill', 'workflows_skill_use'])
  assert.ok(text(step.inner[0]).includes(evidence))
  assert.ok(step.output.includes(evidence))
  assert.ok(step.output.indexOf(evidence) < step.output.indexOf('not-selected'))
  printed(step, 1, incomplete('local-note', 'not-selected'))
  const note = JSON.parse(text(step.inner[2]))
  assert.equal(note.status, 'selected')
  assert.equal(note.revision, 2)
  printed(step, 3, incomplete('local-note', 'not-provided'))
  assert.doesNotMatch(step.output, /BEGIN-|useId/)
  bodies(step.after, pair)
  const latest = request => text(sources(request, 'workflows-skill-use').findLast(m => m.source.form === 'uses'))
  assert.doesNotMatch(latest(step.after), warning)
  assert.match(latest(step.after), /local-note: previous dependency gap cleared/)

  const next = await sequence(turn, agent, [report(check(pair)), invoke(list)], ['workflows_skill_use', 'workflows_skill_use'])
  bodies(next.before, pair)
  printed(next, 0, complete)
  const state = JSON.parse(text(next.inner[1]))
  assert.equal(state.revision, 2)
  assert.deepEqual(state.uses.map(u => u.useId).sort(), [editor.use.useId, note.use.useId].sort())

  // Even a byte-identical replacement cannot inherit an ended use’s proof.
  const replacement = await sequence(turn, agent, [
    invoke(end(note.use.useId, 2)), invoke(persist('local-note')), report(check(pair)),
  ], ['workflows_skill_use', 'skill', 'workflows_skill_use'])
  const reopened = JSON.parse(text(replacement.inner[1]))
  assert.notEqual(reopened.use.useId, note.use.useId)
  assert.equal(reopened.body?.state, 'incomplete')
  assert.equal(reopened.body.reason, 'not-provided')
  printed(replacement, 2, incomplete('local-note', 'not-provided'))
  bodies(replacement.after, pair)
  assert.deepEqual(JSON.parse((await call(check(pair))).output), complete)

  // Ending a member invalidates even a still visible body. The declaration
  // remains in force only until its own use ends.
  const partial = await sequence(turn, agent, [invoke(end(reopened.use.useId, 4)), report(check(pair))],
    ['workflows_skill_use', 'workflows_skill_use'])
  bodies(partial.before, pair)
  printed(partial, 1, incomplete('local-note', 'not-selected'))
  assert.match(latest(partial.after), warning)
  const release = await call(end(editor.use.useId, 5))
  assert.equal(JSON.parse(release.output).revision, 6)
  assert.doesNotMatch(latest(release.after), warning)
  assert.match(latest(release.after), /editor: last use ended/)
  const idle = await call(list)
  assert.deepEqual(JSON.parse(idle.output).uses, [])
  bodies(idle.before, pair)
  assert.deepEqual(sources(idle.before, 'workflows-skill-use'), sources(release.after, 'workflows-skill-use'))
  assert.deepEqual(JSON.parse((await call(check(['editor']))).output), incomplete('editor', 'not-selected'))
}

function declaration(request, preset) {
  capabilities(request, preset, true)
  const tool = preset === 'ptc' ? sdk(request) : JSON.stringify(request.tools.find(t => t.name === 'workflows_skill_use'))
  assert.ok(tool.includes('{action:check,required}'))
  assert.ok(tool.includes('check is read-only'))
  assert.ok(tool.includes('complete describes this check only'))
  assert.match(text(sources(request, 'skill-catalog').at(-1)), /MUST load/)
}

async function contract(ctx, run) {
  await requestProof(ctx, run)
  ctx.skills.register({ name: 'private-note', source: 'runtime', description: 'Only the user may read this.',
    content: body('private-note'), invocation: { modelInvocable: false, userInvocable: true } })
  for (const preset of ['ptc', 'standard']) {
    await run(preset, undefined, async (turn, agent) => {
      const call = calls(turn, agent)
      const first = await call(check(['editor']))
      declaration(first.before, preset)
      assert.deepEqual(JSON.parse(first.output), incomplete('editor', 'not-selected'))
      for (const name of ['absent-note', 'private-note']) {
        assert.deepEqual(JSON.parse((await call(check([name]))).output), unknown)
        const mixed = await call(check([name, 'editor']))
        assert.deepEqual(JSON.parse(mixed.output), { ...unknown, missing: [{ skill: 'editor', reason: 'not-selected' }] })
      }
      if (preset === 'ptc') {
        // Force a real SDK replacement. The first declaration remaining
        // somewhere in history is not sufficient evidence of restoration.
        const restore = agent.ctx.tools.restrict({ deny: ['workflows_skill_use'] })
        try {
          const hidden = (await turn()).before
          capabilities(hidden, 'ptc', false, false)
          assert.ok(!sdk(hidden).includes('{action:check,required}'))
        } finally { restore() }
        const updated = await call(check(['editor']))
        declaration(updated.before, preset)
        assert.deepEqual(JSON.parse(updated.output), incomplete('editor', 'not-selected'))
        // A rejected check must not swallow preceding work. Keep the two
        // outputs distinct; a failed query never means complete.
        const invalid = await sequence(turn, agent, [
          work, `try { ${invoke(check([]))} } catch (error) { inspect(error.toolName) }`,
        ], ['read', 'workflows_skill_use'])
        assert.ok(invalid.output.includes(evidence))
        assert.equal(invalid.inner[1].isError, true)
        assert.match(text(invalid.inner[1]), /Invalid Skill use request/)
        assert.doesNotMatch(invalid.output, /complete/)
        assert.equal(JSON.parse((await call(list)).output).revision, 0)
        return
      }
      const ordinary = await call(skill('local-note'))
      assert.ok(ordinary.output.includes(body('local-note')))
      const history = await call(check(['local-note']))
      assert.ok(history.before.messages.some(m => m.role === 'tool' && text(m) === ordinary.output))
      assert.deepEqual(JSON.parse(history.output), incomplete('local-note', 'not-selected'))
      const opened = await call(persist('editor'))
      const original = JSON.parse(opened.output).use
      assert.deepEqual(JSON.parse((await call(check(['editor']))).output), complete)
      const wrong = [{ action: 'check' }, { action: 'check', required: pair, intent: 'submit' },
        ...[[], 'editor', ['editor', 'editor'], ['bad name'], ['a'.repeat(4093)], Array.from({ length: 33 }, (_, i) => `note-${i}`)]
          .map(required => ({ action: 'check', required }))]
      for (const request of wrong) {
        const denied = await call(use(request), undefined, true)
        assert.match(denied.output, /Invalid Skill use request/)
      }
      const final = JSON.parse((await call(list)).output)
      assert.equal(final.revision, 1)
      assert.deepEqual(final.uses.map(row => row.useId), [original.useId])
    })
  }
}

async function pressure(ctx, run) {
  await run('ptc', undefined, async (turn, agent) => {
    const call = calls(turn, agent)
    const required = ['review', 'chapter']
    const first = JSON.parse((await call(persist('review'))).output)
    const large = JSON.parse((await call(persist('chapter'))).output)
    const prior = await call(check(required))
    assert.deepEqual(JSON.parse(prior.output), complete)
    bodies(prior.before, required)
    const compaction = ctx.agentPresets.serviceFor(agent, 'compaction')
    assert.ok(await compaction.compactNow(agent, new AbortController().signal))
    assert.ok(agent.session.ownEvents().some(e => e.type === 'compaction/summary'))
    const restored = await call(check(required))
    bodies(restored.before, required)
    assert.deepEqual(JSON.parse(restored.output), complete)

    agent.model.select({ provider: 'offline', model: 'tight' })
    const tight = await call(check(['chapter']))
    assert.equal(tight.before.model, 'tight')
    assert.match(section(tight.before), /chapter: not supplied/)
    bodies(tight.before, ['review'], ['chapter'])
    assert.deepEqual(JSON.parse(tight.output), incomplete('chapter', 'capacity'))
    const denied = await call(use({ action: 'reread', useId: large.use.useId }))
    bodies(denied.before, ['review'], ['chapter'])
    const receipt = JSON.parse(denied.output)
    assert.equal(receipt.body?.state, 'incomplete')
    assert.equal(receipt.body.reason, 'capacity')
    assert.deepEqual(JSON.parse((await call(check(['review']))).output), complete)
    const state = JSON.parse((await call(list)).output)
    assert.equal(state.revision, 2)
    assert.deepEqual(state.uses.map(u => u.useId).sort(), [first.use.useId, large.use.useId].sort())
    const released = await call(end(large.use.useId, 2))
    assert.equal(JSON.parse(released.output).status, 'ended')
    bodies(released.after, ['review'], ['chapter'])
    assert.deepEqual(JSON.parse((await call(check(['review']))).output), complete)
  })
}

async function withdrawal(run, rpc) {
  async function save(persistentUse) {
    const { revision, ...prior } = await rpc('readPolicy', {})
    const intent = { ...prior, policyVersion: 2, defaults: { ...prior.defaults, skills: { ...prior.defaults?.skills, persistentUse } } }
    const saved = await rpc('savePolicy', { expectedRevision: revision, intent })
    assert.equal(saved.revision, revision + 1)
    assert.equal(saved.defaults.skills.persistentUse, persistentUse)
  }
  await run('ptc', undefined, async (turn, agent) => {
    const call = calls(turn, agent)
    const required = ['local-note']
    const original = JSON.parse((await call(persist('local-note'))).output).use
    const prior = await sequence(turn, agent, [work, report(check(required))], ['read', 'workflows_skill_use'])
    bodies(prior.before, required)
    printed(prior, 1, complete)
    await save(false)
    try {
      const disabled = await call(check(required))
      capabilities(disabled.before, 'ptc', false)
      bodies(disabled.before, [], required)
      assert.deepEqual(JSON.parse(disabled.output), incomplete('local-note', 'unavailable'))
      await call(use({ action: 'reread', useId: original.useId }), undefined, true)
    } finally { await save(true) }
    const restored = await call(check(required))
    declaration(restored.before, 'ptc')
    bodies(restored.before, [], required)
    assert.deepEqual(JSON.parse(restored.output), incomplete('local-note', 'not-selected'))
    const closed = JSON.parse((await call(use({ action: 'list', state: 'closed' }))).output)
    assert.equal(closed.revision, 2)
    assert.deepEqual(closed.uses.map(u => [u.useId, u.cause]), [[original.useId, 'persistent-use-disabled']])
    const fresh = await call(persist('local-note'))
    assert.notEqual(JSON.parse(fresh.output).use.useId, original.useId)
    bodies(fresh.after, required)
    assert.deepEqual(JSON.parse((await call(check(required))).output), complete)
  })
}

async function shadow(ctx, run) {
  // Copy the complete manager, including its execute function. A nearer winner
  // with the same name, schema and closure cannot inherit the plugin's evidence.
  let copy
  for (const preset of ['standard', 'ptc']) {
    await run(preset, undefined, async (turn, agent) => {
      const call = calls(turn, agent)
      await call(persist('review'))
      assert.deepEqual(JSON.parse((await call(check(['review']))).output), complete)
      if (!copy) copy = { ...ctx.tools.get('workflows_skill_use', agent) }
      const restore = agent.ctx.tools.register(copy)
      try {
        const denied = await call(check(['review']), undefined, true)
        assert.doesNotMatch(denied.output, /complete|BEGIN-|useId/)
        bodies(denied.before, [], ['review'])
      } finally { restore() }
    })
  }
  await run('ptc', undefined, async (turn, agent) => {
    const call = calls(turn, agent)
    const required = ['local-note']
    const original = JSON.parse((await call(persist('local-note'))).output).use
    const add = use({ action: 'add', useId: original.useId, reason: 'Separate proof',
      operationId: 'another', expectedRevision: 1 })

    // Change the real registry after the successful check but before add.
    // The observer neither denies the call nor supplies any tool result.
    let restore
    const stop = ctx.tools.guard(exec => {
      if (exec.name !== 'read' || restore) return
      restore = agent.ctx.get('skills').register({ name: 'local-note', source: 'runtime',
        provider: 'other', description: 'A different note.', content: body('other') })
    })
    try {
      const step = await sequence(turn, agent, [
        report(check(required)), work, `try { ${invoke(add)} } catch (error) { inspect(error.toolName) }`,
        report(check(required)), invoke(list),
      ], ['workflows_skill_use', 'read', 'workflows_skill_use', 'workflows_skill_use', 'workflows_skill_use'])
      assert.ok(restore)
      bodies(step.before, required)
      printed(step, 0, complete)
      assert.ok(step.output.includes(evidence))
      assert.equal(step.inner[2].isError, true)
      assert.match(text(step.inner[2]), /Cannot verify/)
      printed(step, 3, incomplete('local-note', 'unavailable'))
      const current = JSON.parse(text(step.inner[4]))
      assert.equal(current.revision, 1)
      assert.deepEqual(current.uses.map(u => u.useId), [original.useId])
      bodies(step.after, [], ['local-note', 'other'])
      const closed = JSON.parse((await call(use({ action: 'list', state: 'closed' }))).output)
      assert.deepEqual(closed.uses.map(u => [u.useId, u.cause]), [[original.useId, 'source-changed']])
      assert.deepEqual(JSON.parse((await call(check(required))).output), unknown)
    } finally { stop(); restore?.() }
    const repair = await call(persist('local-note'))
    assert.notEqual(JSON.parse(repair.output).use.useId, original.useId)
    bodies(repair.after, required)
    assert.deepEqual(JSON.parse((await call(check(required))).output), complete)
  })
}

export async function exercise(ctx, { install, phase, ids, takeover }, load) {
  if (install) await installArchive(ctx, install)
  await verifyInstalledArchive(ctx)
  if (install) {
    await ready(ctx)
    await configure(ctx, operatorGateway(ctx), { reminder: true })
    await writeFile('project/proof.txt', evidence)
    await saveNext(ctx, true)
    return 'installed'
  }
  if (phase === 'engineering' || phase === 'resume-engineering') return engineering(ctx, await offline(ctx, load), ids, takeover)
  const run = await driver(ctx, load)
  if (phase === 'tail') await run('ptc', undefined, tail)
  else if (phase === 'contract') await contract(ctx, run)
  else if (phase === 'pressure') await pressure(ctx, run)
  else if (phase === 'withdraw') await withdrawal(run, operatorGateway(ctx))
  else if (phase === 'shadow') await shadow(ctx, run)
  else if (phase === 'authoring') await authoring(ctx, operatorGateway(ctx), run)
  else assert.fail('Unknown phase: ' + phase)
  return phase
}

async function nativeOriginal(rpc, { agent, child }, preset) {
  const api = (method, request = {}) => rpc(method, { input: { sessionId: agent.id, request } })
  const { leadRef, workspaceId, policyRevision } = await api('deliverySettings')
  await api('configureDelivery', { workspaceId, expectedPolicyRevision: policyRevision, confirmed: true, operationId: 'engineering-start', expectedGrantRevision: 0, enabled: true,
    leadRef, level: 'L0', grants: { lead: ['facts', 'inboxBody', 'inboxUpdate'], member: [], operator: ['facts', 'inboxBody'] } })
  const [entry] = await child('proof', `Original for ${preset}\nFinal line.`, false)
  const page = await api('inbox', { action: 'list' })
  const original = page.items.find(item => item.messageId === entry.data.id)
  assert.deepEqual(original.blocks, entry.data.content)
  return original
}

async function listedOriginal(ctx, peer, { agent, call, requests }, preset) {
  const marker = `HEAD-${preset}\n中间-${preset} "quoted" END-${preset}`
  const start = agent.session.seq, before = requests.length
  const sender = await send(ctx, peer, agent, 'proof', marker)
  const events = await agent.session.readEvents(start, agent.session.seq)
  const originals = events.filter(e => e.type === 'agent/inbox/spliced').flatMap(e => e.data.inserted)
    .filter(m => m.source.senderSessionId === sender)
  assert.deepEqual(originals.map(m => m.source.kind), ['agent-message', 'subagent-settled'])
  assert.equal(originals[0].content[1].text, marker)
  assert.equal(requests.length - before, 2)
  for (const [i, request] of requests.slice(before).entries()) {
    const notices = sources(request, 'workflows-inbox').filter(m => m.source.form === 'notice')
    assert.deepEqual(notices.map(m => m.source.messageId), originals.slice(0, i + 1).map(m => m.id))
    const visible = JSON.stringify(request.messages)
    for (const part of [`HEAD-${preset}`, `中间-${preset}`, `END-${preset}`]) assert(!visible.includes(part))
  }
  const page = await call('workflows_inbox', { action: 'list' })
  assert.deepEqual(page.items.map(i => i.messageId), originals.map(m => m.id))
  assert.deepEqual(page.items.map(i => i.blocks), originals.map(m => m.content))
  return page.items[0]
}

// Count both ordinary blocks and JSON inside tool results (including run_code).
function copies(request, body) {
  const encoded = JSON.stringify(body).slice(1, -1)
  let count = 0
  for (const message of request.messages) for (const block of message.content) {
    if (block.type !== 'text') continue
    count += block.text.split(body).length - 1
    if (encoded !== body) count += block.text.split(encoded).length - 1
  }
  return count
}

async function engineering(ctx, peer, ids, takeover) {
  const rpc = operatorGateway(ctx)
  const path = join(process.cwd(), 'engineering', 'release')
  if (!ids) {
    const { id: workspaceId } = await ctx.workspaceRegistry.resolveByPath(join(process.cwd(), 'project'))
    const policy = await rpc('savePolicy', { expectedRevision: 0, intent: { policyVersion: 2, extensionEnabled: true,
      defaults: { workspace: { enabled: true } }, workspaceOverrides: {} } })
    assert.equal(policy.revision, 1)
    const workflows = request => operatorGateway(ctx)('workflows', { request: { workspaceId, ...request } })
    const { library, revision } = await workflows({ action: 'read' })
    const binding = { primary: 'local', local: { id: 'release', name: 'Engineering', path, hideCompanions: true }, extras: [], winners: {} }
    const saved = await workflows({ action: 'save', scope: 'workspace', revision, settings: { library, binding } })
    assert.deepEqual(saved.errors, [])
    if (takeover) {
      const settings = await rpc('saveInboxSettings', { input: { workspaceId, expectedRevision: 0, enabled: true } })
      assert.equal(settings.effective, true)
    }
  }
  const sessions = []
  for (const [preset, primary, next] of [['standard', 'lead-delivery', 'lead-reconcile'], ['ptc', 'owner-delivery', 'owner-next']]) {
    const required = [primary, next, 'tdd', 'verification']
    const expected = new Map()
    for (const skill of [...required, 'verification-suites']) {
      const source = await readFile(join(path, 'skills', skill, 'SKILL.md'), 'utf8')
      expected.set(skill, source.slice(source.indexOf('\n---\n') + 5))
    }
    const prior = ids?.[sessions.length]
    const result = {}
    result.id = await leadSession(ctx, peer, preset, prior?.id, async session => {
      const { agent, turn, call, requests } = session
      if (!prior) {
        await turn()
        const original = takeover ? await listedOriginal(ctx, peer, session, preset) : await nativeOriginal(rpc, session, preset)
        const { itemId, version, stateRevision: expectedStateRevision } = original
        const choice = await call('workflows_inbox', { action: 'update', operationId: 'select-proof',
          changes: [{ itemId, version, expectedStateRevision, to: 'current' }] })
        assert.equal(choice.results[0].status, 'applied')
        result.original = { itemId, version, blocks: original.blocks, id: original.messageId }
        for (const skill of expected.keys()) {
          const selection = persist(skill, skill === primary ? required : undefined)
          const [, after] = await turn(preset === 'ptc' ? program(report(selection)) : selection)
          const response = after.messages.findLast(m => m.role === 'tool')
          assert.equal(response.isError, false)
          assert.equal(JSON.parse(text(response)).status, 'selected')
        }
      }
      const original = prior?.original ?? result.original
      const verify = async restored => {
        const outcome = await call('workflows_skill_use', { action: 'check', required: takeover ? [...expected.keys()] : required })
        const request = requests.at(-2)
        const blocks = sources(request, 'workflows-skill-use').filter(m => m.source.form === 'method')
        assert.equal(blocks.length, 5, 'role pair, required specialties and one unrelated active method')
        const supplied = sources(request, 'workflows-delivery').filter(m => m.source.form === 'current')
        assert.equal(supplied.length, restored ? 1 : 0)
        if (restored) {
          assert.equal(supplied[0].source.itemId, original.itemId)
          assert.equal(supplied[0].source.version, original.version)
          assert.deepEqual(supplied[0].content.slice(1), original.blocks)
          assert.ok(!request.messages.some(m => m.id === original.id))
        } else if (takeover) {
          const listed = request.messages.find(m => m.role === 'tool' && text(m).includes(original.itemId))
          assert.ok(listed, 'the first list still supplies the selected original')
          const item = JSON.parse(text(listed)).items.find(i => i.messageId === original.id)
          assert.equal(item.itemId, original.itemId)
          assert.equal(item.version, original.version)
          assert.deepEqual(item.blocks, original.blocks)
        } else assert.deepEqual(request.messages.find(m => m.id === original.id).content, original.blocks)
        assert.equal(copies(withoutRecent(agent.session, request), original.blocks[1].text), 1, 'one copy of the selected original')
        for (const [name, content] of expected) {
          assert.equal(blocks.filter(m => text(m).endsWith(content)).length, 1, name)
          assert.equal(copies(withoutRecent(agent.session, request), content), 1, name)
        }
        assert.deepEqual(outcome, complete)
      }
      await verify(!!prior)
      const state = await call('workflows_skill_use', { action: 'list' })
      assert.equal(state.uses.length, expected.size)
      result.uses = state.uses.map(u => [u.skill, u.useId, u.version])
      if (prior) assert.deepEqual(result.uses, prior.uses)
      else {
        const engine = ctx.agentPresets.serviceFor(agent, 'compaction')
        const compact = async () => {
          const start = agent.session.seq
          assert.ok(await engine.compactNow(agent, new AbortController().signal))
          const events = await agent.session.readEvents(start, agent.session.seq)
          assert.ok(events.some(e => e.type === 'compaction/summary'))
          const surface = withoutRecent(agent.session, { messages: agent.session.deriveMessages() })
          assert.equal(copies(surface, original.blocks[1].text), 0, 'old original must leave before recovery')
          for (const [name, content] of expected) assert.equal(copies(surface, content), 0, name)
        }
        await compact()
        await verify(true)
        // Don't let the cold check pass by inheriting the warm recovery.
        if (takeover) await compact()
      }
    })
    sessions.push(result)
  }
  return ids ? 'resumed' : sessions
}
