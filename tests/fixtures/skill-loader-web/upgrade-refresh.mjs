import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { calls, driver, persist, section, sources, text, use } from './consumption-agent.mjs'
import { operatorGateway, ready, saveNext, verifyInstalledArchive } from './switch.mjs'
import { install, verifyRefusal, verifyRetiredReminder, version as target } from './upgrade.mjs'
export { prepare } from './browser-host.mjs'

const bundle = '@lmgatex/dsh-workflows'
const pair = ['alpha', 'beta']
const body = (name, id) => `BEGIN-${name}-${id}\nEvidence-${name}-${id}\nEND-${name}-${id}`

async function configure(ctx, rpc) {
  const project = join(process.cwd(), 'project')
  const path = join(project, 'releases')
  const releases = ['one', 'two'].map((id, i) => ({ id, name: 'Review', path, subdir: `v1.0.${i}`, versioned: true }))
  for (const { id, subdir } of releases) for (const name of pair) {
    const dir = join(path, subdir, 'skills', name)
    await mkdir(dir, { recursive: true })
    const meta = name === 'alpha' ? `metadata:\n  dsh-workflows-role-context: REMINDER-${id}\n` : ''
    await writeFile(join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: Check this.\n${meta}---\n${body(name, id)}`)
    await writeFile(join(dir, 'proof.txt'), `${name}-${id}`)
  }
  const { id: workspaceId } = await ctx.workspaceRegistry.create(project, 'Upgrade')
  const workflows = request => rpc('workflows', { request: { workspaceId, ...request } })
  const { revision, library } = await workflows({ action: 'read' })
  const binding = { primary: 'one', extras: [], winners: {} }
  const saved = await workflows({ action: 'save', revision, settings: { library: { ...library, sources: releases }, binding } })
  assert.equal(saved.effective.primary, 'one')
  return workspaceId
}

async function verify(request, id) {
  const managed = section(request)
  for (const name of pair) {
    assert.equal(managed.split(body(name, id)).length - 1, 1, `expected one complete ${name}-${id}: ${managed.slice(-240)}`)
    const block = sources(request, 'workflows-skill-use').map(text).find(s => s.includes(body(name, id)))
    const base = JSON.parse(block.match(/^Resource base: (.+)$/m)[1])
    assert.equal(await readFile(join(base.path, 'proof.txt'), 'utf8'), `${name}-${id}`)
  }
  if (id === 'two') assert.doesNotMatch(managed, /BEGIN-(alpha|beta)-one|invalidated/)
}

function verifyArchivedReminder(request) {
  // Native context updates repeat the entire snapshot. Only the last snapshot is current.
  const snapshots = sources(request, 'runtime-context').filter(m => m.source.form === 'snapshot')
  assert.ok(snapshots.length)
  for (const message of snapshots) {
    const roles = message.source.sections.filter(s => s.name === 'workflows-personal-role')
    const expected = roles.length || message === snapshots.at(-1) ? ['REMINDER-one'] : []
    assert.equal(roles.length, expected.length)
    assert.deepEqual(text(message).match(/REMINDER-(?:one|two)/g) ?? [], expected)
    if (roles.length) assert.ok(roles[0].text.includes(expected[0]))
  }
}

async function sample(turn, agent, id, { archived = false } = {}) {
  // No tool call or repair is scripted on this turn. The driver requires exactly one request.
  const { before } = await turn()
  await verify(before, id)
  if (archived) verifyArchivedReminder(before)
  else verifyRetiredReminder(agent, before, /REMINDER-(?:one|two)/)
  const call = calls(turn, agent)
  assert.deepEqual(JSON.parse((await call(use({ action: 'check', required: pair }))).output), { status: 'complete' })
  const page = JSON.parse((await call(use({ action: 'list' }))).output)
  assert.deepEqual(page.uses.map(u => u.skill), pair)
  return page
}

async function exercisePhase(ctx, { phase, saved }, load) {
  const rpc = operatorGateway(ctx)
  if (phase === 'install') return install(ctx, 'previous.tgz', '0.23.0')
  if (phase === 'configure') {
    await ready(ctx)
    assert.equal(ctx.pluginPackages.packageOf(bundle, ctx.baseUrl).version, '0.23.0')
    await saveNext(ctx, true)
    return { workspaceId: await configure(ctx, rpc) }
  }
  if (phase === 'upgrade') {
    await verifyRefusal(ctx, '0.23.0')
    return install(ctx, 'workflows.tgz', target)
  }
  await ready(ctx)
  const version = ctx.pluginPackages.packageOf(bundle, ctx.baseUrl).version
  const run = await driver(ctx, load)
  if (phase === 'seed') {
    assert.equal(version, '0.23.0')
    const sessions = []
    for (const preset of ['standard', 'ptc']) {
      const sessionId = await run(preset, undefined, async (turn, agent) => {
        const call = calls(turn, agent)
        for (const name of pair) assert.equal(JSON.parse((await call(persist(name, pair))).output).status, 'selected')
        await call({ name: 'workflows_role', args: { request: { action: 'select', skill: 'alpha' } } })
        const page = await sample(turn, agent, 'one', { archived: true })
        const current = await call({ name: 'workflows_role', args: { request: { action: 'current' } } })
        assert.equal(JSON.parse(current.output).skill, 'alpha')
        sessions.push({ preset, sessionId: agent.id, page })
      })
      assert.equal(sessions.at(-1).sessionId, sessionId)
    }
    return { ...saved, sessions }
  }
  assert.equal(phase, 'refresh')
  assert.equal(version, target)
  await verifyInstalledArchive(ctx)
  for (const { sessionId, preset, page } of saved.sessions) {
    const workflows = request => rpc('workflows', { request: { workspaceId: saved.workspaceId, sessionId, ...request } })
    async function change() {
      const { revision, session } = await workflows({ action: 'read' })
      assert.equal(session.primary, 'one')
      const result = await workflows({ action: 'switch', revision, mode: 'pin', versionId: 'two' })
      assert.equal(result.session.primary, 'two')
    }
    if (preset === 'standard') await change()
    await run(preset, sessionId, async (turn, agent) => {
      assert.equal(agent.id, sessionId)
      if (preset === 'ptc') {
        assert.deepEqual(await sample(turn, agent, 'one'), page)
        await change()
      }
      const next = await sample(turn, agent, 'two')
      const call = calls(turn, agent)
      for (const [i, prior] of page.uses.entries()) {
        const current = next.uses[i]
        assert.equal(current.useId, prior.useId)
        assert.notEqual(current.version, prior.version)
        const reread = JSON.parse((await call(use({ action: 'reread', useId: prior.useId }))).output)
        assert.equal(reread.use.version, current.version)
        assert.equal(reread.body.state, 'verified')
      }
      assert.deepEqual(await sample(turn, agent, 'two'), next)
    })
  }
  return { restored: true }
}

export async function exercise(ctx, input, load) {
  assert.match(ctx.webServer.getOrigin(), /^http:\/\/127\.0\.0\.1:\d+$/)
  const result = await exercisePhase(ctx, input, load)
  const closed = once(process, 'disconnect')
  process.send(result)
  await closed
}
