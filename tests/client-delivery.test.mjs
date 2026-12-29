import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as React from 'react'
import { ok, mount, openInbox, page, original } from './delivery-panel-fixture.mjs'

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
  await f.click('enabled'); await f.click('lead-inboxBody'); await f.click('lead-inboxUpdate')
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
  assert.deepEqual(request.grants, { lead: ['inboxBody', 'inboxUpdate'], operator: ['inboxBody', 'inboxUpdate'], member: [] })
  assert.match(f.get('settings').textContent, /Saved[.]/)
  await f.click('lead-inboxUpdate')
  assert.doesNotMatch(f.get('settings').textContent, /Saved[.]/)
})

test('restoring a session previews inherited rights and confirms only the selected scope and revisions', async t => {
  const policy = { enabled: true, level: 'L1', grants: { lead: ['inboxBody'], member: [], operator: [] } }
  const f = await mount(t, { settings: true, inherited: { ...policy, source: 'global' }, remote: {
    readDeliveryPolicy: async () => ok({ workspaceId: 'w', revision: 7, policy, source: 'global', supportedRights }),
  } })
  await f.select('session', 'a')
  assert.match(f.get('settings').textContent, /会话覆盖/)
  await f.click('inherit')
  assert.match(f.get('settings').textContent, /全局默认.*L1.*查看原文/)
  assert.equal(f.writes.length, 0)
  const leadRef = f.access.leadRef
  await f.click('save')
  assert.match(f.get('session-source').textContent, /全局默认/)
  assert.deepEqual(f.writes, [{ sessionId: 'a', request: { inherit: true, leadRef, confirmed: true, workspaceId: 'w',
    operationId: f.writes[0].request.operationId, expectedGrantRevision: 3, expectedPolicyRevision: 7 } }])
})

test('workspace policy shows actual source and saves an independently confirmed role matrix', async t => {
  const writes = []
  const policy = { enabled: true, level: 'L1', grants: { lead: ['inboxBody'], operator: [], member: [] } }
  const f = await mount(t, { settings: true, lang: 'en', remote: {
    readDeliveryPolicy: async () => ok({ workspaceId: 'w', revision: 7, source: 'global', supportedRights, policy }),
    saveDeliveryPolicy: async input => {
      writes.push(input)
      return ok({ workspaceId: 'w', revision: 8, source: 'workspace', supportedRights, policy: input.policy })
    },
  } })
  assert.match(f.get('policy-source')?.textContent ?? '', /Global default.*Enabled.*L1/)
  assert.equal(f.get('policy-lead-inboxBody').checked, true)
  assert.equal(f.get('policy-operator-inboxUpdate').disabled, true)
  assert.equal(f.get('policy-member-link'), undefined)
  await f.click('policy-operator-inboxBody'); await f.click('policy-operator-inboxUpdate')
  assert.deepEqual(writes, [])
  await f.click('policy-save')
  assert.deepEqual(writes, [{ workspaceId: 'w', expectedRevision: 7, confirmed: true, policy: { ...policy,
    grants: { lead: ['inboxBody'], operator: ['inboxBody', 'inboxUpdate'], member: [] } } }])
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
  await f.click('policy-enabled'); await f.click('policy-operator-inboxBody')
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
  await f.select('session', 'a'); await f.click('lead-inboxBody'); await f.click('save')
  assert.doesNotMatch(f.get('settings').textContent, /已保存。/)
  assert.match(f.get('settings').textContent, /保存未确认.*重读/)
  await f.click('reload')
  assert.equal(f.get('lead-inboxBody').checked, false)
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

const supportedRights = ['inboxBody', 'inboxUpdate']
test('the permission editor rejects an operator grant outside the Host role matrix', async t => {
  const f = await mount(t, { settings: true, access: { supportedRights, grants: { lead: [], operator: ['facts', 'decide'], member: [] } } })
  await f.select('session', 'a')
  assert.equal(!!f.get('save'), false)
  assert.match(f.get('settings').textContent, /暂时无法确认授权/)
})

test('inbox grants show only lead and operator rights; removing originals also removes updates', async t => {
  const f = await mount(t, { settings: true, access: { supportedRights, grants: { lead: [], operator: [], member: [] } } })
  await f.select('session', 'a')
  assert.ok(f.get('lead-inboxBody'))
  assert.doesNotMatch(f.get('settings').textContent, /查看事实|报告例外|提交申请|询证|责任|成员（/)
  for (const role of ['lead', 'operator']) {
    assert.equal(f.get(role + '-inboxUpdate').disabled, true)
    await f.click(role + '-inboxBody'); await f.click(role + '-inboxUpdate')
    assert.equal(f.get(role + '-inboxUpdate').checked, true)
  }
  await f.click('lead-inboxBody')
  assert.equal(f.get('lead-inboxUpdate').disabled, true)
  assert.equal(f.get('lead-inboxUpdate').checked, false)
  await f.click('save')
  assert.deepEqual(f.writes[0].request.grants, { lead: [], operator: ['inboxBody', 'inboxUpdate'], member: [] })
})

test('empty mail does not close work or offer unauthorized access to evidence', async t => {
  const f = await openInbox(t, { access: { grants: { lead: ['inboxBody'], operator: ['inboxBody'], member: [] } }, remote: {
    inbox: async () => ok(page([])),
  } })
  assert.match(f.get('panel').textContent, /未结回件 0.*已办.*待办动作.*原渠道/)
  assert.equal(f.get('evidence'), undefined)
  assert.deepEqual(f.reads, [{ sessionId: 'a', request: {} }])
})

const handle = { workflowId: 'release', localTicketId: 'B07/D20' }
const evidenceOnly = { source: 'session', workspaceId: 'w', policyRevision: 7, enabled: true, level: 'L0', grantRevision: 3, leadRef: 'verified',
  startSeq: 12, eligible: true, grants: { lead: [], operator: [], member: [] }, supportedRights, canReadEvidence: true }
const link = { handle, historyId: '0', role: 'owner', slot: 'owner', memberRef: 'team7', delegationRef: 'doc-7',
  delegationVersion: 'v3', scopeRef: 'scope7', revision: 6, linkedAt: 300, authorRef: 'lead' }
async function lookup(f) {
  await f.click('evidence')
  assert.equal(f.get('history').disabled, true)
  for (const [name, value] of Object.entries(handle)) {
    const node = f.get(name)
    await React.act(async () => {
      Object.getOwnPropertyDescriptor(f.window.HTMLInputElement.prototype, 'value').set.call(node, value)
      node.dispatchEvent(new f.window.Event('input', { bubbles: true }))
    })
  }
  await f.click('history')
}

test('only an explicit exact task query reads legacy evidence; revocation clears the merged history', async t => {
  const requests = [], mail = []
  const reports = ['spec', 'standards', 'spec', 'advice', 'qualification', 'other'].map((axisRef, i) => ({
    revision: i + 1, at: 500 + i, review: { axisRef, comparisonRef: 'build8', causeRef: i < 5 ? 'original' : 'corrected', impactRef: 'scope', dispositionRef: 'review' },
  }))
  const access = { ...evidenceOnly }
  const f = await mount(t, { remote: { inbox: async req => mail.push(req), deliverySettings: async ({ request }) => {
    if (!request.action) return ok(access)
    requests.push(request)
    return ok({ grantRevision: 3, next: request.cursor ? null : 'next', history: [{ ...link,
      reports: request.cursor ? reports.slice(2) : reports.slice(0, 2), proposals: request.cursor ? [{ proposalRef: 'proposal7' }] : [] }] })
  } } })
  assert.equal(f.get('history'), undefined)
  assert.ok(f.get('evidence'))
  assert.deepEqual(requests, [])
  await lookup(f)
  assert.deepEqual(requests, [{ action: 'evidence', handle }, { action: 'evidence', handle, cursor: 'next' }])
  assert.equal(f.all('timeline').length, 1)
  assert.match(f.get('timeline').textContent, /team7.*spec.*original.*standards.*qualification.*corrected.*proposal7/s)
  assert.doesNotMatch(f.get('panel').textContent, /待审批|处置待回传|6 轮/)
  assert.equal(f.get('submit'), undefined)
  assert.deepEqual(mail, [])
  access.canReadEvidence = false
  await React.act(async () => f.window.dispatchEvent(new f.window.Event('online')))
  assert.equal(f.get('timeline'), undefined)
  assert.equal(f.get('history'), undefined)
  assert.doesNotMatch(f.window.document.body.textContent, /corrected|proposal7/)
})

for (const fault of ['denied', 'revision', 'handle', 'link', 'cursor']) test(`legacy evidence withholds partial results after a ${fault} continuation failure`, async t => {
  let pages = 0
  const f = await mount(t, { remote: { deliverySettings: async ({ request }) => {
    if (!request.action) return ok(evidenceOnly)
    if (++pages > 2) throw new Error('repeated cursor')
    if (request.cursor && fault === 'denied') return { ok: false, error: 'access-denied' }
    return ok({ grantRevision: request.cursor && fault === 'revision' ? 4 : 3, next: !request.cursor || fault === 'cursor' ? 'next' : null,
      history: [{ ...link, reports: [{ revision: request.cursor ? 2 : 1 }], proposals: [],
        ...(request.cursor && fault === 'handle' && { handle: { ...handle, localTicketId: 'different' } }),
        ...(request.cursor && fault === 'link' && { delegationVersion: 'different' }) }] })
  } } })
  await lookup(f)
  assert.equal(pages, 2)
  assert.equal(f.get('timeline'), undefined)
  assert.doesNotMatch(f.get('panel').textContent, /team7|different/)
  assert.match(f.get('panel').textContent, /未取得完整/)
})

test('sender grouping preserves receive order and independent selection across interleaved settlements and reused names', async t => {
  const mail = (seq, sender, created) => ({ ...original(String(seq), 'v'), seq, sender, senderSessionId: sender, senderCreatedAt: created, agentName: 'Reader' })
  const settlement = { ...mail(103, 'A', 10), kind: 'subagent-settled', form: 'notice', state: 'current',
    previousBySender: { basis: 'same-sender', seq: 101, messageId: 'msg-a' } }
  const items = [settlement, mail(101, 'A', 10), mail(102, 'B', 20), mail(104, 'A', 40)]
  const calls = []
  const f = await openInbox(t, { access: { grants: { lead: [], member: [], operator: ['inboxBody', 'inboxUpdate'] } },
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
  const f = await openInbox(t, { access: { grants: { lead: [], member: [], operator: ['inboxBody'] } },
    remote: { inbox: async () => ok(page([a, b, { ...original('C', '4'), seq: 17 }])) } })
  const [message, settlement, native] = f.all('item')
  assert.match(message.textContent, /Scribe.*agent-A.*短通知.*可续聊.*send_message.*Scribe/)
  assert.match(settlement.querySelector('[role=alert]').textContent, /交接不明.*人工核对.*勿重发/)
  assert.match(settlement.textContent, /宿主结算.*Reader.*不可续聊.*停止原因.*error.*Additional risk/)
  assert.doesNotMatch(settlement.textContent, /send_message/)
  assert.match(native.textContent, /原生投递.*续聊能力未核实/)
  assert.equal(f.get('select'), undefined)
})

test('mail never includes old links; authorized evidence is independent of the inbox', async t => {
  const f = await openInbox(t, { lang: 'en', access: { canReadEvidence: true }, remote: {
    inbox: async () => ok(page([{ ...original('A', '2'), responsibilities: [{ workflowId: 'book', localTicketId: 'chapter' }] }])),
  } })
  assert.ok(f.get('item'))
  assert.doesNotMatch(f.get('item').textContent, /At arrival|chapter|book/)
  await f.click('evidence')
  assert.equal(f.get('item'), undefined)
  assert.ok(f.get('history').disabled)
  assert.deepEqual(f.reads, [{ sessionId: 'a', request: {} }])
  f.access.canReadEvidence = false
  await f.render('b')
  assert.equal(f.get('item'), undefined)
  await f.click('inbox')
  assert.ok(f.get('item'))
  assert.equal(f.get('evidence'), undefined)
})

test('an inconsistent sender receipt cannot expose an unverified reply address or actionable mail', async t => {
  const item = { ...original('A', '1'), senderSessionId: 'someone-else', senderCreatedAt: 15, continuable: true, replyTo: { agent: 'wrong-target' } }
  const f = await openInbox(t, { access: { grants: { lead: [], member: [], operator: ['inboxBody', 'inboxUpdate'] } },
    remote: { inbox: async () => ok(page([item])) } })
  assert.doesNotMatch(f.get('panel').textContent, /wrong-target/)
  assert.match(f.get('panel').textContent, /未取得完整原件/)
  assert.equal(f.get('select'), undefined)
})

test('an explicit mixed disposition changes only the selected exact versions, names conflicts and preserves new arrivals', async t => {
  const writes = []
  const A = original('A', '2', 1), B = original('B', '1'), C = original('C', '4', 7)
  const f = await openInbox(t, { remote: { inbox: async ({ request }) => {
    if (request.action === 'list') return ok(page([A, B, C]))
    writes.push(request)
    return ok({ schemaVersion: 2, representationVersion: 2, kind: 'receipt', action: 'update', operationId: request.operationId,
      results: [{ itemId: 'A', version: '2', status: 'conflict', stateRevision: 2 }, { itemId: 'C', version: '4', status: 'applied', stateRevision: 8 }],
      refresh: page([original('A', '3'), B, original('D', '1')]) })
  } } })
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
  const f = await openInbox(t, { access: { grants: { lead: [], member: [], operator: ['inboxBody', 'inboxUpdate'] } },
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
  const text = JSON.stringify({ summary })
  const digest = createHash('sha256').update(text).digest('hex')
  const split = text.indexOf('核', 30000), offset = Buffer.byteLength(text.slice(0, split))
  const meta = { digest, totalBytes: Buffer.byteLength(text) }
  let fault
  const f = await openInbox(t, { remote: { inbox: async ({ request }) => {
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
  await settle()
  assert.deepEqual(f.all('block').map(b => b.textContent), blocks.map(b => b.text))
  assert.ok(f.get('item').textContent.includes(summary))
  for (fault of ['missing', 'digest', 'bytes', 'version']) {
    await f.click('refresh'); await settle()
    assert.equal(f.get('select'), undefined, fault)
    assert.equal(f.get('block'), undefined, fault)
    assert.match(f.get('panel').textContent, /未取得完整/, fault)
  }
})

test('a disconnected settings form discards the old grant draft and reauthenticates before enabling Save', async t => {
  const f = await mount(t, { settings: true })
  await f.select('session', 'a'); await f.click('lead-inboxBody')
  assert.equal(f.get('lead-inboxBody').checked, true)
  await React.act(async () => f.window.dispatchEvent(new f.window.Event('offline')))
  assert.equal(!!f.get('save'), false)
  f.access.grantRevision++; f.access.leadRef = 'replacement'
  await React.act(async () => f.window.dispatchEvent(new f.window.Event('online')))
  assert.equal(f.get('lead-inboxBody').checked, false)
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
  assert.deepEqual(begun, [])
  await f.click('inbox')
  await f.render('b')
  assert.equal(begun.length, 1)
  await f.click('inbox')
  assert.deepEqual(begun.map(x => x.sessionId), ['a', 'b'])
  assert.equal(begun[0].signal.aborted, true)
  await React.act(async () => { begun[0].resolve(ok(page([original('A', '1')]))); begun[1].resolve(ok(page([original('B', '2')]))) })
  assert.deepEqual(f.all('item').map(el => el.dataset.itemId), ['B'])
  await f.click('select')
  await React.act(async () => { generation = undefined; notify() })
  assert.equal(!!f.get('item'), false)
  f.access.grantRevision++; f.access.grants.operator = ['inboxBody']
  await React.act(async () => { generation = {}; notify() })
  assert.equal(begun.length, 2)
  await f.click('inbox')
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
  const f = await openInbox(t, { access: { grants: { lead: [], member: [], operator: ['inboxBody', 'inboxUpdate'] } }, remote: {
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

test('an oversized receipt leaves every selected original intact and asks for a smaller batch', async t => {
  const originals = Array.from({ length: 60 }, (_, i) => original(String(i).padStart(43, 'a'), 'v'.repeat(43)))
  let writes = 0
  const f = await openInbox(t, { access: { grants: { lead: [], member: [], operator: ['inboxBody', 'inboxUpdate'] } },
    remote: { inbox: async ({ request }) => { if (request.action !== 'list') writes++; return ok(page(originals)) } } })
  for (let i = 0; i < originals.length; i++) await f.click('select', i)
  assert.equal(f.get('done').disabled, true)
  assert.match(f.get('panel').textContent, /减少选择/)
  assert.equal(f.all('select').filter(x => x.checked).length, 60)
  assert.equal(writes, 0)
  for (let i = 0; i < 20; i++) await f.click('select', i)
  assert.equal(f.get('done').disabled, false)
})

test('session selection names the workspace and explains takeover requirements for L1', async t => {
  const f = await mount(t, { settings: true, access: { level: 'L1', canReadEvidence: true } })
  assert.match(f.get('session').options[1].textContent, /Workspace.*a/)
  await f.select('session', 'a')
  assert.match(f.get('settings').textContent, /L1 未生效/)
  await f.click('lead-inboxBody')
  assert.match(f.get('settings').textContent, /L1 未生效/)
  await f.click('lead-inboxUpdate')
  assert.doesNotMatch(f.get('settings').textContent, /L1 未生效/)
  assert.match(f.get('settings').textContent, /撤销旧交付证据.*不能重新授予/)
  assert.equal(f.writes.length, 0)
})

test('the inbox distinguishes a returned or cancelled claim from an empty history', async t => {
  const phases = { uncommitted: 2, entered: 1, returned: 3, canceled: 4, duplicates: 5 }
  const f = await openInbox(t, { access: { grants: { lead: [], member: [], operator: ['inboxBody'] } }, remote: {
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
  const f = await openInbox(t, { access: { grants: { lead: [], member: [], operator: ['inboxBody'] } }, remote: { inbox: async () => ok(page(items)) } })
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

for (const lang of ['zh', 'en']) test(`separate historical links retain their own checks without inferring current work (${lang})`, async t => {
  const f = await mount(t, { lang, remote: { deliverySettings: async ({ request }) => {
    if (!request.action) return ok(evidenceOnly)
    return ok({ grantRevision: 3, next: null, history: [
      { ...link, closed: { action: 'supersede', authorRef: 'lead', at: 500 }, proposals: [], reports: [{ assertionRef: 'expect7', evidenceRef: 'artifact7' }] },
      { ...link, historyId: '1', delegationVersion: 'v4', proposals: [], reports: [{ assertionRef: 'newCheck', evidenceRef: 'newProof' }] },
    ] })
  } } })
  await lookup(f)
  const [prior, later] = f.all('timeline')
  assert.match(prior.textContent, /supersede.*expect7.*artifact7/s)
  assert.doesNotMatch(prior.textContent, /newCheck|newProof/)
  assert.match(later.textContent, /newCheck.*newProof/s)
  assert.doesNotMatch(later.textContent, /expect7|artifact7/)
  assert.match(f.get('panel').textContent, lang === 'zh' ? /不表示当前任务状态或授权/ : /not current task status or authorization/)
  assert.equal(f.get('submit'), undefined)
})
