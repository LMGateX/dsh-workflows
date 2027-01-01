import type { SessionHeader } from '@deepseek-ai/dsh-session'
import type { Workspace } from '@deepseek-ai/dsh-workspace'
import type { AuthoringRequest, AuthoringView } from '../controls/remote-contract.js'
import { array, ControlsError, freeze, id, increment, invalid, record, revision } from '../controls/validation.js'
import { createDomainVersionedStorage, immutableDocumentParser, versionedStorageProof, type VersionedTable } from '../controls/versioned-storage.js'

interface Birth { id: string; createdAt: number }
interface Reservation { since: number; existing: readonly string[]; uncertain?: true }
interface State { revision: number; pending?: Reservation; sessions: readonly Birth[] }
const empty: State = { revision: 0, sessions: [] }

// One row per workspace. Consumption and the lasting session identity commit together.
export const parseAuthoringState = immutableDocumentParser((value: unknown): State => {
  const row = record(value, 'authoring state', ['revision', 'pending', 'sessions'])
  const sessions = array(row.sessions, 'authoring sessions').map(entry => {
    const s = record(entry, 'authoring session', ['id', 'createdAt'])
    return { id: id(s.id, 'sessionId'), createdAt: revision(s.createdAt, 'createdAt') }
  })
  if (new Set(sessions.map(s => s.id)).size !== sessions.length) invalid('duplicate authoring owner')
  const result: State = { revision: revision(row.revision, 'authoring revision'), sessions }
  if (row.pending !== undefined) {
    const p = record(row.pending, 'authoring reservation', ['since', 'existing', 'uncertain'])
    if (p.uncertain !== undefined && p.uncertain !== true) invalid('invalid authoring suspension')
    result.pending = { since: revision(p.since, 'reservation time'),
      ...(p.uncertain === true && { uncertain: true as const }),
      existing: array(p.existing, 'existing sessions').map(key => id(key, 'existing session')) }
  }
  if (sessions.length + Number(!!result.pending) > result.revision) invalid('inconsistent authoring revision')
  return freeze(result)
})

function ordinary(h: SessionHeader): boolean {
  return h.origin === undefined && h.parentSession === undefined && h.isSeeded === false && !h.delegationDepth
}
function headers(workspace: Workspace): readonly SessionHeader[] {
  const list = workspace.getSessionHeaders()
  const members = workspace.sessionIds
  if (list.length !== members.length || list.some((h, i) => h.id !== members[i] || !Number.isSafeInteger(h.createdAt)))
    throw new ControlsError('access-denied', 'workspace membership is unverified')
  return list
}

function same(a: Birth, b: Birth) { return a.id === b.id && a.createdAt === b.createdAt }

// A new Web Session is attached *after* agent/created. The durable workspace put,
// not an Agent announcement, first prompt, tab switch or slash command, is the edge.
export class AuthoringSessions {
  private readonly writes = new Map<string, Promise<void>>()
  private readonly attaching = new Map<string, Promise<void>>()
  // Sessions have globally unique ids. Keep an inverse index, not a scan of
  // every workspace on each policy check. Detachment never releases an identity.
  private readonly owners = new Map<string, { workspaceId: string; createdAt: number }>()
  constructor(private readonly table: VersionedTable<State> & { entries(): Iterable<[string, State]> }) {
    for (const [workspaceId, state] of table.entries()) {
      for (const session of parseAuthoringState(state).sessions) {
        if (this.owners.has(session.id)) invalid('authoring session in multiple workspaces')
        this.owners.set(session.id, { workspaceId, createdAt: session.createdAt })
      }
    }
  }

  private candidate(p: Reservation, h: SessionHeader) {
    // A known birth reattached to another workspace is not an unknown new
    // Session. Refuse its own access there, but preserve the other reservation.
    return ordinary(h) && h.createdAt >= p.since && !p.existing.includes(h.id)
      && this.owners.get(h.id)?.createdAt !== h.createdAt
  }

  private async load(workspace: Workspace) {
    const raw = await createDomainVersionedStorage(this.table, workspace.id, parseAuthoringState).read()
    return raw === undefined ? empty : parseAuthoringState(raw)
  }

  private async save(workspace: Workspace, prior: State, next: State) {
    if (!await createDomainVersionedStorage(this.table, workspace.id, parseAuthoringState).compareAndSwap(prior.revision, next))
      throw new ControlsError('revision-conflict', 'authoring selection changed')
    return next
  }

  private queue<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const result = (this.writes.get(key) ?? Promise.resolve()).then(fn)
    const fence = result.then(() => {}, () => {})
    this.writes.set(key, fence)
    void fence.then(() => { if (this.writes.get(key) === fence) this.writes.delete(key) })
    return result
  }

  private suspend(workspace: Workspace, state: State) {
    if (!state.pending || state.pending.uncertain) return state
    return this.save(workspace, state, { ...state, revision: increment(state.revision), pending: { ...state.pending, uncertain: true } })
  }

  attached(workspace: Workspace, header: SessionHeader, birth?: 'new' | 'existing') {
    if (!ordinary(header)) return Promise.resolve()
    // During the synchronous domain/changed callback the SDK still exposes the
    // previous membership. Capture it now, before a second put or sidebar reorder.
    const raw = this.table.get(workspace.id)
    if (!this.writes.has(workspace.id) && (raw === undefined || !parseAuthoringState(raw).pending)) return Promise.resolve()
    const prior = headers(workspace)
    // A move to another workspace is a separate FIFO. Fence by Session too,
    // including the time its original claim waits for an earlier workspace edit.
    const preceding = this.attaching.get(header.id)
    const operation = this.queue(workspace.id, async () => {
      if (preceding) await preceding
      const state = await this.load(workspace)
      const p = state.pending
      if (!p || p.uncertain || !this.candidate(p, header)) return
      const revision = increment(state.revision)
      if (!birth || this.owners.has(header.id) || prior.some(h => this.candidate(p, h))) {
        // A durable header alone proves neither startup nor the first attachment.
        // Never guess from millisecond times or issue the slot to a later Session.
        await this.suspend(workspace, state)
      } else if (birth === 'existing') {
        await this.save(workspace, state, { ...state, revision, pending: { ...p, existing: [...p.existing, header.id] } })
      } else {
        await this.save(workspace, state, { revision, sessions: [...state.sessions, { id: header.id, createdAt: header.createdAt }] })
        this.owners.set(header.id, { workspaceId: workspace.id, createdAt: header.createdAt })
      }
    })
    this.attaching.set(header.id, operation)
    const clear = () => { if (this.attaching.get(header.id) === operation) this.attaching.delete(header.id) }
    void operation.then(clear, clear)
    return operation
  }

  /** Program-only observation never claims or suspends a pending authoring slot. */
  captureOrdinary(workspace: Workspace, header: SessionHeader): (() => boolean) | undefined {
    const storage = createDomainVersionedStorage(this.table, workspace.id, parseAuthoringState)
    const proof = versionedStorageProof(storage)
    const current = () => !this.attaching.has(header.id) && !this.owners.has(header.id)
      && !this.writes.has(workspace.id) && versionedStorageProof(storage) === proof
    if (typeof proof !== 'number' || !current()) return undefined
    const raw = this.table.get(workspace.id)
    const pending = raw === undefined ? undefined : parseAuthoringState(raw).pending
    return pending && this.candidate(pending, header) ? undefined : current
  }

  async active(workspace: Workspace, owner: string, live?: SessionHeader): Promise<boolean> {
    const attaching = this.attaching.get(owner)
    if (attaching) await attaching
    const fence = this.writes.get(workspace.id)
    if (fence) await fence
    const state = await this.load(workspace)
    const original = this.owners.get(owner)
    if (original && original.workspaceId !== workspace.id) throw new ControlsError('access-denied', 'authoring workspace mismatch')
    const assigned = original && state.sessions.find(s => s.id === owner)
    if (original && !assigned) throw new ControlsError('storage-uncertain', 'authoring record changed')
    if (!assigned && !state.pending) return false
    const actual = live ?? headers(workspace).find(h => h.id === owner)
    if (!actual || actual.id !== owner || assigned && (!ordinary(actual) || !same(assigned, actual)))
      throw new ControlsError('access-denied', 'authoring owner is unverified')
    if (!assigned && state.pending && this.candidate(state.pending, actual)) {
      if (!state.pending.uncertain) await this.queue(workspace.id, async () => {
        const latest = await this.load(workspace)
        if (latest.revision === state.revision) await this.suspend(workspace, latest)
      })
      throw new ControlsError('storage-uncertain', 'unconfirmed authoring assignment')
    }
    return !!assigned
  }

  settings(workspace: Workspace, request: Exclude<AuthoringRequest, { action: 'status' }>,
    current: () => boolean): Promise<AuthoringView> {
    // Freeze the evidence before entering the FIFO. A later attach has its own
    // ordered receipt and must not be mistaken for a missed one.
    const observed = request.action === 'read' ? headers(workspace) : []
    return this.queue(workspace.id, async () => {
      if (!current()) throw new ControlsError('access-denied', 'workspace changed')
      let state = await this.load(workspace)
      const pending = state.pending
      if (pending && observed.some(h => this.candidate(pending, h))) state = await this.suspend(workspace, state)
      if (request.action !== 'read') {
        if (request.revision !== state.revision || !!state.pending !== (request.action === 'cancel'))
          throw new ControlsError('revision-conflict', 'reread the current authoring selection')
        const next: State = { revision: increment(state.revision), sessions: state.sessions }
        if (request.action === 'arm') {
          const since = Date.now()
          const existing = headers(workspace).filter(h => h.createdAt >= since).map(h => h.id)
          next.pending = { since, existing }
        }
        if (!current()) throw new ControlsError('access-denied', 'workspace changed before save')
        state = await this.save(workspace, state, next)
      }
      if (!current()) throw new ControlsError('access-denied', 'workspace changed after save')
      const last = state.sessions.at(-1), p = state.pending
      const list = last ? headers(workspace) : []
      return { revision: state.revision, pending: !!p,
        ...(p?.uncertain && { uncertain: true as const }),
        ...(last && list.some(h => same(h, last) && ordinary(h)) ? { lastSessionId: last.id } : {}) }
    })
  }
}
