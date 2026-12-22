import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { writeAuthoringExample } from '../workflow-authoring-example.mjs'
import { calls, persist, program, section, skill, sources, text, use } from './consumption-agent.mjs'

const helper = 'workflow-authoring'
const owner = ['lab-owner', 'lab-next']
const lead = ['lab-lead', 'lab-reconcile']

export async function authoring(ctx, rpc, run) {
  const bundle = ctx.pluginPackages.packageOf('@lmgatex/dsh-workflows', ctx.baseUrl).dir
  const guide = await readFile(join(bundle, 'docs/workflow-guide.md'), 'utf8')
  const sample = guide.match(/workflows_skill_use\(\{request:(\{.*?\})\}\)/)?.[1]
  assert.ok(sample, 'installed guide must include a check request')
  const requested = JSON.parse(sample)
  assert.deepEqual(requested, { action: 'check', required: owner })
  const cwd = join(process.cwd(), 'lab')
  await mkdir(cwd)
  const path = await writeAuthoringExample(cwd, bundle)
  const { id: workspaceId } = await ctx.workspaceRegistry.create(cwd, 'Authoring')
  const workflows = request => rpc('workflows', { request: { workspaceId, ...request } })
  const { library, revision } = await workflows({ action: 'read' })
  const binding = { primary: 'local', local: { id: 'inline', name: 'handoff-lab', path, hideCompanions: true }, extras: [], winners: {} }
  const saved = await workflows({ action: 'save', scope: 'workspace', revision, settings: { library, binding } })
  assert.deepEqual(saved.errors, [])
  const enabled = await workflows({ action: 'authoring', enabled: true, revision: saved.revision })
  assert.equal(enabled.authoringEnabled, true)
  const bodies = new Map()
  for (const name of [...lead, ...owner]) {
    const en = await readFile(join(path, name, 'SKILL.md'), 'utf8')
    const zh = await readFile(join(path, name, 'SKILL.zh-CN.md'), 'utf8')
    assert.match(zh, /^description: "\[mode=persistent\] /m)
    assert.match(zh, /立即停止/)
    bodies.set(name, en.split('\n---\n')[1].trim())
  }
  for (const pair of [lead, owner]) await run('ptc', undefined, async (turn, agent) => {
    const call = calls(turn, agent)
    const first = await turn(program(`inspect((await tools.skill({name:"${helper}"})).content)`))
    assert.equal(first.result.isError, false)
    const catalog = sources(first.before, 'skill-catalog').at(-1).source.entries
    assert.equal(catalog.filter(e => e.name === helper).length, 1)
    assert.match(first.output, /apply each required check to fresh facts/)
    const membership = text(sources(first.before, 'workflows-identity').at(-1))
    assert.match(membership, /Primary: "handoff-lab"\nSkills: lab-lead, lab-next, lab-owner, lab-reconcile\n/)
    assert.ok(!membership.includes(helper))
    for (const name of pair) assert.match(catalog.find(e => e.name === name).description, /^\[mode=persistent\] /)
    const wrong = await call(skill(pair[0]), undefined, true)
    assert.match(wrong.output, /Requires mode=/)
    assert.equal(JSON.parse((await call(use({ action: 'list' }))).output).revision, 0)
    const primary = JSON.parse((await call(persist(pair[0], pair))).output)
    const review = JSON.parse((await call(persist(pair[1]))).output)
    const check = use(pair === owner ? requested : { action: 'check', required: pair })
    function supplied(request) {
      for (const name of pair) assert.equal(section(request).split(bodies.get(name)).length, 2)
    }
    if (pair === lead) {
      const ready = await call(check)
      supplied(ready.before)
      assert.deepEqual(JSON.parse(ready.output), { status: 'complete' })
    } else {
      // The caller chooses whether a fresh invocation is mandatory. Neither
      // convention lets check() decide if the range fix is ready for review.
      for (const reload of [true, false]) for (const range of ['11–19', '11–20']) {
        await writeFile(join(cwd, 'result.txt'), `Empty: 0–0; normal: ${range}`)
        if (reload) {
          const again = JSON.parse((await call(persist(pair[1]))).output)
          assert.equal(again.status, 'reused')
          assert.equal(again.use.useId, review.use.useId)
        }
        const step = await turn(program([
          "inspect((await tools.read({ file_path: 'result.txt' })).lines[0].text)",
          `inspect(JSON.stringify(await tools.workflows_skill_use(${JSON.stringify(check.args)})))`,
        ].join('\n')))
        supplied(step.before)
        assert.equal(step.result.isError, false)
        assert.deepEqual(step.output.trim().split('\n'), [`Empty: 0–0; normal: ${range}`, '{"status":"complete"}'])
      }
    }
    const state = JSON.parse((await call(use({ action: 'list' }))).output)
    assert.equal(state.revision, 2)
    assert.deepEqual(state.uses.map(u => u.useId).sort(), [primary.use.useId, review.use.useId].sort())
    for (const [i, receipt] of [review, primary].entries()) {
      await call(use({ action: 'end', useId: receipt.use.useId, expectedRevision: i + 2, operationId: `release-${i}` }))
    }
    const idle = await call(use({ action: 'list' }))
    assert.deepEqual(JSON.parse(idle.output).uses, [])
    supplied(idle.before)
    for (const name of pair) assert.ok(section(idle.before).includes(`${name}: last use ended`))
    const ended = JSON.parse((await call(check)).output)
    assert.equal(ended.status, 'incomplete')
    assert.deepEqual(ended.missing.map(m => m.skill).sort(), [...pair].sort())
  }, { cwd })
}
