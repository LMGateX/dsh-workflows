import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as React from 'react'
import { ok, mount, openInbox, page, original } from './delivery-panel-fixture.mjs'

const A = original('a', 'v')
function panel(t, reply, writable = true) {
  const operator = writable ? ['inboxBody', 'inboxUpdate'] : ['inboxBody']
  return openInbox(t, { access: { grants: { lead: [], member: [], operator } }, remote: {
    inbox: async ({ request }) => ok(request.action === 'list' ? page([A]) : await reply(request)),
  } })
}
const sender = { groupId: 'g1', agentName: 'Reader', pending: 1, current: 0, messages: 1, settlements: 0, uncertain: 0, oldest: 15, latest: 18, focused: false }
const groups = { ...page([]), action: 'groups', total: 1, open: 1, current: 0, groups: [sender] }

test('same-name senders stay distinct across pages and history shows corrections without offering them for disposition', async t => {
  const calls = []
  const f = await panel(t, req => {
    calls.push(req)
    if (req.action === 'groups') return req.cursor ? { ...groups, total: 2, open: 2, groups: [{ ...sender, groupId: 'g2' }] }
      : { ...groups, total: 2, open: 2, next: 'senders', complete: false }
    return req.cursor ? page([{ ...original('b', 'v'), seq: 16, state: 'done' }, { ...original('c', 'v'), seq: 17, archived: true }], { total: 3 })
      : page([A], { total: 3, next: 'history', complete: false })
  })
  assert.ok(f.get('groups'))
  await f.click('groups')
  assert.equal(f.all('item').length, 0)
  assert.match(f.get('panel').textContent, /Reader.*g1.*Reader.*g2/)
  await f.click('group-history', 1)
  assert.deepEqual(calls.at(-1), { action: 'group', groupId: 'g2', includeHistory: true, cursor: 'history' })
  assert.equal(f.all('item').length, 3)
  assert.equal(f.all('select').length, 1)
  assert.match(f.all('item')[2].textContent, /已归档/)
})

const receipt = (req, fields) => ({ schemaVersion: 2, representationVersion: 2, kind: 'receipt', action: req.action, operationId: req.operationId, ...fields })
test('focus and unfocus change a group bookmark, never a disposition', async t => {
  const writes = []
  const f = await panel(t, req => {
    if (req.action === 'groups') return { ...groups, groups: [{ ...sender, focused: writes.length === 1 }] }
    writes.push(req)
    return receipt(req, { changed: true })
  })
  await f.click('groups')
  assert.ok(f.get('focus'))
  await f.click('focus'); await f.click('unfocus')
  assert.deepEqual(writes.map(({ operationId, ...req }) => req), [{ action: 'focus', groupId: 'g1' }, { action: 'unfocus' }])
  assert.notEqual(writes[0].operationId, writes[1].operationId)
})

const batch = { batchId: 'batch1', mode: 'archive', reason: 'Checked', total: 3, applied: 0, protected: 1, conflicts: 0, remaining: 2 }
const entries = ['a', 'b', 'c'].map((itemId, i) => ({ itemId, version: 'v', groupId: i === 1 ? 'g2' : 'g1', seq: i + 15,
  status: i === 1 ? 'protected' : 'ready', ...(i === 1 && { reason: 'current' }) }))
function history(batches = [], items = [], next = null) {
  return { schemaVersion: 2, representationVersion: 2, kind: 'page', action: 'archiveHistory', enabled: false, canEnable: true, batches, items, next, complete: !next }
}
async function type(f, name, value) {
  await React.act(async () => {
    const input = f.get(name)
    Object.getOwnPropertyDescriptor(f.window.HTMLInputElement.prototype, 'value').set.call(input, value)
    input.dispatchEvent(new f.window.Event('input', { bubbles: true }))
  })
}
test('preview freezes filters across all matching pages and shows each protected item before any commit', async t => {
  const calls = []
  const f = await panel(t, req => {
    calls.push(req)
    if (req.action === 'archivePreview') return receipt(req, batch)
    if (req.action === 'groups') return groups
    if (!req.batchId) return history()
    return req.cursor ? history([batch], entries.slice(1)) : history([batch], entries.slice(0, 1), 'more')
  })
  assert.ok(f.get('archive'))
  await f.click('archive')
  assert.equal(f.get('archive-preview').disabled, true)
  await type(f, 'archive-reason', 'Checked'); await type(f, 'archive-through', '20')
  await f.select('archive-kind', 'agent-message')
  await f.click('archive-preview')
  const cmd = calls.find(r => r.action === 'archivePreview')
  assert.deepEqual(cmd.filter, { through: 20, kind: 'agent-message' })
  assert.equal(cmd.reason, 'Checked')
  assert.deepEqual(calls.at(-1), { action: 'archiveHistory', batchId: 'batch1', cursor: 'more' })
  assert.deepEqual(f.all('archive-item').map(el => el.dataset.status), ['ready', 'protected', 'ready'])
  assert.match(f.get('archive-counts').textContent, /总计 3.*保护 1.*剩余 2/)
  assert.equal(calls.some(r => r.action === 'archiveCommit'), false)
})

const partial = { ...batch, applied: 1, remaining: 1 }
const finished = { ...partial, conflicts: 1, remaining: 0 }
test('one confirmation submits consecutive segments only for the frozen batch and preserves conflicts', async t => {
  const writes = []
  const f = await panel(t, req => {
    if (req.action === 'archivePreview') return receipt(req, batch)
    if (req.action === 'archiveCommit') {
      writes.push(req)
      return receipt(req, writes.length === 1 ? partial : finished)
    }
    if (!req.batchId) return history()
    return writes.length ? history([finished], [{ ...entries[0], status: 'applied' }, entries[1], { ...entries[2], status: 'conflict' }]) : history([batch], entries)
  })
  await f.click('archive'); await type(f, 'archive-reason', 'Checked'); await f.click('archive-preview')
  assert.ok(f.get('archive-commit'))
  await f.click('archive-commit')
  assert.deepEqual(writes.map(({ operationId, ...r }) => r), Array(2).fill({ action: 'archiveCommit', batchId: 'batch1' }))
  assert.notEqual(writes[0].operationId, writes[1].operationId)
  assert.match(f.get('archive-counts').textContent, /成功 1.*冲突 1.*剩余 0/)
  assert.equal(f.get('archive-commit'), undefined)
})

test('reopening after a lost response reads durable progress before the user can continue', async t => {
  const writes = [], reads = []
  const f = await panel(t, req => {
    if (req.action === 'archiveCommit') { writes.push(req); throw new Error() }
    reads.push(req)
    if (req.batchId) return writes.length ? history([partial], [{ ...entries[0], status: 'applied' }, ...entries.slice(1)]) : history([batch], entries)
    return req.cursor || writes.length ? history([writes.length ? partial : batch]) : history([{ ...finished, batchId: 'prior' }], [], 'next')
  })
  await f.click('archive')
  assert.ok(f.get('archive-next'))
  await f.click('archive-next')
  assert.deepEqual(reads.at(-1), { action: 'archiveHistory', cursor: 'next' })
  await f.click('archive-detail'); await f.click('archive-commit')
  assert.match(f.get('panel').textContent, /未确认/)
  assert.equal(f.get('archive-commit'), undefined)
  await f.click('archive-history'); await f.click('archive-detail')
  assert.match(f.get('archive-counts').textContent, /成功 1.*剩余 1/)
  assert.ok(f.get('archive-commit'))
  assert.equal(writes.length, 1)
})

for (const [target, filter] of [['item', { versions: [{ itemId: 'a', version: 'v' }] }], ['group', { groupIds: ['g1'] }], ['batch', { batchId: 'batch1' }]]) {
  test(`restoring an archived ${target} previews only its explicit scope`, async t => {
    const previews = []
    const restore = { ...batch, batchId: 'undo', mode: 'restore' }
    const f = await panel(t, req => {
      if (req.action === 'archivePreview') { previews.push(req); return receipt(req, restore) }
      if (req.batchId === 'undo') return history([restore], entries)
      return req.batchId ? history([finished], [{ ...entries[0], status: 'applied' }, entries[1], { ...entries[2], status: 'conflict' }]) : history([finished])
    })
    await f.click('archive'); await f.click('archive-detail')
    assert.ok(f.get('restore-' + target))
    await type(f, 'archive-reason', 'Checked'); await f.click('restore-' + target)
    assert.deepEqual(previews.map(r => [r.mode, r.filter]), [['restore', filter]])
    assert.match(f.get('archive-commit').textContent, /恢复/)
  })
}

test('picked versions never expand to the filter; selected senders and local dates constrain all matches', async t => {
  const previews = []
  const f = await panel(t, req => {
    if (req.action === 'groups') return groups
    if (req.action === 'archivePreview') { previews.push(req.filter); return receipt(req, batch) }
    return req.batchId ? history([batch], entries) : history()
  })
  await f.click('select'); await f.click('archive'); await type(f, 'archive-reason', 'Checked')
  assert.ok(f.get('archive-picked'))
  await f.click('archive-picked')
  await f.click('all'); await f.click('groups'); await f.click('archive-group'); await f.click('archive')
  await type(f, 'archive-reason', 'Checked'); await type(f, 'archive-from', '2025-01-02'); await type(f, 'archive-to', '2025-01-03')
  await f.click('archive-preview')
  assert.deepEqual(previews, [{ versions: [{ itemId: 'a', version: 'v' }] },
    { groupIds: ['g1'], fromTime: new Date(2025, 0, 2).getTime(), toTime: new Date(2025, 0, 4).getTime() - 1 }])
})

test('auto-archive requires separate consent after confirming an allow preview; disabling never archives', async t => {
  const changes = []
  let allowed = { ...batch, mode: 'allow' }, enabled = false
  const f = await panel(t, req => {
    if (req.action === 'archivePreview') return receipt(req, allowed)
    if (req.action === 'archiveCommit') { allowed = { ...allowed, applied: 2, remaining: 0 }; return receipt(req, allowed) }
    if (req.action === 'archiveAuto') { enabled = req.enabled; changes.push(enabled); return receipt(req, { enabled }) }
    const rows = entries.map(row => allowed.applied && row.status === 'ready' ? { ...row, status: 'applied' } : row)
    return { ...history([allowed], req.batchId ? rows : []), enabled }
  })
  await f.click('archive'); await type(f, 'archive-reason', 'Checked')
  assert.ok(f.get('allow-preview'))
  await f.click('allow-preview')
  assert.equal(f.get('archive-auto'), undefined)
  await f.click('archive-commit')
  assert.deepEqual(changes, [])
  await f.click('archive-auto'); await f.click('archive-auto')
  assert.deepEqual(changes, [true, false])
})

test('no automatic authority: manual preview stays available without an allow action', async t => {
  const f = await panel(t, () => ({ ...history(), canEnable: false }))
  await f.click('archive')
  assert.equal(!!f.get('allow-preview'), false)
  assert.ok(f.get('archive-preview'))
  assert.ok(f.get('restore-matches'), 'visible archives can be restored without a batch from an earlier grant')
  assert.match(f.get('panel').textContent, /权限|未授权/)
})

test('the same frozen progress reuses the same segment ID across a disconnect and reload', async t => {
  const writes = []
  const f = await panel(t, req => {
    if (req.action === 'archiveCommit') { writes.push(req); throw new Error() }
    return req.batchId ? history([batch], entries) : history([batch])
  })
  await f.click('archive'); await f.click('archive-detail'); await f.click('archive-commit')
  await f.click('refresh'); await f.click('archive'); await f.click('archive-detail'); await f.click('archive-commit')
  assert.equal(writes.length, 2)
  assert.deepEqual(writes[1], writes[0])
})

test('read-only English access can inspect historical originals but never change groups, settings or batches', async t => {
  const f = await openInbox(t, { lang: 'en', access: { grants: { lead: [], member: [], operator: ['inboxBody'] } },
    remote: { inbox: async ({ request: req }) => {
      if (req.action === 'list') return ok(page([A]))
      if (req.action === 'groups') return ok(groups)
      if (req.action === 'group') return ok(page([{ ...A, archived: true }]))
      return ok({ ...history([batch], req.batchId ? entries : []), enabled: true })
    } } })
  await f.click('groups')
  for (const id of ['focus', 'unfocus', 'archive-group']) assert.equal(f.get(id), undefined)
  await f.click('archive'); await f.click('archive-detail')
  assert.match(f.get('archive-counts').textContent, /Protected 1/)
  for (const id of ['archive-preview', 'archive-auto', 'archive-commit', 'restore-item']) assert.equal(f.get(id), undefined)
  await f.click('archive-open')
  assert.match(f.get('item').textContent, /Archived/)
  assert.equal(f.get('select'), undefined)
})

test('workspace settings locate the per-session archive switch instead of implying takeover enables it', async t => {
  const f = await mount(t, { settings: true })
  const card = f.window.document.querySelector('[data-inbox-settings]')
  assert.match(card.textContent, /未结回件.*归档管理.*自动归档.*默认关闭/)
  assert.equal(f.get('archive-auto'), undefined)
})

test('a final receipt followed by failed refresh does not offer to resubmit', async t => {
  let commits = 0
  const f = await panel(t, req => {
    if (req.action === 'archiveCommit') { commits++; return receipt(req, finished) }
    if (commits) throw new Error()
    return req.batchId ? history([batch], entries) : history([batch])
  })
  await f.click('archive'); await f.click('archive-detail'); await f.click('archive-commit')
  assert.match(f.get('panel').textContent, /已保存，刷新失败/)
  await f.click('archive-history')
  assert.equal(f.get('archive-commit'), undefined)
  assert.equal(commits, 1)
})

test('archive progress and sender recovery remain reachable when a different original fails to load', async t => {
  const f = await openInbox(t, { access: { grants: { lead: [], member: [], operator: ['inboxBody'] } },
    remote: { inbox: async ({ request: req }) => req.action === 'list' ? { ok: false } : ok(history([partial])) } })
  assert.ok(f.get('archive'))
  await f.click('archive')
  assert.match(f.get('archive-counts').textContent, /剩余 1/)
})

test('the client archives 65 real projected versions in segments and restores them without absorbing a new arrival', async t => {
  await import('./fixtures/runtime-host.mjs')
  const { listInbox, emptyInbox } = await import('../src/controls/delivery-inbox.ts')
  const { groupsInbox } = await import('../src/controls/delivery-groups.ts')
  const { archiveRead, archiveWrite } = await import('../src/controls/delivery-archive.ts')
  const events = [{ type: 'subagent/catalog', seq: 0, data: { childId: 'a', childCreatedAt: 1, mode: 'continuable' } }]
  const deliver = id => events.push({ type: 'user/message', surfaceOp: 'append', seq: events.length,
    data: { role: 'user', id, source: { kind: 'agent-message', form: 'relay', senderSessionId: 'a' },
      content: [{ type: 'text', text: id.repeat(600) }] } })
  for (let i = 0; i < 65; i++) deliver('mail-' + i)
  const state = emptyInbox(), source = { identity: 'receiver', stamp: 'grant', archiveScope: 'scope', startSeq: 0, inheritedEventCount: 0,
    members: new Set(['a']), memberCreations: new Map([['a', 1]]), get end() { return events.length }, readEvents: (start, end) => events.slice(start, end) }
  const operations = new Set()
  const f = await openInbox(t, { access: { grants: { lead: [], member: [], operator: ['inboxBody', 'inboxUpdate'] } },
    remote: { inbox: async ({ request }) => {
      const read = { list: listInbox, group: listInbox, groups: groupsInbox, archiveHistory: archiveRead }[request.action]
      if (read) return ok(await read(state, source, request))
      if (request.action === 'archiveCommit') operations.add(request.operationId)
      return ok(await archiveWrite(state, source, request))
    } } })
  assert.equal(f.all('item').length, 65)
  await f.click('groups'); await f.click('archive-group'); await f.click('archive')
  await type(f, 'archive-reason', 'Reviewed'); await f.click('archive-preview')
  assert.equal(f.all('archive-item').length, 65)
  deliver('late')
  await f.click('archive-commit')
  assert.ok(operations.size > 1)
  assert.equal((await listInbox(state, source, { action: 'list' })).total, 1)
  await type(f, 'archive-reason', 'Restore'); await f.click('restore-batch'); await f.click('archive-commit')
  await f.click('all')
  assert.equal(f.all('item').length, 66)
})

test('a mismatched receipt envelope stops before the next segment even if its progress looks valid', async t => {
  let writes = 0
  const f = await panel(t, req => {
    if (req.action === 'archiveCommit') { writes++; return { ...receipt(req, partial), kind: 'page' } }
    return req.batchId ? history([batch], entries) : history([batch])
  })
  await f.click('archive'); await f.click('archive-detail'); await f.click('archive-commit')
  assert.equal(writes, 1)
  assert.match(f.get('panel').textContent, /未确认/)
})

test('changing sessions while an archive segment is in flight discards the receipt and stops continuation', async t => {
  const pending = Promise.withResolvers()
  const writes = []
  const f = await panel(t, req => {
    if (req.action === 'archiveCommit') { writes.push(req); return pending.promise }
    return req.batchId ? history([batch], entries) : history([batch])
  })
  await f.click('archive'); await f.click('archive-detail'); await f.click('archive-commit')
  await f.render('b')
  await React.act(async () => pending.resolve(receipt(writes[0], partial)))
  assert.equal(writes.length, 1)
  assert.doesNotMatch(f.get('panel').textContent, /batch1|Checked/)
})
