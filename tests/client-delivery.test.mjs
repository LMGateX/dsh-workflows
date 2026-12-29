import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as React from 'react'
import { ok, mount, page, original } from './delivery-panel-fixture.mjs'

test('session settings identify current read coverage independently of the grant start', async t => {
  const f = await mount(t, { settings: true, access: { startSeq: 41 } })
  await f.select('session', 'a')
  assert.match(f.get('settings').textContent, /当前读取覆盖起点：41.*并非会话授权起点/)
  assert.doesNotMatch(f.get('settings').textContent, /启用时从当前日志末尾开始/)
})

test('session grants distinguish inherited lead access from current takeover and explicit operator rights', async t => {
  const f = await mount(t, { settings: true, lang: 'en', access: { source: 'workspace', grantRevision: 0, takeover: false,
    grants: { lead: ['inboxBody', 'inboxUpdate'], operator: [], member: [] } } })
  await f.select('session', 'a')
  assert.match(f.get('settings').textContent, /Workspace override.*Native delivery/)
  assert.equal(f.get('lead-inboxBody').checked, true)
  assert.equal(f.get('operator-inboxBody').checked, false)
  f.access.takeover = true
  await f.click('reload')
  assert.match(f.get('settings').textContent, /Short notices/)
  assert.deepEqual(f.writes, [])
})

test('delivery settings target only the selected main session and submit explicit grants at the saved revision', async t => {
  const f = await mount(t, { settings: true, lang: 'en', access: { enabled: false, grants: { lead: [], operator: [], member: [] } } })
  assert.ok(f.get('settings'), 'missing independent delivery settings')
  assert.equal(f.get('session').value, '')
  await f.select('session', 'child')
  assert.equal(f.get('save'), undefined)
  assert.deepEqual(f.reads, [])
  await f.select('session', 'a')
  assert.deepEqual(f.reads, [{ sessionId: 'a', request: {} }])
  assert.equal(f.get('enabled').checked, false)
  assert.equal(f.get('member-inboxBody'), undefined)
  assert.equal(f.get('member-link'), undefined)
  assert.equal(f.get('operator-inboxUpdate').disabled, true)
  await f.click('enabled'); await f.click('lead-facts'); await f.click('lead-link')
  await f.click('operator-inboxBody'); await f.click('operator-inboxUpdate'); await f.select('level', 'L1')
  assert.equal(f.writes.length, 0)
  await f.click('save')
  const [{ sessionId, request }] = f.writes
  assert.equal(sessionId, 'a')
  assert.equal(request.expectedGrantRevision, 3)
  assert.deepEqual([request.workspaceId, request.expectedPolicyRevision, request.confirmed], ['w', 7, true])
  assert.ok(request.operationId)
  assert.equal(request.leadRef, 'verified')
  assert.equal(request.enabled, true)
  assert.equal(request.level, 'L1')
  assert.deepEqual(request.grants, { lead: ['facts', 'link'], operator: ['inboxBody', 'inboxUpdate'], member: [] })
  assert.match(f.get('settings').textContent, /Saved[.]/)
  await f.click('lead-link')
  assert.doesNotMatch(f.get('settings').textContent, /Saved[.]/)
})

test('restoring a session previews inherited rights and confirms only the selected scope and revisions', async t => {
  const policy = { enabled: true, level: 'L1', grants: { lead: ['facts'], member: [], operator: [] } }
  const f = await mount(t, { settings: true, inherited: { ...policy, source: 'global' }, remote: {
    readDeliveryPolicy: async () => ok({ workspaceId: 'w', revision: 7, policy, source: 'global', supportedRights }),
  } })
  await f.select('session', 'a')
  assert.match(f.get('settings').textContent, /会话例外/)
  await f.click('inherit')
  assert.match(f.get('settings').textContent, /全局默认.*L1.*查看事实/)
  assert.equal(f.writes.length, 0)
  const leadRef = f.access.leadRef
  await f.click('save')
  assert.match(f.get('session-source').textContent, /全局默认/)
  assert.deepEqual(f.writes, [{ sessionId: 'a', request: { inherit: true, leadRef, confirmed: true, workspaceId: 'w',
    operationId: f.writes[0].request.operationId, expectedGrantRevision: 3, expectedPolicyRevision: 7 } }])
})

test('workspace policy shows actual source and saves an independently confirmed role matrix', async t => {
  const writes = []
  const policy = { enabled: true, level: 'L1', grants: { lead: ['facts'], operator: [], member: [] } }
  const f = await mount(t, { settings: true, lang: 'en', remote: {
    readDeliveryPolicy: async () => ok({ workspaceId: 'w', revision: 7, source: 'global', supportedRights, policy }),
    saveDeliveryPolicy: async input => {
      writes.push(input)
      return ok({ workspaceId: 'w', revision: 8, source: 'workspace', supportedRights, policy: input.policy })
    },
  } })
  assert.match(f.get('policy-source')?.textContent ?? '', /Global default.*Enabled.*L1/)
  assert.equal(f.get('policy-lead-facts').checked, true)
  assert.equal(f.get('policy-operator-inboxUpdate').disabled, true)
  assert.equal(f.get('policy-member-link'), undefined)
  await f.click('policy-operator-inboxBody'); await f.click('policy-operator-inboxUpdate')
  assert.deepEqual(writes, [])
  await f.click('policy-save')
  assert.deepEqual(writes, [{ workspaceId: 'w', expectedRevision: 7, confirmed: true, policy: { ...policy,
    grants: { lead: ['facts'], operator: ['inboxBody', 'inboxUpdate'], member: [] } } }])
  assert.match(f.get('policy-source').textContent, /Workspace override/)
  assert.equal(f.get('policy-save').disabled, true)
  assert.deepEqual(f.writes, [])
})

test('a session can explicitly stay off even before its parent enables delivery', async t => {
  const f = await mount(t, { settings: true, access: { source: 'none', enabled: false, grantRevision: 0, startSeq: null,
    grants: { lead: [], operator: [], member: [] } } })
  await f.select('session', 'a')
  assert.ok(f.get('override'))
  await f.click('override')
  assert.deepEqual(f.writes, [])
  await f.click('save')
  assert.equal(f.writes[0].request.enabled, false)
  assert.equal(f.writes[0].request.expectedGrantRevision, 0)
})

test('workspace can refuse even with no parent, then preview and restore the current global grant', async t => {
  const writes = []
  const policy = { enabled: true, level: 'L1', grants: { lead: ['inboxBody', 'inboxUpdate'], operator: [], member: [] } }
  const f = await mount(t, { settings: true, remote: {
    readDeliveryPolicy: async ({ workspaceId }) => ok(workspaceId === null
      ? { workspaceId, revision: 8, source: 'global', supportedRights, policy }
      : { workspaceId, revision: 7, source: 'none', supportedRights, policy: null }),
    saveDeliveryPolicy: async input => {
      writes.push(input)
      return ok({ workspaceId: 'w', revision: input.expectedRevision + 1, supportedRights,
        source: input.policy ? 'workspace' : 'global', policy: input.policy ?? policy })
    },
  } })
  assert.equal(f.get('policy-enabled').checked, false)
  assert.ok(f.get('policy-override'))
  await f.click('policy-override'); await f.click('policy-save')
  assert.equal(writes[0].policy.enabled, false)
  await f.click('policy-inherit')
  assert.match(f.window.document.body.textContent, /确认后跟随上级.*全局默认.*查看原文.*处置回件/)
  assert.equal(writes.length, 1)
  await f.click('policy-save')
  assert.deepEqual(writes[1], { workspaceId: 'w', expectedRevision: 8, policy: null, confirmed: true })
  assert.match(f.get('policy-source').textContent, /全局默认.*已开启/)
  assert.equal(f.get('policy-override').checked, false)
})

test('a global policy conflict locks the draft until reload, with no workspace changes carried across', async t => {
  const writes = []
  let revision = 4
  const f = await mount(t, { settings: true, remote: {
    readDeliveryPolicy: async ({ workspaceId }) => ok({ workspaceId, revision, source: 'none', supportedRights, policy: null }),
    saveDeliveryPolicy: async input => { writes.push(input); revision++; return { ok: false, error: 'revision-conflict' } },
  } })
  await f.click('policy-enabled'); await f.click('policy-member-facts')
  await React.act(async () => {
    const target = f.window.document.querySelector('select[aria-label="配置编辑范围"]')
    target.value = ''; target.dispatchEvent(new f.window.Event('change', { bubbles: true }))
  })
  assert.equal(f.get('policy-enabled').checked, false)
  await f.click('policy-enabled'); await f.click('policy-save')
  assert.deepEqual(writes, [{ workspaceId: null, expectedRevision: 4, confirmed: true, policy: { enabled: true, level: 'L0',
    grants: { lead: [], operator: [], member: [] } } }])
  assert.equal(f.get('policy-save').disabled, true)
  assert.match(f.get('policy-source').textContent, /未核实/)
  await f.click('policy-reload')
  assert.match(f.get('policy-source').textContent, /未配置.*r5/)
  assert.equal(f.get('policy-enabled').checked, false)
  assert.equal(writes.length, 1)
})

test('a stale session confirmation is never reported as saved and needs reload', async t => {
  const access = { source: 'session', workspaceId: 'w', policyRevision: 7, enabled: true, level: 'L0', grantRevision: 3, leadRef: 'verified',
    startSeq: 12, eligible: true, grants: { lead: [], operator: [], member: [] } }
  const f = await mount(t, { settings: true, access, remote: { configureDelivery: async () => ok(access) } })
  await f.select('session', 'a'); await f.click('lead-facts'); await f.click('save')
  assert.doesNotMatch(f.get('settings').textContent, /已保存。/)
  assert.match(f.get('settings').textContent, /保存未确认.*重读/)
  await f.click('reload')
  assert.equal(f.get('lead-facts').checked, false)
})

test('clearing the global policy warns about separate lead inbox rights before confirmation', async t => {
  const writes = []
  const f = await mount(t, { settings: true, lang: 'en', remote: {
    listWorkspaces: async () => ok([]),
    readDeliveryPolicy: async ({ workspaceId }) => ok({ workspaceId, revision: 9, source: 'global', supportedRights,
      policy: { enabled: false, level: 'L0', grants: { lead: [], operator: [], member: [] } } }),
    saveDeliveryPolicy: async input => {
      writes.push(input)
      return ok({ workspaceId: null, revision: 10, source: 'none', supportedRights, policy: null })
    },
  } })
  await f.click('policy-inherit')
  assert.ok(f.get('policy-save').closest('fieldset').textContent.includes('lead may read and update originals'))
  assert.equal(writes.length, 0)
  await f.click('policy-save')
  assert.deepEqual(writes, [{ workspaceId: null, expectedRevision: 9, policy: null, confirmed: true }])
  assert.match(f.get('policy-source').textContent, /Not configured/)
})

test('an inconsistent session grant never offers inbox updates without original access', async t => {
  const f = await mount(t, { settings: true, access: { grants: { lead: [], member: [], operator: ['inboxUpdate'] } } })
  await f.select('session', 'a')
  assert.equal(!!f.get('save'), false)
  assert.match(f.get('settings').textContent, /暂时无法确认授权/)
})

test('responses from a different workspace cannot provide a policy or session grant', async t => {
  const f = await mount(t, { settings: true, access: { workspaceId: 'other' }, remote: {
    readDeliveryPolicy: async () => ok({ workspaceId: 'other', revision: 5, supportedRights, source: 'none', policy: null }),
    saveDeliveryPolicy: async () => assert.fail('must not write a misbound policy'),
  } })
  await f.select('session', 'a')
  assert.ok(f.get('policy-unavailable'))
  assert.equal(!!f.get('policy-save'), false)
  assert.equal(!!f.get('save'), false)
  assert.equal(!!f.get('leadRef'), false)
})

const supportedRights = ['facts', 'link', 'report', 'inboxBody', 'inboxUpdate', 'propose', 'decide', 'delivery', 'inquire']
test('the permission editor rejects an operator grant outside the Host role matrix', async t => {
  const f = await mount(t, { settings: true, access: { supportedRights, grants: { lead: [], operator: ['facts', 'decide'], member: [] } } })
  await f.select('session', 'a')
  assert.equal(!!f.get('save'), false)
  assert.match(f.get('settings').textContent, /暂时无法确认授权/)
})

test('session grants require explicit host support and facts for each permitted follow-up role', async t => {
  const f = await mount(t, { settings: true, access: { grants: { lead: [], operator: [], member: [] } } })
  await f.select('session', 'a')
  assert.equal(f.get('lead-decide'), undefined)
  f.access.supportedRights = supportedRights
  await f.click('reload')
  for (const role of ['lead', 'member', 'operator']) {
    for (const right of ['propose', 'decide', 'delivery', 'inquire']) {
      const control = f.get(`${role}-${right}`)
      if (right === 'inquire' || role === 'lead' || role === 'member' && right !== 'decide') {
        assert.ok(control, `${role}-${right}`)
        assert.equal(control.checked, false)
        assert.equal(control.disabled, true)
      } else assert.equal(control, undefined)
    }
  }
  await f.click('lead-facts'); await f.click('lead-decide')
  await f.click('member-facts'); await f.click('member-propose'); await f.click('member-facts')
  assert.match(f.get('operator-inquire').parentElement.textContent, /定向询证.*只读.*不授权/)
  await f.click('operator-facts'); await f.click('operator-inquire')
  await f.click('save')
  assert.deepEqual(f.writes[0].request.grants, { lead: ['facts', 'decide'], operator: ['facts', 'inquire'], member: [] })
})

test('inbox-only access explains why zero open replies cannot clear work and reads no facts', async t => {
  const requests = []
  const f = await mount(t, { access: { grants: { lead: ['facts'], operator: ['inboxBody'], member: [] } }, remote: {
    inbox: async () => ok(page([])), responsibility: async args => requests.push(args),
  } })
  assert.match(f.get('panel').textContent, /未结回件 0.*已办.*待办动作.*未授权/)
  assert.deepEqual(requests, [])
})

function proposalFacts() {
  const data = facts('more')
  Object.assign(data.rows[0].exceptions[0], { responsibleOwner: 'team7', nextActor: 'coordinator', followup: 'return-due', proposalRevision: 3,
    proposal: { proposalRef: 'proposal7', scopeRef: 'limit7', roleNeed: 'reviewer', basisRef: 'base7', returnWhen: { kind: 'message', ref: 'return7' }, recheckRef: 'verify7' },
    decision: { decision: 'approve', scopeRef: 'limit7', basisRef: 'rule7', conditionRef: 'condition7' },
    delivery: { stage: 'decision', state: 'sent', eventRef: 'event7', source: 'report', at: 955, revision: 3, exceptionRevision: 2 } })
  return data
}
test('a reported send leaves the approved proposal with the coordinator and preserves its owner and scope', async t => {
  const f = await mount(t, { remote: { responsibility: async () => ok(proposalFacts()) } })
  const field = name => f.get('exception')?.querySelector(`[data-delivery="${name}"]`)?.textContent
  assert.equal(field('owner'), '任务主责：team7')
  assert.match(field('nextActor'), /协调者.*lead/)
  assert.match(field('followup'), /处置待回传.*proposal7.*limit7.*批准.*limit7.*申报.*已发.*event7/)
  assert.match(field('followup'), /event7.*收发申报时间：.*例外 r2/)
  assert.equal(f.get('submit'), undefined)
})

for (const lang of ['zh', 'en']) test(`a different consumer is never labelled as the task owner (${lang})`, async t => {
  const data = facts('more')
  Object.assign(data.rows[0].exceptions[0], { slot: 'review', responsibleOwner: 'A', consumerRef: 'B', nextActor: 'consumer', nextRef: 'B' })
  const f = await mount(t, { lang, remote: { responsibility: async () => ok(data) } })
  assert.equal(f.get('owner').textContent, lang === 'zh' ? '任务主责：A' : 'Task owner: A')
  assert.equal(f.get('nextActor').textContent, lang === 'zh' ? '下一行动者：消费方 · B' : 'Next actor: Consumer · B')
  assert.match(f.get('exception').textContent, lang === 'zh' ? /供方 → 原消费方：p → B/ : /Producer → original consumer: p → B/)
})

test('verified waits count only matched starts and never label legacy activity as delivery work', async t => {
  const data = facts('more'), row = data.rows[0]
  row.l0.reason = 'waiting'
  row.exceptions = ['matched', 'reported', undefined].map((startEvidence, i) => ({ ...row.exceptions[0], exceptionId: `e${i}`, status: 'waiting', startEvidence }))
  const f = await mount(t, { lang: 'en', remote: { responsibility: async () => ok(data) } })
  assert.match(f.get('counts')?.textContent ?? '', /Verified waits ≥1.*Review ≥2/)
  assert.deepEqual(f.all('exception').map(el => el.querySelector('strong').textContent), ['Started with return path', 'Start unverified', 'Start unverified'])
})

test('current authority opens the full review history on its own cut and revocation clears it', async t => {
  const data = proposalFacts(), row = data.rows[0], requests = []
  const timeline = ['spec', 'standards', 'spec', 'advice', 'qualification', 'other'].map((axisRef, i) => ({
    action: 'report', revision: i + 1, at: 500 + i, review: { axisRef, comparisonRef: 'build8', causeRef: i < 5 ? 'original' : 'corrected', impactRef: 'scope', dispositionRef: 'review' },
  }))
  const f = await mount(t, { access: { supportedRights }, remote: { responsibility: async ({ request }) => {
    if (request.action === 'list') return ok(data)
    requests.push(request)
    const part = { ...row.exceptions[0], revision: 6, partialException: true, timeline: request.cursor ? timeline.slice(2) : timeline.slice(0, 2) }
    return ok({ ...data, asOf: 2000, next: request.cursor ? null : 'next', rows: [{ ...row, partialRow: true, exceptions: [part] }] })
  } } })
  assert.ok(f.get('history'))
  await f.click('history')
  assert.deepEqual(requests, [{ action: 'get', handle: row.handle }, { action: 'get', handle: row.handle, cursor: 'next' }])
  assert.equal(f.all('timeline').length, 1)
  assert.equal(f.all('event').length, 6)
  assert.match(f.get('timeline').textContent, /spec.*original.*standards.*qualification.*corrected/s)
  assert.doesNotMatch(f.get('timeline').textContent, /6 轮/)
  f.access.grants.operator = ['inboxBody']
  await React.act(async () => f.window.dispatchEvent(new f.window.Event('online')))
  assert.equal(f.get('timeline'), undefined)
  assert.doesNotMatch(f.window.document.body.textContent, /corrected|proposal7/)
})

test('a denied history continuation removes both the list and the incomplete review', async t => {
  const data = proposalFacts()
  const f = await mount(t, { access: { supportedRights }, remote: { responsibility: async ({ request }) => {
    if (request.action === 'list') return ok(data)
    if (request.cursor) return { ok: false, error: 'access-denied' }
    return ok({ ...data, next: 'remaining' })
  } } })
  assert.ok(f.get('exception'))
  await f.click('history')
  assert.equal(!!f.get('exception'), false)
  assert.doesNotMatch(f.get('panel').textContent, /proposal7|team7|event7/)
  assert.match(f.get('panel').textContent, /刷新/)
})

test('a historical approval without a current follow-up does not reopen the proposal', async t => {
  const data = proposalFacts(), item = data.rows[0].exceptions[0]
  delete item.followup
  delete item.nextActor
  delete item.nextRef
  Object.assign(item, { status: 'rechecked', observation: 'rechecked', result: 'passed' })
  const f = await mount(t, { lang: 'en', remote: { responsibility: async () => ok(data) } })
  assert.match(f.get('followup').textContent, /Proposal history.*proposal7/)
  assert.doesNotMatch(f.get('followup').textContent, /Pending decision|Decision return due|Review/)
})

test('an outdated approval still needs return but cannot approve a revised exception', async t => {
  const data = proposalFacts(), item = data.rows[0].exceptions[0]
  Object.assign(item, { revision: 3, proposalStale: true })
  item.proposal.exceptionRevision = 2
  const f = await mount(t, { remote: { responsibility: async () => ok(data) } })
  assert.match(f.get('followup').textContent, /处置待回传.*例外 r2.*已过时.*不适用于当前例外 r3.*旧答复：批准/)
  assert.equal(f.get('submit'), undefined)
})

function facts(cursor) {
  return { asOf: 1000, coverage: 'partial', counts: { running: 2, runningOwners: 1, unlinked: 1, noReturn: 1, pending: 2 },
    members: cursor ? [] : [{ name: 'Provider', memberRef: 'p', running: false }], next: cursor ? null : 'more',
    rows: (cursor ? [7] : [1, 2, 3, 4, 5, 6]).map(n => ({ sourceToken: String(n).repeat(64), handle: { workflowId: 'release', localTicketId: 'task-' + n },
      links: [], history: [], l0: { targetRef: 'lead', reason: 'review-wait' }, pending: true, exceptions: n !== 7 ? [] : [
        { slot: 'owner', exceptionId: 'e7', revision: 2, actionRef: 'gate-7', causeRef: 'shared', producerRef: 'p', consumerRef: 'team7',
          evidenceRef: 'artifact7', assertionRef: 'expect7', observation: 'gap', firstAt: 300, updatedAt: 870, status: 'review-wait', nextRef: 'lead' },
      ] })) }
}
test('authorized facts include the last exception beyond page one without reading inbox bodies', async t => {
  const pages = [], inbox = []
  const f = await mount(t, { remote: { responsibility: async ({ request }) => { pages.push(request); return ok(facts(request.cursor)) },
    inbox: async () => { inbox.push(true); throw new Error() } } })
  assert.equal(f.all('row').length, 7)
  assert.deepEqual(pages, [{ action: 'list' }, { action: 'list', cursor: 'more' }])
  assert.match(f.get('panel').textContent, /部分/)
  assert.match(f.get('panel').textContent, /原等待需复核/)
  assert.match(f.all('row')[6].textContent, /expect7/)
  assert.deepEqual(inbox, [])
})

test('sender grouping preserves receive order and independent selection across interleaved settlements and reused names', async t => {
  const mail = (seq, sender, created) => ({ ...original(String(seq), 'v'), seq, sender, senderSessionId: sender, senderCreatedAt: created, agentName: 'Reader' })
  const settlement = { ...mail(103, 'A', 10), kind: 'subagent-settled', form: 'notice', state: 'current',
    previousBySender: { basis: 'same-sender', seq: 101, messageId: 'msg-a' } }
  const items = [settlement, mail(101, 'A', 10), mail(102, 'B', 20), mail(104, 'A', 40)]
  const calls = []
  const f = await mount(t, { access: { grants: { lead: [], member: [], operator: ['inboxBody', 'inboxUpdate'] } },
    remote: { inbox: async ({ request }) => { calls.push(request); return ok(page(items)) } } })
  const order = () => f.all('item').map(el => el.dataset.itemId)
  assert.deepEqual(order(), ['101', '103', '102', '104'])
  assert.match(f.all('item')[1].textContent, /#103.*同一发送者.*#101.*msg-a.*不证明同次运行/)
  assert.ok(f.all('select').every(el => !el.checked))
  await f.click('select', 1)
  await f.select('order', 'sequence')
  assert.deepEqual(order(), ['101', '102', '103', '104'])
  assert.deepEqual(f.all('select').map(el => el.checked), [false, false, true, false])
  assert.deepEqual(calls, [{ action: 'list' }])
})

test('inbox identifies verified reply targets, distinguishes host settlements and warns of uncertain handoffs', async t => {
  const a = { ...original('A', '2'), senderSessionId: 'agent-A', senderCreatedAt: 100, agentName: 'Scribe',
    form: 'relay', delivery: 'notice', continuable: true, replyTo: { agent: 'Scribe' } }
  const b = { ...original('B', '3'), senderSessionId: 'agent-B', senderCreatedAt: 200, agentName: 'Reader',
    kind: 'subagent-settled', form: 'notice', seq: 16, continuable: false, stopReason: 'error', summary: 'Additional risk', delivery: 'uncertain' }
  const f = await mount(t, { access: { grants: { lead: [], member: [], operator: ['inboxBody'] } },
    remote: { inbox: async () => ok(page([a, b, { ...original('C', '4'), seq: 17 }])) } })
  const [message, settlement, native] = f.all('item')
  assert.match(message.textContent, /Scribe.*agent-A.*短通知.*可续聊.*send_message.*Scribe/)
  assert.match(settlement.querySelector('[role=alert]').textContent, /交接不明.*人工核对.*勿重发/)
  assert.match(settlement.textContent, /宿主结算.*Reader.*不可续聊.*停止原因.*error.*Additional risk/)
  assert.doesNotMatch(settlement.textContent, /send_message/)
  assert.match(native.textContent, /原生投递.*续聊能力未核实/)
  assert.equal(f.get('select'), undefined)
})

test('inbox shows all receipt-time links only with operator facts access', async t => {
  const responsibilities = [
    { workflowId: 'book', localTicketId: 'chapter', slot: 'owner', role: 'owner', delegationVersion: 'v3', revision: 2 },
    { workflowId: 'book', localTicketId: 'proof', slot: 'qa', role: 'reviewer', delegationVersion: 'v8', revision: 9 },
  ]
  const f = await mount(t, { lang: 'en', remote: { responsibility: async () => ok(facts('more')),
    inbox: async () => ok(page([{ ...original('A', '2'), responsibilities }])) } })
  await f.click('inbox')
  assert.match(f.get('item').textContent, /At arrival.*book.*chapter.*owner.*v3.*book.*proof.*reviewer.*v8/)
  f.access.grants.operator = ['inboxBody']
  await f.render('b')
  assert.ok(f.get('item'))
  assert.doesNotMatch(f.get('item').textContent, /At arrival|chapter|book|proof|v8/)
})

test('an inconsistent sender receipt cannot expose an unverified reply address or actionable mail', async t => {
  const item = { ...original('A', '1'), senderSessionId: 'someone-else', senderCreatedAt: 15, continuable: true, replyTo: { agent: 'wrong-target' } }
  const f = await mount(t, { access: { grants: { lead: [], member: [], operator: ['inboxBody', 'inboxUpdate'] } },
    remote: { inbox: async () => ok(page([item])) } })
  assert.doesNotMatch(f.get('panel').textContent, /wrong-target/)
  assert.match(f.get('panel').textContent, /未取得完整原件/)
  assert.equal(f.get('select'), undefined)
})

test('an explicit mixed disposition changes only the selected exact versions, names conflicts and preserves new arrivals', async t => {
  const writes = []
  const A = original('A', '2', 1), B = original('B', '1'), C = original('C', '4', 7)
  const f = await mount(t, { remote: { responsibility: async () => ok(facts('more')), inbox: async ({ request }) => {
    if (request.action === 'list') return ok(page([A, B, C]))
    writes.push(request)
    return ok({ schemaVersion: 2, representationVersion: 2, kind: 'receipt', action: 'update', operationId: request.operationId,
      results: [{ itemId: 'A', version: '2', status: 'conflict', stateRevision: 2 }, { itemId: 'C', version: '4', status: 'applied', stateRevision: 8 }],
      refresh: page([original('A', '3'), B, original('D', '1')]) })
  } } })
  await f.click('inbox')
  assert.equal(f.all('item').length, 3)
  assert.equal(f.get('done').disabled, true)
  assert.deepEqual(f.all('block').map(b => b.textContent), [A, B, C].flatMap(m => m.blocks.map(b => b.text)))
  await f.click('select', 0); await f.click('select', 2)
  assert.equal(writes.length, 0)
  await f.click('done')
  assert.deepEqual(writes[0].changes, [
    { itemId: 'A', version: '2', expectedStateRevision: 1, to: 'done' },
    { itemId: 'C', version: '4', expectedStateRevision: 7, to: 'done' },
  ])
  assert.equal(writes[0].refresh, true)
  assert.match(f.get('receipt').textContent, /A@2.*冲突/)
  assert.deepEqual(f.all('item').map(el => el.dataset.itemId + '@' + el.dataset.version), ['A@3', 'B@1', 'D@1'])
  assert.ok(f.all('select').every(el => !el.checked))
})

test('inbox continues exact UTF-8 fragments and discards a broken sequence instead of offering completion', async t => {
  const { createHash } = await import('node:crypto')
  const { blocks, ...item } = original('A', '2')
  const text = JSON.stringify(blocks), first = text.slice(0, text.indexOf('件'))
  const chunk = { digest: createHash('sha256').update(text).digest('hex'), totalBytes: Buffer.byteLength(text) }
  let broken = false
  const f = await mount(t, { access: { grants: { lead: [], member: [], operator: ['inboxBody', 'inboxUpdate'] } },
    remote: { inbox: async ({ request }) => request.cursor === 'part-2'
      ? ok(page([{ ...item, chunk: { ...chunk, text: text.slice(first.length), offset: Buffer.byteLength(first) + Number(broken), complete: true } }]))
      : ok(page([{ ...item, chunk: { ...chunk, text: first, offset: 0, complete: false } }], { next: 'part-2', complete: false })) } })
  // WebCrypto's digest finishes on a worker after the list RPC has resolved.
  await t.waitFor(async () => {
    await React.act(async () => new Promise(resolve => setImmediate(resolve)))
    return !f.get('panel').querySelector('progress')
  })
  assert.deepEqual(f.all('block').map(b => b.textContent), blocks.map(b => b.text))
  broken = true; await f.click('refresh')
  assert.equal(f.get('select'), undefined)
  assert.equal(f.get('block'), undefined)
  assert.match(f.get('panel').textContent, /未取得完整/)
})

test('inbox verifies the separate settlement metadata before showing a body or offering completion', async t => {
  const { createHash } = await import('node:crypto')
  const { blocks, ...mail } = original('A', '2')
  const item = { ...mail, kind: 'subagent-settled', form: 'notice' }
  const summary = '核对🧩'.repeat(10000)
  const text = JSON.stringify({ summary, responsibilities: [{ workflowId: 'book', localTicketId: 'report',
    role: 'assistant', slot: 'proof', revision: 1, delegationVersion: 'extra-fact' }] })
  const digest = createHash('sha256').update(text).digest('hex')
  const split = text.indexOf('核', 30000), offset = Buffer.byteLength(text.slice(0, split))
  const meta = { digest, totalBytes: Buffer.byteLength(text) }
  let fault
  const f = await mount(t, { remote: { responsibility: async () => ok(facts('more')), inbox: async ({ request }) => {
    if (request.cursor === 'end') return ok(page([{ ...item, ...(fault === 'version' && { version: '3' }),
      metadataChunk: { ...meta, offset, complete: true, text: text.slice(split).replace('核', fault === 'bytes' ? '改' : '核') } }]))
    if (request.cursor === 'start') return ok(page([{ ...item, metadataChunk: { ...meta, offset: 0, complete: false,
      text: text.slice(0, split) } }], { next: 'end', complete: false }))
    return ok(page([{ ...item, blocks, metadataDigest: fault === 'digest' ? '0'.repeat(64) : digest }],
      fault === 'missing' ? {} : { next: 'start', complete: false }))
  } } })
  // Keep worker completions inside act until the list is either displayed or refused.
  const settle = async () => {
    const end = performance.now() + 3000
    while (!f.get('item') && !f.get('panel').querySelector('[role=alert]')) {
      assert.ok(performance.now() < end, 'metadata continuation did not settle')
      await React.act(async () => new Promise(resolve => setImmediate(resolve)))
    }
  }
  await f.click('inbox'); await settle()
  assert.deepEqual(f.all('block').map(b => b.textContent), blocks.map(b => b.text))
  assert.ok(f.get('item').textContent.includes(summary) && f.get('item').textContent.includes('extra-fact'))
  for (fault of ['missing', 'digest', 'bytes', 'version']) {
    await f.click('refresh'); await settle()
    assert.equal(f.get('select'), undefined, fault)
    assert.equal(f.get('block'), undefined, fault)
    assert.match(f.get('panel').textContent, /未取得完整/, fault)
  }
})

test('a split responsibility row preserves the earlier roster, both live fragments and one merged historical link', async t => {
  const link = { slot: 'owner', revision: 3, role: 'owner', memberRef: 'p', delegationVersion: '2', running: true }
  const base = facts('more'), [task] = base.rows
  const f = await mount(t, { remote: { responsibility: async ({ request }) => {
    const late = !!request.cursor
    const prior = { ...link, historyId: 'history1', partialLink: true, exceptions: [{ evidenceRef: late ? 'olderB' : 'olderA' }] }
    return ok({ ...base, next: late ? null : 'continue', members: late ? [] : facts().members, rows: [
      { ...task, partialRow: true, links: late ? [link] : [], exceptions: late ? [] : task.exceptions, history: [prior] },
    ] })
  } } })
  assert.equal(f.all('row').length, 1)
  const body = f.get('row').textContent
  assert.match(body, /Provider/); assert.match(body, /expect7/); assert.match(body, /olderA/); assert.match(body, /olderB/)
  assert.equal(body.split('partialLink').length - 1, 1)
})

const linkAccess = { grants: { lead: [], member: [], operator: ['facts', 'link'] } }

async function fillOwner(f, ref, action = 'link') {
  await f.select('action', action)
  await f.select(action === 'link' ? 'role' : 'slot', 'owner')
  await f.select('memberRef', 'p')
  await React.act(async () => {
    for (const key of ['delegationRef', 'delegationVersion', 'scopeRef']) {
      const node = f.get(key)
      Object.getOwnPropertyDescriptor(f.window.HTMLInputElement.prototype, 'value').set.call(node, ref)
      node.dispatchEvent(new f.window.Event('input', { bubbles: true }))
    }
  })
}

for (const lang of ['zh', 'en']) test(`an empty slot draft cannot follow a changed source: refresh and enter a new link (${lang})`, async t => {
  const data = facts('more'), [row] = data.rows, writes = []
  row.exceptions = []; data.members = facts().members
  const f = await mount(t, { lang, access: linkAccess, remote: { responsibility: async ({ request }) => {
    if (request.action === 'list') return ok(data)
    writes.push(request)
    return request.expectedSource === row.sourceToken ? ok({ revision: 1, changed: true }) : { ok: false, error: 'revision-conflict' }
  } } })
  await fillOwner(f, 'old')
  row.sourceToken = 'a'.repeat(64)
  await f.click('submit')
  assert.deepEqual(writes.map(w => w.expectedSource), ['7'.repeat(64)])
  assert.match(f.get('row').textContent, lang === 'zh' ? /刷新重读.*核对来源和修订.*不要重复提交/ : /Refresh to reread and verify the source and revision.*Do not resubmit/)
  assert.equal(f.get('submit').disabled, true)
  await f.click('refresh')
  assert.equal(f.get('action').value, '')
  assert.equal(f.get('delegationRef'), undefined)
  assert.equal(f.get('submit').disabled, true)
  await fillOwner(f, 'new')
  await f.click('submit')
  assert.deepEqual(writes.map(w => [w.action, w.expectedSource, w.expectedRevision, w.value.delegationRef]), [
    ['link', '7'.repeat(64), 0, 'old'], ['link', 'a'.repeat(64), 0, 'new'],
  ])
  assert.match(f.get('panel').textContent, lang === 'zh' ? /已保存，责任修订 1/ : /Saved, responsibility revision 1/)
})

test('a refresh without a valid source discards the draft and withholds the editor', async t => {
  const data = facts('more'), [row] = data.rows, writes = []
  data.members = facts().members
  const f = await mount(t, { access: linkAccess, remote: { responsibility: async ({ request }) => {
    if (request.action === 'list') return ok(data)
    writes.push(request)
  } } })
  await fillOwner(f, 'old')
  assert.equal(f.get('submit').disabled, false)
  for (const token of [undefined, 'a'.repeat(63), 'A'.repeat(64), 'g'.repeat(64), ['a'.repeat(64)]]) {
    row.sourceToken = token
    await f.click('refresh')
    assert.equal(!!f.get('submit'), false)
    assert.match(f.get('panel').textContent, /截面已变.*刷新/)
  }
  assert.deepEqual(writes, [])
})

for (const change of ['list continuation', 'history']) test(`a changed source on ${change} invalidates the same handle and its editor`, async t => {
  const data = proposalFacts(), [row] = data.rows, requests = []
  const f = await mount(t, { access: { ...linkAccess, supportedRights }, remote: { responsibility: async ({ request }) => {
    requests.push(request.action)
    if (change === 'history' && request.action === 'list') return ok(data)
    const first = change === 'list continuation' && !request.cursor
    return ok({ ...data, next: first ? 'next' : null, rows: [{ ...row, ...(change === 'list continuation' && { partialRow: true }),
      sourceToken: first ? row.sourceToken : 'b'.repeat(64), exceptions: first ? [] : row.exceptions }] })
  } } })
  if (change === 'history') {
    assert.ok(f.get('submit'))
    await f.click('history')
  }
  assert.deepEqual(requests, ['list', change === 'history' ? 'get' : 'list'])
  assert.equal(!!f.get('submit'), false)
  assert.doesNotMatch(f.get('panel').textContent, /proposal7|team7|event7/)
  assert.match(f.get('panel').textContent, /截面已变.*刷新/)
})

test('a transfer receipt cannot appear on another source during automatic refresh', async t => {
  const data = facts('more'), [row] = data.rows, writes = []
  data.members = facts().members
  row.links = [{ slot: 'owner', role: 'owner', revision: 9, delegationVersion: 'v1', memberRef: 'old' }]
  const f = await mount(t, { access: linkAccess, remote: { responsibility: async ({ request }) => {
    if (request.action === 'list') return ok(data)
    writes.push(request)
    row.sourceToken = 'f'.repeat(64)
    return ok({ revision: 10, changed: true })
  } } })
  await fillOwner(f, 'v2', 'supersede')
  await f.click('submit')
  assert.deepEqual(writes.map(w => [w.action, w.expectedSource, w.expectedRevision, w.expectedDelegationVersion]),
    [['supersede', '7'.repeat(64), 9, 'v1']])
  assert.match(f.get('panel').textContent, /已收到回执.*只刷新.*不重做/)
  assert.equal(!!f.get('submit'), false)
  await f.click('refresh')
  assert.equal(f.get('action').value, '')
  assert.doesNotMatch(f.get('panel').textContent, /已保存|已收到回执/)
  assert.equal(writes.length, 1)
})

for (const lang of ['zh', 'en']) test(`only complete coverage can confirm zero responsibility rows (${lang})`, async t => {
  const data = { ...facts('more'), rows: [], counts: { running: 0, runningOwners: 0, unlinked: 0, noReturn: 0, pending: 0 } }
  const f = await mount(t, { lang, access: linkAccess, remote: { responsibility: async () => ok(data) } })
  assert.match(f.get('panel').textContent, lang === 'zh' ? /覆盖不足，未见可核行/ : /No verified rows in partial coverage/)
  assert.match(f.get('counts').textContent, lang === 'zh' ? /S [?].*待核 [?]/ : /S [?].*Review [?]/)
  assert.doesNotMatch(f.get('counts').textContent, /0/)
  assert.equal(!!f.get('submit'), false)
  data.coverage = 'complete'
  await f.click('refresh')
  assert.match(f.get('panel').textContent, lang === 'zh' ? /当前无在办行/ : /No active rows/)
  assert.match(f.get('counts').textContent, lang === 'zh' ? /S 0.*待核 0/ : /S 0.*Review 0/)
})

test('operator transfer and ending use the original delegation without lease generations, never a guessed owner', async t => {
  const requests = []
  const data = facts('more'), row = data.rows[0]
  Object.assign(row, { links: [
    { slot: 'owner', role: 'owner', revision: 9, delegationVersion: 'approved-v1', memberRef: 'old' },
  ] })
  data.members = [{ name: 'Supply', memberRef: 'p', running: false }]
  const f = await mount(t, { access: { grants: { lead: [], member: [], operator: ['facts', 'link'] } }, remote: {
    responsibility: async ({ request }) => {
      if (request.action === 'list') return ok(data)
      requests.push(request); return ok({ revision: 10, changed: true })
    },
  } })
  assert.equal(f.get('row').querySelector('summary').textContent, '组 release · 本地句柄 task-7 · 任务主责：old · 原等待需复核 · 待核')
  assert.match(f.get('row').textContent, /任务主责 · old · 未知 · 委派版本 approved-v1 · 槽修订 9/)
  assert.ok(f.get('action'))
  assert.equal(f.get('submit').disabled, true)
  assert.deepEqual([...f.get('action').options].map(o => o.value), ['', 'link', 'supersede', 'end'])
  await f.select('action', 'end'); await f.select('slot', 'owner')
  assert.equal(requests.length, 0)
  await f.click('submit')
  assert.deepEqual(requests, [{ action: 'end', operationId: requests[0].operationId, handle: row.handle, expectedSource: '7'.repeat(64), slot: 'owner', expectedRevision: 9, expectedDelegationVersion: 'approved-v1' }])
})

for (const lang of ['zh', 'en']) test(`report consumer follows the selected slot and mismatched history stays read-only (${lang})`, async t => {
  const data = facts('more'), row = data.rows[0]
  row.links = ['owner', 'review'].map((slot, i) => ({ slot, role: i ? 'reviewer' : 'owner', revision: 9,
    delegationVersion: 'v1', memberRef: i ? 'team7' : 'worker' }))
  row.exceptions[0].recheckRoute = 'manual'
  const f = await mount(t, { lang, access: { grants: { lead: [], member: [], operator: ['facts', 'report'] } },
    remote: { responsibility: async () => ok(data) } })
  assert.match(f.get('exception').textContent, lang === 'zh' ? /旧例外.*消费方.*另报/ : /Legacy exception.*consumer.*separately/)
  await f.select('action', 'report'); await f.select('slot', 'owner')
  assert.equal(!!f.get('consumerRef'), false)
  assert.match(f.get('reportConsumer').textContent, /worker/)
  await f.select('existing', 'e7')
  assert.equal(f.get('submit').disabled, true)
  assert.equal(!!f.get('observation'), false)
  await f.select('slot', 'review')
  assert.match(f.get('reportConsumer').textContent, /team7/)
})

test('an operator can record receipt against the original revision but cannot recheck for the consumer', async t => {
  const requests = []
  const data = facts('more'), row = data.rows[0]
  row.links = [{ slot: 'owner', role: 'owner', revision: 9, delegationVersion: 'v1', memberRef: 'team7' }]
  const f = await mount(t, { access: { grants: { lead: [], member: [], operator: ['facts', 'report'] } }, remote: {
    responsibility: async ({ request }) => {
      if (request.action === 'list') return ok(data)
      requests.push(request); return ok({ revision: 9, exceptionRevision: 3, changed: true })
    },
  } })
  assert.deepEqual([...f.get('action').options].map(o => o.value), ['', 'report'])
  await f.select('action', 'report'); await f.select('slot', 'owner')
  assert.ok(f.get('existing'))
  await f.select('existing', 'e7')
  assert.deepEqual([...f.get('observation').options].map(o => o.value), ['', 'gap', 'supply', 'received'])
  await f.select('observation', 'received')
  assert.equal(f.get('submit').disabled, true)
  await React.act(async () => {
    const node = f.get('evidenceRef')
    Object.getOwnPropertyDescriptor(f.window.HTMLInputElement.prototype, 'value').set.call(node, 'artifact8')
    node.dispatchEvent(new f.window.Event('input', { bubbles: true }))
  })
  await f.click('submit')
  assert.deepEqual(requests, [{ action: 'report', operationId: requests[0].operationId, handle: row.handle, expectedSource: '7'.repeat(64), slot: 'owner',
    expectedRevision: 9, expectedExceptionRevision: 2, exceptionId: 'e7', observation: 'received', actionRef: 'gate-7', causeRef: 'shared',
    producerRef: 'p', consumerRef: 'team7', assertionRef: 'expect7', evidenceRef: 'artifact8' }])
})

test('a disconnected settings form discards the old grant draft and reauthenticates before enabling Save', async t => {
  const f = await mount(t, { settings: true })
  await f.select('session', 'a'); await f.click('lead-facts')
  assert.equal(f.get('lead-facts').checked, true)
  await React.act(async () => f.window.dispatchEvent(new f.window.Event('offline')))
  assert.equal(!!f.get('save'), false)
  f.access.grantRevision++; f.access.leadRef = 'replacement'
  await React.act(async () => f.window.dispatchEvent(new f.window.Event('online')))
  assert.equal(f.get('lead-facts').checked, false)
  assert.match(f.get('leadRef').textContent, /replacement/)
  assert.equal(f.writes.length, 0)
})

test('switching sessions or losing native connection cancels a pending list and never reuses the old payload or selection', async t => {
  let notify, generation = {}
  const begun = []
  const f = await mount(t, { generation: { getSnapshot: () => generation, subscribe(fn) { notify = fn; return () => { notify = null } } },
    access: { grants: { lead: [], member: [], operator: ['inboxBody', 'inboxUpdate'] } }, remote: {
      inbox: ({ sessionId }, signal) => new Promise(resolve => begun.push({ sessionId, resolve, signal })),
    } })
  await f.render('b')
  assert.deepEqual(begun.map(x => x.sessionId), ['a', 'b'])
  assert.equal(begun[0].signal.aborted, true)
  await React.act(async () => { begun[0].resolve(ok(page([original('A', '1')]))); begun[1].resolve(ok(page([original('B', '2')]))) })
  assert.deepEqual(f.all('item').map(el => el.dataset.itemId), ['B'])
  await f.click('select')
  await React.act(async () => { generation = undefined; notify() })
  assert.equal(!!f.get('item'), false)
  f.access.grantRevision++; f.access.grants.operator = ['inboxBody']
  await React.act(async () => { generation = {}; notify() })
  await React.act(async () => begun[2].resolve(ok(page([original('B', '2')]))))
  assert.ok(f.get('item'))
  assert.equal(f.get('select'), undefined)
  assert.equal(f.get('done'), undefined)
  f.views.b.policy.decisionOnly = true
  await React.act(async () => f.observe('b').refresh())
  assert.equal(f.get('panel'), undefined)
  await f.render('child')
  assert.equal(begun.length, 3)
})

test('the inbox preserves a verified receipt when refresh fails and never resends the update', async t => {
  const calls = []
  const unavailable = { ...original('B', '3'), unavailable: 'source-conflict' }; delete unavailable.blocks
  const f = await mount(t, { access: { grants: { lead: [], member: [], operator: ['inboxBody', 'inboxUpdate'] } }, remote: {
    inbox: async ({ request }) => {
      calls.push(request)
      return request.action === 'list' ? ok(page([original('A', '1'), unavailable])) : ok({
        action: 'update', operationId: request.operationId, results: [{ itemId: 'A', version: '1', status: 'applied', stateRevision: 1 }], refreshFailed: true,
      })
    },
  } })
  assert.equal(f.all('select').length, 1)
  assert.match(f.all('item')[1].textContent, /source-conflict/)
  await f.click('select'); await f.click('current')
  assert.match(f.get('panel').textContent, /已保存.*刷新失败/)
  assert.equal(f.get('current'), undefined)
  await f.click('refresh')
  assert.deepEqual(calls.map(x => x.action), ['list', 'update', 'list'])
  assert.equal(calls[1].changes[0].to, 'current')
})

test('an unchanged grant does not save twice; only newly entered carry IDs are submitted after authorization', async t => {
  const f = await mount(t, { settings: true })
  await f.select('session', 'a')
  assert.equal(f.get('save').disabled, true)
  const input = f.get('carryRefs')
  await React.act(async () => {
    Object.getOwnPropertyDescriptor(f.window.HTMLTextAreaElement.prototype, 'value').set.call(input, 'native-1' + String.fromCharCode(10) + 'native-2')
    input.dispatchEvent(new f.window.Event('input', { bubbles: true }))
  })
  await f.click('save')
  assert.deepEqual(f.writes[0].request.carryRefs, ['native-1', 'native-2'])
  assert.equal(f.get('carryRefs').value, '')
  assert.equal(f.get('save').disabled, true)
})

test('a repeated observation is not a newly saved responsibility or a reopened gap', async t => {
  const data = facts('more'), row = data.rows[0]
  row.links = [{ slot: 'owner', role: 'owner', revision: 9, delegationVersion: 'v1', memberRef: 'team7' }]
  row.exceptions[0].observation = 'received'
  const f = await mount(t, { access: { grants: { lead: [], member: [], operator: ['facts', 'report'] } }, remote: {
    responsibility: async ({ request }) => request.action === 'list' ? ok(data) : ok({ revision: 9, exceptionRevision: 2, changed: false }),
  } })
  await f.select('action', 'report'); await f.select('slot', 'owner')
  await f.select('existing', 'e7'); await f.select('observation', 'gap')
  await React.act(async () => {
    const node = f.get('evidenceRef')
    Object.getOwnPropertyDescriptor(f.window.HTMLInputElement.prototype, 'value').set.call(node, 'initial')
    node.dispatchEvent(new f.window.Event('input', { bubbles: true }))
  })
  await f.click('submit')
  assert.match(f.get('panel').textContent, /未变化，例外修订 2/)
  assert.doesNotMatch(f.get('panel').textContent, /已保存，责任修订/)
})

test('an oversized receipt leaves every selected original intact and asks for a smaller batch', async t => {
  const originals = Array.from({ length: 60 }, (_, i) => original(String(i).padStart(43, 'a'), 'v'.repeat(43)))
  let writes = 0
  const f = await mount(t, { access: { grants: { lead: [], member: [], operator: ['inboxBody', 'inboxUpdate'] } },
    remote: { inbox: async ({ request }) => { if (request.action !== 'list') writes++; return ok(page(originals)) } } })
  for (let i = 0; i < originals.length; i++) await f.click('select', i)
  assert.equal(f.get('done').disabled, true)
  assert.match(f.get('panel').textContent, /减少选择/)
  assert.equal(f.all('select').filter(x => x.checked).length, 60)
  assert.equal(writes, 0)
  for (let i = 0; i < 20; i++) await f.click('select', i)
  assert.equal(f.get('done').disabled, false)
})

test('session selection names the workspace and warns when the lead lacks facts for L1', async t => {
  const f = await mount(t, { settings: true, access: { level: 'L1' } })
  assert.match(f.get('session').options[1].textContent, /Workspace.*a/)
  await f.select('session', 'a')
  assert.match(f.get('settings').textContent, /L1 未生效/)
  assert.equal(f.get('lead-facts').checked, false)
  await f.click('lead-facts')
  assert.doesNotMatch(f.get('settings').textContent, /L1 未生效/)
  assert.equal(f.writes.length, 0)
})

test('the inbox distinguishes a returned or cancelled claim from an empty history', async t => {
  const phases = { uncommitted: 2, entered: 1, returned: 3, canceled: 4, duplicates: 5 }
  const f = await mount(t, { access: { grants: { lead: [], member: [], operator: ['inboxBody'] } }, remote: {
    inbox: async () => ok(page([], { coverage: { ...page([]).coverage, phases } })),
  } })
  assert.match(f.get('panel').textContent, /未提交 2.*已入步 1.*退回 3.*取消 4.*重复 5/)
  assert.match(f.get('panel').textContent, /当前读取覆盖起点 12.*上界（不含）19.*接回的旧件可能早于起点/)
  assert.doesNotMatch(f.get('panel').textContent, /本次启用区间/)
  assert.match(f.get('panel').textContent, /未提交为当前值，其他阶段跨启用区间累计/)
  assert.equal(f.all('select').length, 0)
})

test('the previous sender link includes its batch position even when current is first', async t => {
  const item = n => ({ ...original(String(n), 'v' + n), sender: 'A', senderSessionId: 'A', senderCreatedAt: 10, arrivalSeq: 15, arrivalIndex: n })
  const items = [{ ...item(2), state: 'current', previousBySender: { basis: 'same-sender', seq: 15, arrivalIndex: 1, messageId: 'message-v1' } }, item(0), item(1)]
  const f = await mount(t, { access: { grants: { lead: [], member: [], operator: ['inboxBody'] } }, remote: { inbox: async () => ok(page(items)) } })
  await f.select('order', 'sequence')
  assert.deepEqual(f.all('item').map(el => el.dataset.itemId), ['0', '1', '2'])
  assert.match(f.all('item')[2].textContent, /#15[.]2.*上一件：#15[.]1.*message-v1/)
})

test('a revoked session displays its historical cutoff without implying current access', async t => {
  const f = await mount(t, { settings: true, access: { enabled: false, startSeq: 41 } })
  await f.select('session', 'a')
  assert.match(f.get('settings').textContent, /历史起点：41.*已关闭/)
  assert.doesNotMatch(f.get('settings').textContent, /当前读取覆盖起点：41/)
})

for (const lang of ['zh', 'en']) test(`current waiting never counts a superseded manual exception and history identifies its original check (${lang})`, async t => {
  const data = facts('more'), row = data.rows[0], zh = lang === 'zh'
  const original = { ...row.exceptions[0], status: 'legacy-review', recheckRoute: 'manual', nextRef: undefined }
  const wait = { ...original, slot: 'review', assertionRef: 'newCheck', evidenceRef: 'newProof', status: 'waiting',
    startEvidence: 'matched', recheckRoute: undefined, nextRef: 'p', nextActor: 'producer' }
  Object.assign(data, { coverage: 'complete', counts: { ...data.counts, pending: 0 } })
  Object.assign(row, { pending: false, l0: { reason: 'waiting' }, exceptions: [wait],
    history: [{ slot: 'owner', historyId: 'history2', revision: 1, exceptions: [original] }] })
  const f = await mount(t, { lang, access: { supportedRights }, remote: { responsibility: async () => ok(data) } })
  assert.match(f.get('counts').textContent, zh ? /已核等待 1.*待核 0/ : /Verified waits 1.*Review 0/)
  const summary = f.get('row').querySelector('summary')
  assert.doesNotMatch(summary.textContent, /待核|manual|Review/)
  await f.click('history')
  const [current, past] = f.all('timeline')
  assert.match(current.querySelector('summary').textContent, zh ? /当前.*review/ : /Current.*review/)
  assert.match(past.querySelector('summary').textContent, zh ? /旧例外待人工核对/ : /Legacy exception needs manual review/)
  assert.match(past.textContent, /expect7.*artifact7/)
  assert.match(past.textContent, zh ? /原任务.*正式处置/ : /disposition.*source task/)
  assert.doesNotMatch(current.textContent, /expect7|artifact7/)
  assert.doesNotMatch(past.textContent, /newCheck|newProof/)
})

test('a current manual review and a verified wait both remain reachable from one collapsed task', async t => {
  const data = facts('more'), row = data.rows[0]
  const manual = { ...row.exceptions[0], consumerRef: 'other', status: 'legacy-review', recheckRoute: 'manual', nextRef: undefined }
  const wait = { ...row.exceptions[0], slot: 'review', status: 'waiting', startEvidence: 'matched', nextRef: 'p' }
  Object.assign(data, { coverage: 'complete', counts: { ...data.counts, pending: 1, noReturn: 0 } })
  Object.assign(row, { l0: { reason: 'legacy-review' }, exceptions: [wait, manual] })
  const f = await mount(t, { access: { supportedRights }, remote: { responsibility: async () => ok(data) } })
  assert.match(f.get('counts').textContent, /已核等待 1.*待核 1/)
  assert.match(f.get('row').querySelector('summary').textContent, /旧例外待人工核对.*待核/)
  assert.deepEqual(f.all('exception').map(el => el.querySelector('strong').textContent), ['已见启动及回流条件', '旧例外待人工核对'])
  await f.click('history')
  const summaries = f.all('timeline').map(el => el.querySelector('summary').textContent)
  assert.match(summaries[0], /当前关联.*review/)
  assert.match(summaries[1], /当前关联.*owner.*旧例外待人工核对/)
})
