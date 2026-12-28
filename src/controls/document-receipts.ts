import { createHash, randomBytes } from 'node:crypto'
import { ControlsError, array, freeze, id, increment, invalid, record, revision } from './validation.js'
import { immutableDocumentParser, type VersionedStorage } from './versioned-storage.js'
import { evaluateOwnerDecisionPolicy, parseOwnerDecisionPolicyState, parseRecommendationInstance, parseOwnerDecisionPolicyEpoch, type OwnerDecisionPolicyState } from './recommendation-contract.js'
import type { InstrumentInstance } from './state.js'

type Source = { workflowId: string; source: string; revision: number | null; hash: string | null; status: string }
type Row = { workflowId: string; decisionId: string; revision: number; source: string; challenge?: string; personalConfirmation?: boolean; recommendedEligible: boolean;
  proposal: { hash: string }; value: { status: string; pending: boolean; recommendation?: string | null; options?: readonly {key:string;label:string}[] | null; addressee?: {kind:string} | null } }
export interface DocumentRecommendationInput {
  /** Trusted committed-input watermark from the owner Session. Missing evidence permits replay only. */
  userInput: { stamp: string; current: () => boolean } | null
  instance: InstrumentInstance; actorSessionId: string; policy: OwnerDecisionPolicyState | null; now?: () => number
  view: { configuration: number; sources: readonly Source[]; rows: readonly Row[] }
}
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
export const documentReceiptTableName = (instanceId: string) => 'decision_receipts_' + digest(id(instanceId, 'instance')).slice(0, 32)
const conflict = (): never => { throw new ControlsError('revision-conflict', 'No current creation proof; check the question and ask the user') }
function hex(value: unknown, length = 64) {
  if (typeof value !== 'string' || value.length !== length || !/^[a-f0-9]+$/u.test(value)) invalid('invalid proof digest')
  return value
}
function parseGrant(value: unknown) {
  const r = record(value, 'grant', ['workflowId','binding','epoch','version','hash','challenge','seen','eligible'])
  return { workflowId: id(r.workflowId, 'workflowId'), binding: hex(r.binding), epoch: hex(r.epoch), version: revision(r.version, 'version'),
    hash: hex(r.hash), challenge: hex(r.challenge, 32), seen: array(r.seen, 'seen').map(x => hex(x)), eligible: array(r.eligible, 'eligible').map(x => hex(x)) }
}
type Grant = ReturnType<typeof parseGrant>
function parseCommand(value: unknown) {
  const r = record(value, 'adoption', ['kind','action','workflowId','decisionId','operationId','documentRevision','questionRevision','optionKey','policyEpochId','policyRevision','challenge'])
  if (r.kind !== 'decisions' || r.action !== 'adopt') invalid('expected decisions adoption')
  return { kind: 'decisions' as const, action: 'adopt' as const, workflowId: id(r.workflowId,'workflowId'), decisionId: id(r.decisionId,'decisionId'),
    operationId: id(r.operationId,'operationId'), documentRevision: revision(r.documentRevision,'documentRevision'), questionRevision: revision(r.questionRevision,'questionRevision'),
    optionKey: id(r.optionKey,'optionKey'), policyEpochId: id(r.policyEpochId,'policyEpochId'), policyRevision: revision(r.policyRevision,'policyRevision'), challenge: hex(r.challenge, 32) }
}
type Command = ReturnType<typeof parseCommand>
function parseReceipt(value: unknown) {
  const r = record(value, 'adoption receipt', ['command','actorSessionId','policy','binding','documentHash','proposalHash','adoptedAt'])
  const command = parseCommand(r.command), policy = parseOwnerDecisionPolicyEpoch(r.policy), adoptedAt = revision(r.adoptedAt,'adoptedAt')
  if (command.policyEpochId !== policy.epochId || command.policyRevision !== policy.policyRevision || command.questionRevision !== 1
    || adoptedAt < policy.enabledAt || policy.expiresAt !== null && adoptedAt >= policy.expiresAt) invalid('inconsistent adoption')
  return { command, actorSessionId: id(r.actorSessionId,'actor'), policy, binding: hex(r.binding), documentHash: hex(r.documentHash), proposalHash: hex(r.proposalHash), adoptedAt }
}
type Receipt = ReturnType<typeof parseReceipt>
function parseState(value: unknown) {
  const r = record(value, 'recommendation proofs', ['schemaVersion','revision','instance','grants','receipts'])
  const receipts = array(r.receipts, 'receipts').map(parseReceipt), instance = parseRecommendationInstance(r.instance)
  if (new Set(receipts.map(x => x.command.operationId)).size !== receipts.length || receipts.some(x => x.actorSessionId !== instance.ownerSessionId)) invalid('inconsistent receipts')
  if (r.schemaVersion !== 1) invalid('unsupported receipt version')
  const grants = array(r.grants,'grants').map(parseGrant)
  if (new Set(grants.map(g => g.workflowId)).size !== grants.length) invalid('duplicate grant')
  return freeze({ schemaVersion: 1 as const, revision: revision(r.revision,'revision'), instance, grants, receipts })
}
export type DocumentReceiptState = ReturnType<typeof parseState>
export const parseDocumentReceiptState = immutableDocumentParser(parseState)
type Store = VersionedStorage<DocumentReceiptState>
function owner(input: DocumentRecommendationInput) {
  const instance = parseRecommendationInstance(input.instance)
  if (input.actorSessionId !== instance.ownerSessionId) throw new ControlsError('access-denied','owner only')
  return instance
}
async function load(store: Store, input: DocumentRecommendationInput) {
  const instance = owner(input), raw = await store.read()
  if (raw === undefined) return parseState({ schemaVersion: 1, revision: 0, instance, grants: [], receipts: [] })
  const state = parseDocumentReceiptState(raw)
  if (digest(state.instance) !== digest(instance)) throw new ControlsError('association-conflict','recommendation owner changed')
  return state
}
function active(input: DocumentRecommendationInput, now: number) {
  if (!input.policy) return null
  const state = parseOwnerDecisionPolicyState(input.policy)
  return evaluateOwnerDecisionPolicy(state, true, now).status === 'active' && state.epoch?.policyRevision === state.revision ? state.epoch : null
}
async function commit(store: Store, state: DocumentReceiptState, input: DocumentRecommendationInput) {
  const next = parseState({ ...state, revision: increment(state.revision) })
  // Last synchronous check before submitting CAS. The native log and plugin store do not share a transaction.
  if (!input.userInput?.current()) return conflict()
  if (!await store.compareAndSwap(state.revision, next)) conflict()
}
// A nonce is good for one immediately following edition, not for a later edit.
// Keep only identity and exact proposal fingerprints, never a copy of the questions.
function advance(input: DocumentRecommendationInput, source: Source, epoch: string, old?: Grant): Grant {
  const { workflowId, revision: version, hash } = source
  if (source.status !== 'current' || version === null || hash === null) return conflict()
  const binding = digest([input.view.configuration, source.source, workflowId])
  if (old?.binding === binding && (version < old.version || version === old.version && old.hash !== hash)) return conflict()
  const same = old && old.binding === binding && old.epoch === epoch
  if (same && version === old.version) return old
  const seen = new Set(old?.seen), eligible: string[] = []
  for (const row of input.view.rows) {
    if (row.workflowId !== workflowId) continue
    const key = digest(row.decisionId)
    if (same && version === old.version + 1 && !seen.has(key) && row.challenge === old.challenge && row.recommendedEligible) eligible.push(proof(row))
    seen.add(key)
  }
  return { workflowId, binding, epoch, version, hash, challenge: randomBytes(16).toString('hex'), seen: [...seen], eligible }
}
const proof = (row: Row) => digest([row.decisionId, row.revision, row.proposal.hash, row.challenge, row.value.options, row.value.recommendation])
export async function documentRecommendation(store: Store, input: DocumentRecommendationInput) {
  const state = await load(store, input), policy = active(input, (input.now ?? Date.now)())
  if (!policy || !input.userInput?.current()) return []
  const grants = [...state.grants], offers = []
  for (const source of input.view.sources) {
    if (source.status !== 'current' || source.hash === null || source.revision === null) continue
    const i = grants.findIndex(g => g.workflowId === source.workflowId)
    const grant = advance(input, source, digest([policy, input.userInput.stamp]), grants[i])
    grants[i < 0 ? grants.length : i] = grant
    offers.push({ workflowId: grant.workflowId, challenge: grant.challenge, policyEpochId: policy.epochId, policyRevision: policy.policyRevision })
  }
  if (grants.some((g, i) => g !== state.grants[i])) await commit(store, { ...state, grants }, input)
  return offers
}

function candidate(state: DocumentReceiptState, input: DocumentRecommendationInput, command: Command) {
  if (digest(owner(input)) !== digest(state.instance)) return conflict()
  const adoptedAt = (input.now ?? Date.now)(), policy = active(input, adoptedAt)
  if (!policy || policy.epochId !== command.policyEpochId || policy.policyRevision !== command.policyRevision) return conflict()
  const source = input.view.sources.find(s => s.workflowId === command.workflowId)
  const old = state.grants.find(g => g.workflowId === command.workflowId)
  if (!old || !source || source.revision !== command.documentRevision) return conflict()
  if (!input.userInput?.current()) return conflict()
  const grant = advance(input, source, digest([policy, input.userInput.stamp]), old)
  const rows = input.view.rows.filter(r => r.workflowId === command.workflowId && r.decisionId === command.decisionId)
  const row = rows[0]
  if (!row || rows.length !== 1 || row.source !== source.source || row.revision !== 1 || row.revision !== command.questionRevision
    || !row.recommendedEligible || row.challenge !== command.challenge || row.personalConfirmation || !grant.eligible.includes(proof(row))) return conflict()
  const { value } = row
  if (value.status !== 'proposed' || !value.pending || value.addressee?.kind !== 'user' || value.recommendation !== command.optionKey
    || value.options?.filter(o => o.key === command.optionKey).length !== 1
    || value.options.some(o => o.key !== command.optionKey && o.label === command.optionKey)) return conflict()
  const receipt = { command, actorSessionId: input.actorSessionId, policy, binding: grant.binding, documentHash: grant.hash, proposalHash: row.proposal.hash, adoptedAt }
  return { grant, receipt, fingerprint: digest([grant.binding, grant.hash, proof(row), policy]) }
}
function result(receipt: Receipt, replayed: boolean) {
  const { operationId, workflowId, decisionId, questionRevision, documentRevision, optionKey, policyEpochId, policyRevision } = receipt.command
  return freeze({ status: 'adopted' as const, replayed, receipt: { operationId, workflowId, decisionId, questionRevision, documentRevision, optionKey, policyEpochId, policyRevision,
    adoptedAt: receipt.adoptedAt, documentHash: receipt.documentHash, proposalHash: receipt.proposalHash } })
}

/** Runtime serializes operator saves and reauthorizes the complete current source at recheck.
 * Never infer a human answer from chat text; the writer checks outstanding messages first. */
export async function adoptDocumentRecommendation(store: Store, input: DocumentRecommendationInput & { recheck: () => Promise<DocumentRecommendationInput> }, value: unknown) {
  const command = parseCommand(value), state = await load(store, input)
  const previous = state.receipts.find(r => r.command.operationId === command.operationId)
  if (previous) {
    if (digest(previous.command) !== digest(command)) throw new ControlsError('operation-conflict','adoption operation reused')
    if (!input.view.sources.some(s => s.workflowId === command.workflowId && s.status === 'current'
      && digest([input.view.configuration, s.source, s.workflowId]) === previous.binding)) return conflict()
    return result(previous, true)
  }
  if (state.receipts.some(r => r.command.workflowId === command.workflowId && r.command.decisionId === command.decisionId)) return conflict()
  const before = candidate(state, input, command)
  const fresh = await input.recheck()
  const { receipt, grant, fingerprint } = candidate(state, fresh, command)
  if (before.fingerprint !== fingerprint) return conflict()
  await commit(store, { ...state, grants: state.grants.map(g => g.workflowId === grant.workflowId ? grant : g), receipts: [...state.receipts, receipt] }, fresh)
  return result(receipt, false)
}
