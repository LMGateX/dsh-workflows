import type { SessionHeader } from '@deepseek-ai/dsh-session'
import type { Workspace } from '@deepseek-ai/dsh-workspace'
import type { AuthoringRequest, AuthoringView } from '../controls/remote-contract.js'
import { array, ControlsError, freeze, id, increment, invalid, record, revision } from '../controls/validation.js'
import { createDomainVersionedStorage, immutableDocumentParser, type VersionedTable } from '../controls/versioned-storage.js'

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
function candidate(p: Reservation, h: SessionHeader) {
  return ordinary(h) && h.createdAt >= p.since && !p.existing.includes(h.id)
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
  constructor(private readonly table: VersionedTable<State>) {}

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

  attached(workspace: Workspace, header: SessionHeader, birth?: 'new' | 'existing') {
    if (!ordinary(header)) return Promise.resolve()
    // During the synchronous domain/changed callback the SDK still exposes the
    // previous membership. Capture it now, before a second put or sidebar reorder.
    const raw = this.table.get(workspace.id)
    if (!this.writes.has(workspace.id) && (raw === undefined || !parseAuthoringState(raw).pending)) return Promise.resolve()
    const prior = headers(workspace)
    return this.queue(workspace.id, async () => {
      const state = await this.load(workspace)
      const p = state.pending
      if (!p || p.uncertain || !candidate(p, header)) return
      const revision = increment(state.revision)
      if (!birth || prior.some(h => candidate(p, h))) {
        // A durable header alone proves neither startup nor the first attachment.
        // Never guess from millisecond times or issue the slot to a later Session.
        await this.save(workspace, state, { ...state, revision, pending: { ...p, uncertain: true } })
      } else if (birth === 'existing') {
        await this.save(workspace, state, { ...state, revision, pending: { ...p, existing: [...p.existing, header.id] } })
      } else {
        await this.save(workspace, state, { revision, sessions: [...state.sessions, { id: header.id, createdAt: header.createdAt }] })
      }
    })
  }

  async active(workspace: Workspace, owner: string, live?: SessionHeader): Promise<boolean> {
    const fence = this.writes.get(workspace.id)
    if (fence) await fence
    const state = await this.load(workspace)
    const assigned = state.sessions.find(s => s.id === owner)
    if (!assigned && !state.pending) return false
    const actual = live ?? headers(workspace).find(h => h.id === owner)
    if (!actual || actual.id !== owner || assigned && (!ordinary(actual) || !same(assigned, actual)))
      throw new ControlsError('access-denied', 'authoring owner is unverified')
    if (!assigned && state.pending && candidate(state.pending, actual))
      throw new ControlsError('storage-uncertain', 'unconfirmed authoring assignment')
    return !!assigned
  }

  settings(workspace: Workspace, request: Exclude<AuthoringRequest, { action: 'status' }>,
    current: () => boolean): Promise<AuthoringView> {
    return this.queue(workspace.id, async () => {
      if (!current()) throw new ControlsError('access-denied', 'workspace changed')
      let state = await this.load(workspace)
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
      const list = last || p ? headers(workspace) : []
      return { revision: state.revision, pending: !!p,
        ...(p && (p.uncertain || list.some(h => candidate(p, h))) && { uncertain: true as const }),
        ...(last && list.some(h => same(h, last)) ? { lastSessionId: last.id } : {}) }
    })
  }
}
