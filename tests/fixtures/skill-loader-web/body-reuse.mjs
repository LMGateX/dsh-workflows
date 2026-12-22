import assert from 'node:assert/strict'
import { body, persist, program, section, skill, text } from './consumption-agent.mjs'
import { leadSession, offline, originalInboxValue } from './delivery-agent.mjs'
import { enable, send } from './delivery-takeover.mjs'
import { saveNext } from './switch.mjs'

// Count actual model text, not the dispatch, retained SDK value or tool arguments.
function copies(request, value) {
  return request.messages.reduce((n, message) => n + message.content.reduce((count, block) =>
    block.type === 'text' ? count + block.text.split(value).length - 1 : count, 0), 0)
}

const last = request => request.messages.findLast(m => m.role === 'tool')
async function compact(ctx, { agent, summaries, turn }) {
  const service = ctx.agentPresets.serviceFor(agent, 'compaction')
  assert(await service.compactNow(agent, new AbortController().signal))
  assert.equal(summaries.length, 1)
  return (await turn())[0]
}

async function skills(ctx, preset, session, enhanced) {
  const { agent, turn } = session
  const ptc = preset === 'ptc'
  const name = 'review', expected = body(name)
  // The original incident used a stock filesystem Skill across three turns.
  // Check the actual preset winner, not only the test workflow provider.
  const marker = '# DeepSeek Harness documentation'
  for (let turnIndex = 0; turnIndex < 3; turnIndex++) {
    const start = agent.session.seq
    const [, request] = await turn(ptc ? program('inspect((await tools.skill({name:"dsh-doc"})).content)') : skill('dsh-doc'))
    const raw = (await agent.session.readEvents(start, agent.session.seq))
      .filter(e => e.type === 'tool/result' && e.surfaceOp === 'append')
    assert.equal(raw.length, 1)
    assert.equal(raw[0].data.message.isError, false)
    assert.equal(copies({ messages: [raw[0].data.message] }, marker), 1)
    assert.equal(copies(request, marker), 1, `${preset} dsh-doc read ${turnIndex + 1}, enhanced=${enhanced}`)
  }
  const counts = []
  async function read(call, code, times = 1) {
    const start = agent.session.seq
    const [, response] = await turn(ptc ? program(code) : call)
    const result = last(response)
    assert.equal(result.isError, false, text(result).slice(0, 200))
    const events = await agent.session.readEvents(start, agent.session.seq)
    const raw = events.filter(e => e.type === 'tool/result' && e.surfaceOp === 'append')
    assert.equal(raw.length, 1)
    const original = raw[0].data.message
    assert.equal(original.toolCallId, result.toolCallId)
    if (call.args.mode !== 'persistent') {
      assert.equal(text(original).split(expected).length - 1, ptc ? times : 1)
      if (ptc) {
        const calls = events.filter(e => e.type === 'tool/ptc-dispatch').map(e => e.data)
        assert.equal(calls.length, times)
        assert(calls.every(c => c.name === 'skill' && c.rootCallId === original.toolCallId && text(c).includes(expected)))
        assert.equal(text(result).split('side-output').length - 1, times)
      }
    }
    counts.push(copies(response, expected))
    return response
  }
  if (ptc) {
    const [, hidden] = await turn(program('await tools.skill({name:"review"})'))
    assert.equal(copies(hidden, expected), 0)
  }
  const show = 'inspect((await tools.skill({name:"review"})).content); inspect("side-output")'
  const ordinary = await read(skill(name), show)
  const index = ordinary.messages.indexOf(last(ordinary))
  const frozen = structuredClone(last(ordinary))
  const duplicate = await read(skill(name), `${show}; ${show}`, 2)
  assert.deepEqual(duplicate.messages[index], frozen)
  if (!enhanced) {
    counts.push(copies(await compact(ctx, session), expected))
    await read(skill(name), show)
    return counts
  }
  const selected = await read(persist(name), 'inspect(await tools.skill({name:"review",mode:"persistent"}))')
  assert(section(selected).includes(expected))
  const again = await read(skill(name), show)
  for (const request of [selected, again]) {
    assert.deepEqual(request.messages[index], frozen)
    assert.equal(section(request).split(expected).length - 1, 1)
  }
  assert.ok(!text(last(again)).includes(expected))
  counts.push(copies(await compact(ctx, session), expected))
  return counts
}

const list = { action: 'list' }
const first = 'INBOX-FIRST-' + '原文'.repeat(100) + '-TAIL'
const key = ({ itemId, version }) => ({ itemId, version })
async function inbox(ctx, peer, preset, session, incremental) {
  const { agent, turn, requests } = session
  const ptc = preset === 'ptc'
  await turn()
  await send(ctx, peer, agent, 'reporter', first)
  assert.equal(copies(requests.at(-1), first), 0)
  const counts = []
  async function read(request, code) {
    const start = agent.session.seq
    const [, response] = await turn(ptc ? program(code ?? `inspect(await tools.workflows_inbox(${JSON.stringify({ request })}))`)
      : { name: 'workflows_inbox', args: { request } })
    const page = await originalInboxValue(agent, preset, start, response)
    return { page, response }
  }
  if (incremental) {
    const second = 'INBOX-SECOND-新到件-TAIL'
    const known = (await read(list)).page.items
    assert.equal(known.length, 2)
    assert.equal(known[0].blocks[1].text, first)
    await send(ctx, peer, agent, 'second', second)
    const delta = await read({ ...list, excludeVersions: known.map(key) })
    assert.equal(delta.page.items.length, 2)
    assert.equal(delta.page.items[0].blocks[1].text, second)
    const all = await read(list)
    assert.deepEqual(all.page.items.map(key), [...known, ...delta.page.items].map(key))
    const cleared = await compact(ctx, session)
    const versions = [key(known[0])]
    const restored = await read({ ...list, versions })
    assert.deepEqual(restored.page.items[0].blocks, known[0].blocks)
    const forced = await read({ ...list, versions: [...versions, key(delta.page.items[0])] })
    assert.deepEqual(forced.page.items.map(key), [versions[0], key(delta.page.items[0])])
    assert(text(last(forced.response)).includes(first))
    assert(text(last(forced.response)).includes(second))
    return [delta.response, all.response, cleared, restored.response, forced.response]
      .map(request => [copies(request, first), copies(request, second)])
  }
  if (ptc) {
    const split = 'inspect(item.seq,item.sender,item.blocks)'
    const { page, response } = await read(list, [
      'const page = await tools.workflows_inbox({request:{action:"list"}})',
      'const item = page.items[0]',
      split, 'inspect("between-items")', split,
    ].join('; '))
    assert.equal(page.items[0].blocks[1].text, first)
    assert(text(last(response)).includes('between-items'))
    counts.push(copies(response, first))
    const start = agent.session.seq
    const [, retained] = await turn(program(`${split}; inspect("after-items")`))
    assert(!(await agent.session.readEvents(start, agent.session.seq)).some(e => e.type === 'tool/ptc-dispatch'))
    assert(text(last(retained)).includes('after-items'))
    counts.push(copies(retained, first))
  }
  const full = await read(list)
  assert.equal(full.page.items[0].blocks[1].text, first)
  const repeat = await read(list)
  assert.deepEqual(repeat.page.items, full.page.items)
  const exact = await read({ action: 'list', versions: [key(full.page.items[0])] })
  assert.deepEqual(exact.page.items, [full.page.items[0]])
  assert.ok(text(last(exact.response)).includes(first))
  assert.match(text(last(repeat.response)), /bodyRef/)
  const origin = full.response.messages.findIndex(m => m.role === 'tool' && text(m).includes(first))
  assert.notEqual(origin, -1)
  for (const step of [repeat, exact]) assert.deepEqual(step.response.messages[origin], full.response.messages[origin])
  counts.push(...[full, repeat, exact].map(({ response }) => copies(response, first)))
  if (ptc) {
    // Both projections touch one outer tool result. Neither may discard the
    // other projection, nor the unrelated lines between their inputs.
    const mix = [
      'inspect((await tools.skill({name:"review"})).content)',
      'inspect("mixed-side-output")',
      'inspect(await tools.workflows_inbox({request:{action:"list"}}))',
    ].join('; ')
    const [, mixed] = await turn(program(`${mix}; ${mix}`))
    assert.equal(last(mixed).isError, false)
    assert.equal(text(last(mixed)).split('mixed-side-output').length - 1, 2)
    const position = mixed.messages.indexOf(last(mixed))
    const frozen = structuredClone(last(mixed))
    const [next] = await turn()
    assert.deepEqual(next.messages[position], frozen)
    for (const response of [mixed, next]) counts.push([copies(response, first), copies(response, body('review'))])
  }
  return counts
}

export async function exercise(ctx, { phase, install }, load) {
  const peer = await offline(ctx, load)
  if (install) await enable(ctx, install)
  const observations = {}
  for (const preset of ['standard', 'ptc']) {
    await leadSession(ctx, peer, preset, undefined, async session => {
      observations[preset] = phase === 'inbox' || phase === 'incremental'
        ? await inbox(ctx, peer, preset, session, phase === 'incremental')
        : await skills(ctx, preset, session, phase === 'enhanced')
    })
  }
  if (phase === 'stock') await saveNext(ctx, true)
  return observations
}
