import './fixtures/instrument-source.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'

const { WorkspaceControls, MemoryControlsStorage } = await import('../src/controls/index.ts')
const { SessionWindows, MemoryWindowStorage } = await import('../src/controls/windows.ts')

test('selected model window rows retain the authorized ledger cut without observing live occupancy', async () => {
  const instance = { instrumentInstanceId: 'instance', ownerSessionId: 'root', controlWorkspaceId: 'workspace' }
  const assigned = { kind: 'assigned', workflowId: 'flow', ticketIds: ['A'] }
  const coordinator = { kind: 'coordinator' }
  const denied = new Error('window scope revoked')
  const unreadable = new Error('ledger unavailable')
  const calls = []
  let revoked = false, sourceError, duringRead
  const controls = new WorkspaceControls(new MemoryControlsStorage(), {
    async authorizePolicy() {},
    async authorizeSession(principal, session, access, signal) { calls.push(['controls', principal, session, access, signal]) },
    async resolveSession(session) {
      return session === 'child' ? { kind: 'managed-child', parentSessionId: 'root' } : { kind: 'owner', controlWorkspaceId: 'workspace' }
    },
    async verifyWorkspace() { return true },
  }, () => instance.instrumentInstanceId)
  await controls.savePolicy('root', { extensionEnabled: true, defaults: { workspace: { enabled: true }, windows: { enabled: true } }, workspaceOverrides: {} }, 0)
  await controls.ensureSession('root', 'child')
  const authority = { async resolveAccess(principal, session, authorizedInstance, access, signal) {
    calls.push(['authority', principal, session, access, signal])
    assert.deepEqual(authorizedInstance, instance)
    if (revoked) throw denied
    return { author: { kind: 'agent', principalId: principal, sessionId: session }, scope: session === 'child' ? assigned : coordinator }
  } }
  const ledger = new MemoryWindowStorage()
  const storage = {
    async read(id) {
      calls.push(['ledger', id])
      if (sourceError) throw sourceError
      duringRead?.()
      return ledger.read(id)
    },
    async compareAndSwap(id, revision, next) {
      calls.push(['write', id])
      return ledger.compareAndSwap(id, revision, next)
    },
  }
  let serial = 0
  const nextId = () => 'window-' + ++serial
  function open(runtimeId) {
    let program
    const windows = new SessionWindows(controls, storage, authority, { runtimeId, capability: 'cooperative',
      async nativeActivity(owner, signal) {
        calls.push(['native', owner, signal])
        return { known: true, running: 7, total: 7, reason: null }
      },
      bindProgram(port) { program = port }, newLeaseId: nextId,
    })
    return { windows, program }
  }
  const before = open('before-restart'), { windows, program } = open('after-restart')
  for (const localTicketId of ['A', 'B']) await before.windows.apply('root', 'root', { operationId: nextId(), action: 'reserve', workflowId: 'flow', localTicketId })
  const reserve = (source, executionId, localTicketId, workflowId = 'flow') => source.reserveExecution('root', 'root', { operationId: nextId(), executionId, localTicketId, workflowId })
  const running = await reserve(before.program, 'active-A', 'A')
  await before.program.receipt({ ...running.token, operationId: nextId(), state: 'running' })
  const released = await reserve(before.program, 'ended-A', 'A')
  await before.program.receipt({ ...released.token, operationId: nextId(), state: 'released' })
  await reserve(before.program, 'private-B', 'B')
  const research = await reserve(program, 'research', null, null)
  const signal = new AbortController().signal
  const authCalls = (session, activeSignal = signal) => [['controls', session, session, 'read', activeSignal], ['authority', session, session, 'read', activeSignal]]
  const sourceCalls = (session, activeSignal) => [...authCalls(session, activeSignal), ['ledger', instance.instrumentInstanceId]]

  calls.length = 0
  const tickets = await program.readModelRows('child', 'child', { tickets: true }, signal)
  assert.deepEqual(calls, sourceCalls('child'), 'ticket rows must not consult native live occupancy')
  assert.deepEqual(tickets, { instance, revision: research.appliedRevision, scope: assigned,
    tickets: [{ workflowId: 'flow', localTicketId: 'A', generation: 1, held: true }] })

  calls.length = 0
  const executions = await program.readModelRows('child', 'child', { executions: true }, signal)
  assert.deepEqual(calls, sourceCalls('child'), 'execution rows must not consult native live occupancy')
  assert.deepEqual(executions, { instance, revision: research.appliedRevision, scope: assigned, executions: [
    { ...running.token, workflowId: 'flow', localTicketId: 'A', runtimeId: 'before-restart', state: 'unknown', ticketApplicable: true, ticketReason: null },
    { ...released.token, workflowId: 'flow', localTicketId: 'A', runtimeId: 'before-restart', state: 'released', ticketApplicable: true, ticketReason: null },
    { ...research.token, workflowId: null, localTicketId: null, runtimeId: 'after-restart', state: 'reserved', ticketApplicable: false, ticketReason: 'no-ticket-assignment' },
  ] })

  calls.length = 0
  const all = await program.readModelRows('root', 'root', { tickets: true, executions: true }, signal)
  assert.deepEqual(calls, sourceCalls('root'), 'both row collections share one authorized source read')
  assert.deepEqual(all.tickets.map(row => row.localTicketId), ['A', 'B'])
  assert.deepEqual(all.executions.map(row => row.executionId), ['active-A', 'ended-A', 'private-B', 'research'])
  const full = await windows.read('root', 'root', signal)
  assert(calls.some(([source]) => source === 'native'), 'the full overview still consults native live occupancy')
  assert.equal(full.S.used, 7)
  assert.deepEqual(all, { instance: full.instance, revision: full.revision, scope: full.scope, tickets: full.tickets, executions: full.executions })

  calls.length = 0
  sourceError = unreadable
  await assert.rejects(program.readModelRows('child', 'child', { tickets: true }, signal), error => error === unreadable)
  assert.deepEqual(calls, sourceCalls('child'), 'source failure is not an empty ledger')
  calls.length = 0
  sourceError = undefined
  const controller = new AbortController()
  const abort = new Error('cancelled window read')
  duringRead = () => controller.abort(abort)
  await assert.rejects(program.readModelRows('child', 'child', { tickets: true }, controller.signal), error => error === abort)
  assert.deepEqual(calls, sourceCalls('child', controller.signal), 'cancellation during read prevents publication')
  calls.length = 0
  revoked = true
  await assert.rejects(program.readModelRows('child', 'child', { executions: true }, signal), error => error === denied)
  assert.deepEqual(calls, authCalls('child'), 'revocation prevents any ledger or native read')
})
