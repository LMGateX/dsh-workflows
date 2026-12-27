import { AsyncLocalStorage } from 'node:async_hooks';
import { mappedPage, openDeliveryMap } from './controls/delivery-map.js';
import { isAbsolute, normalize } from 'node:path';
import { deliveryHandles, deliveryMemberRef, deliveryRoster } from './controls/delivery-runtime.js';
import { versionedStorageProof } from './controls/versioned-storage.js';
import { createHash, randomUUID } from 'node:crypto';
import { WorkspaceControls } from './controls/index.js';
import { SessionInstruments } from './controls/instruments.js';
import { OwnerDecisionPolicyStore, ownerDecisionPolicyTableName, parseOwnerDecisionPolicyDocument } from './controls/owner-decision-policy.js';
import { evaluateOwnerDecisionPolicy, modelRecommendationOutcome, parseOwnerDecisionPolicySaveRequest } from './controls/recommendation-contract.js';
import { modelBackendDiagnostic, modelDiagnosticCode, modelObservationDiagnostic, modelSource, sourceKey, sourceVersion } from './model-tools.js';
import { isRecordQueryKind, RecordRequestError } from './model-tool-contract.js';
import { SessionWindows, parseWindowDocument } from './controls/windows.js';
import { InstrumentConsumption } from './controls/consumption.js';
import { createResourceModule, ResourceError, parseResourceDocument } from './controls/resources.js';
import { concreteGitAdapter, probeWorktree } from './controls/git-worktrees.js';
import { INITIAL_RUNTIME_DOCUMENT, parseRuntimeDocument } from './controls/runtime-state.js';
import { applyNativeExecutionEvent, latestNativeExecutions, nativeChildrenForObservation, projectNativeExecution } from './controls/native-executions.js';
import { parseHostJson, parseResourceAction, parseSessionSummaryRequest, SUMMARY_RESPONSE_LIMIT, parseInputProgress, TEAM_DELIVERY_ROW_LIMIT } from './controls/remote-contract.js';
import { array, ControlsError, freeze, id, increment, isPreCommitRejection, record, revision, memoized } from './controls/validation.js';
import { RefreshGate } from './controls/refresh-gate.js';
import { waitForAbort } from './controls/read-wait.js';
import { fullCollaboration, recordTool, resolvePolicy } from './controls/policy.js';
import { createWorktreeBindings, parseWorktreeBindingsDocument } from './controls/worktree-bindings.js';
import { createWorktreeObservations, parseWorktreeObservationsDocument } from './controls/worktree-observations.js';
import { SessionHistory, parseHistoryDocument } from './controls/history.js';
function canonical(value) { return value === null || typeof value !== 'object' ? JSON.stringify(value) : Array.isArray(value) ? '[' + value.map(canonical).join(',') + ']' : '{' + Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]) => JSON.stringify(key) + ':' + canonical(entry)).join(',') + '}'; }
/** Reconcile only independently rebuilt Runtime values. Shared immutable records
 * need no traversal; a wide or unfamiliar branch is conservatively a new value. */
function sameObservedBody(previous, current) {
    let budget = 4096;
    const equal = (a, b, depth) => {
        if (--budget < 0 || depth > 128)
            return false;
        if (Object.is(a, b))
            return true;
        if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object')
            return false;
        if (Array.isArray(a) || Array.isArray(b)) {
            if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || a.length > budget)
                return false;
            const left = array(a, 'previous observation'), right = array(b, 'current observation');
            return left.every((value, index) => equal(value, right[index], depth + 1));
        }
        const left = record(a, 'previous observation'), right = record(b, 'current observation');
        const keys = Object.keys(left);
        return keys.length === Object.keys(right).length && keys.every(key => Object.hasOwn(right, key) && equal(left[key], right[key], depth + 1));
    };
    try {
        return equal(previous, current, 0);
    }
    catch {
        return false;
    }
}
function parseDelegationJournal(input) {
    const d = record(input, 'delegation journal', ['revision', 'rows']);
    return freeze({ revision: revision(d.revision, 'delegation revision'), rows: array(d.rows, 'delegations').map(value => { const r = record(value, 'delegation', ['operationId', 'parentSessionId', 'fingerprint', 'childId', 'result']); return { operationId: id(r.operationId, 'operationId'), parentSessionId: id(r.parentSessionId, 'parent'), fingerprint: id(r.fingerprint, 'fingerprint'), childId: id(r.childId, 'childId'), result: r.result === null ? null : parseHostJson(r.result) }; }) });
}
/** A rejected write may have committed; an explicit non-commit is stronger evidence. */
function storageUncertain(error) {
    return error !== null && typeof error === 'object' && error.code === 'storage-uncertain' && !storageNotCommitted(error);
}
function storageNotCommitted(error) {
    return error !== null && typeof error === 'object' && error.committed === false;
}
/** Normalize only a rejection from the submitted CAS. A false result is not uncertainty. */
async function delegationCAS(write) {
    try {
        return await write();
    }
    catch (error) {
        if (storageNotCommitted(error) || storageUncertain(error))
            throw error;
        throw new ControlsError('storage-uncertain', 'delegation write acknowledgement unavailable: ' + String(error));
    }
}
/** Current verifiable binding. Only an accepted creation with a confirmed actual header is
 * confirmed; an explicit rejection is unconfirmed; pending/accepted-unknown rows stay unknown. */
function delegationBinding(row) {
    if (row === undefined)
        return 'unknown';
    if (row.value.acceptance === 'accepted' && row.value.outcome === 'confirmed')
        return 'confirmed';
    if (row.value.acceptance === 'rejected')
        return 'unconfirmed';
    return 'unknown';
}
/** Current assignment for the same child and the exact requested workflow/ticket scope. */
function delegationAssignment(row, instanceId, workflowId, ticketIds) {
    if (row === undefined)
        return 'unknown';
    return row.instrumentInstanceId === instanceId && row.workflowId === workflowId
        && row.ticketIds.length === ticketIds.length && ticketIds.every(ticket => row.ticketIds.includes(ticket)) ? 'granted' : 'failed';
}
function parseSourceCleanupJournal(value) {
    const d = record(value, 'source cleanup journal', ['revision', 'rows']);
    const rows = array(d.rows, 'cleanup rows').map((value) => {
        const r = record(value, 'cleanup receipt', ['operationId', 'fingerprint', 'historyIds', 'derivedDone', 'result', 'tracksDerived', 'derivedCount']);
        const historyIds = array(r.historyIds, 'history ids').map(value => id(value, 'historyId'));
        const derivedCount = r.derivedCount === undefined ? undefined : revision(r.derivedCount, 'confirmed derived count');
        if (typeof r.derivedDone !== 'boolean' || (r.tracksDerived !== undefined && r.tracksDerived !== true) ||
            (derivedCount !== undefined && (!r.derivedDone || derivedCount > historyIds.length)) || (r.tracksDerived === true && r.derivedDone && derivedCount === undefined))
            throw new ControlsError('invalid-state', 'invalid cleanup acknowledgement');
        return { operationId: id(r.operationId, 'operationId'), fingerprint: id(r.fingerprint, 'fingerprint'), historyIds, derivedDone: r.derivedDone, result: r.result === null ? null : parseHostJson(r.result),
            ...(r.tracksDerived === true ? { tracksDerived: true } : {}), ...(derivedCount === undefined ? {} : { derivedCount }) };
    });
    if (new Set(rows.map(row => row.operationId)).size !== rows.length)
        throw new ControlsError('invalid-state', 'duplicate cleanup identity');
    return freeze({ revision: revision(d.revision, 'cleanup revision'), rows });
}
function sourceCleanupCount(action, domain, receipt) {
    if (action === 'compact-source')
        return 0; // The source operation is lossless, even if its receipt was lost.
    const count = domain === 'windows' ? (Array.isArray(receipt.purgedOperationIds) ? receipt.purgedOperationIds.length : undefined) : receipt.removedVersions;
    return typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 ? count : null;
}
function deletionEvidence(count, confirmed = 0) { return count === null ? (confirmed > 0 ? true : null) : count > 0; }
const NATIVE_TOOLS = new Set(['subagent', 'subagent_fork', 'send_message']);
const PLUGIN_HEALTH_SCOPES = new Set(['records', 'windows', 'resources', 'worktree-bindings', 'worktree-observations', 'native-executions', 'notifications', 'history']);
/** An error observation names the native event, not the provider's arbitrary code/message. */
function modelNativeStop(stop) {
    if (stop.outcome !== 'error')
        return stop;
    const observed = stop.observed.startsWith('turn/end:') ? 'turn/end: error' : stop.observed.startsWith('subagent/end:') ? 'subagent/end: error' : 'error';
    const safe = modelBackendDiagnostic(stop);
    return safe.observed === observed ? safe : { ...safe, observed };
}
function denied(message) { throw new ControlsError('access-denied', message); }
/** This admission read failed before any write; keep the source unknown without inventing
 * an unacknowledged runtime mutation in the consumption durability frontier. */
class LocalHandleReadUnavailable extends ControlsError {
    constructor() { super('storage-uncertain', 'local task handles unavailable; no referenced admission was granted'); }
}
function callerFor(principalId, sessionId, operator) {
    return { kind: principalId === operator ? 'user' : 'agent', principalId, sessionId: principalId === operator ? null : sessionId };
}
/** One-host operation ordering, not a multi-process or cross-domain transaction. */
class OrderedEffects {
    #tail = Promise.resolve();
    run(effect) {
        const result = this.#tail.then(effect);
        this.#tail = result.catch(() => undefined);
        return result;
    }
    read(signal, effect) {
        // The caller can leave the wait, but the FIFO tail stays bound to the actual
        // operation. Only proven pure waits inside effect may cooperatively unwind it.
        signal.throwIfAborted();
        const actual = this.run(async () => { signal.throwIfAborted(); return effect(); });
        return waitForAbort(signal, () => actual);
    }
    async drain() { await this.#tail; }
}
/** Rendered text block of a durable tool result, parsed back to JSON; null when it is not one. */
function contentValue(content) {
    if (!Array.isArray(content))
        return null;
    for (const block of content) {
        if (block === null || typeof block !== 'object')
            continue;
        const value = block;
        if (value.type !== 'text' || typeof value.text !== 'string')
            continue;
        try {
            return JSON.parse(value.text);
        }
        catch {
            return null;
        }
    }
    return null;
}
export function isWorktreeCreationTool(name) {
    return name === 'create_worktree' || name === 'enter_worktree';
}
function worktreeCreationFromValue(name, value) {
    if (value === null || typeof value !== 'object' || Array.isArray(value))
        return null;
    const { path, branch, baseCommit, repositoryRoot, created } = value;
    // Newer hosts also return successful entry into an existing checkout. Only a
    // positive creation discriminator establishes the effect; the old tool always created.
    if (name === 'enter_worktree' && created !== true)
        return null;
    if (typeof path !== 'string' || typeof branch !== 'string' || typeof baseCommit !== 'string' || typeof repositoryRoot !== 'string')
        return null;
    return { path, branch, baseCommit, repositoryRoot };
}
/** Durable native tool/call+tool/result pairs and PTC sub-dispatches of one session.
 * Skip failures and unrecognized results; Host-only worktree events carry no tool call identity. */
function scanObservedCreations(events, creatorSessionId) {
    const calls = new Map(), creations = [];
    for (const event of events) {
        if (event.data === null || typeof event.data !== 'object')
            continue;
        const data = event.data;
        if (event.type === 'tool/call' && isWorktreeCreationTool(data.name) && typeof data.callId === 'string') {
            calls.set(data.callId, { name: data.name, turn: typeof data.turn === 'number' ? data.turn : null, step: typeof data.step === 'number' ? data.step : null });
        }
        else if (event.type === 'tool/result' && data.error === undefined && data.message !== null && typeof data.message === 'object') {
            const message = data.message;
            if (typeof message.toolCallId !== 'string' || message.isError === true)
                continue;
            const call = calls.get(message.toolCallId);
            if (call === undefined)
                continue;
            const parsed = worktreeCreationFromValue(call.name, contentValue(message.content));
            if (parsed)
                creations.push({ creatorSessionId, callId: message.toolCallId, rootCallId: message.toolCallId, turn: call.turn, step: call.step, ...parsed });
        }
        else if (event.type === 'tool/ptc-dispatch' && isWorktreeCreationTool(data.name) && typeof data.subCallId === 'string') {
            const successful = data.isError === false || (data.name === 'create_worktree' && data.isError === undefined);
            if (!successful || data.error !== undefined)
                continue;
            const parsed = worktreeCreationFromValue(data.name, contentValue(data.content));
            if (parsed)
                creations.push({ creatorSessionId, callId: data.subCallId, rootCallId: typeof data.rootCallId === 'string' ? data.rootCallId : data.subCallId, turn: null, step: null, ...parsed });
        }
    }
    return creations;
}
const isCollaborating = (policy) => policy.collaborationEnabled;
export async function createRuntime(ports, options = {}) {
    const runtimeId = id(options.runtimeId ?? randomUUID(), 'runtimeId'), queue = new OrderedEffects(), now = options.now ?? Date.now;
    // Only model read methods may re-enter an active read permit. Mutation/capture queues stay unchanged.
    const modelReadContext = new AsyncLocalStorage();
    const modelReadOrder = (signal, effect) => modelReadContext.getStore()?.open === true ? effect() : queue.read(signal, effect);
    const reconciliationMs = 2_000, project = new RefreshGate(reconciliationMs), modelEpoch = new RefreshGate(0);
    // Polls revalidate the source. Keep the original observation (including its original time)
    // when only sampling timestamps changed; never reuse a cut across a revision or coverage change.
    function observedContent(snapshot) {
        if (!snapshot.deliveryMap)
            return snapshot;
        const { windowReadAt: _time, deliveryMap, ...rest } = snapshot;
        return { ...rest, deliveryMap: { ...deliveryMap, sources: deliveryMap.sources.map(({ readAt: _read, ...source }) => source) } };
    }
    const sameSources = (a, b) => a.length === b.length && a.every((proof, i) => proof === b[i]);
    const projectionCache = new Map();
    const observedProjections = new Map();
    const verifiedCurrentCuts = new WeakMap();
    const preparedCuts = new Map();
    const attachCurrentCut = (value, cut) => {
        if (cut !== undefined)
            verifiedCurrentCuts.set(value, cut);
        return value;
    };
    // Weak numeric identities never retain borrowed Agent/Session graphs in a cache entry.
    const liveIdentities = new WeakMap();
    let nextLiveIdentity = 0;
    const liveIdentity = (value) => { let token = liveIdentities.get(value); if (token === undefined) {
        token = ++nextLiveIdentity;
        liveIdentities.set(value, token);
    } return token; };
    const staticHeaderKeys = ['version', 'createdAt', 'cwd', 'isSeeded'];
    const immutableLiveHeaders = new WeakSet();
    const captureStaticLiveHeader = (header) => {
        if (immutableLiveHeaders.has(header))
            return header;
        // A top-level freeze is not enough: accessor-backed or inherited values can change.
        if (Object.isFrozen(header) && staticHeaderKeys.every(key => {
            const field = Object.getOwnPropertyDescriptor(header, key);
            if (field === undefined || !('value' in field))
                return false;
            const kind = typeof field.value;
            return kind === 'undefined' || kind === 'string' || kind === 'number' || kind === 'boolean';
        })) {
            immutableLiveHeaders.add(header);
            return header;
        }
        return { version: header.version, createdAt: header.createdAt, cwd: header.cwd, isSeeded: header.isSeeded };
    };
    const captureLiveCut = (owner) => {
        // Enumerate even on a hot read: ownership can change without lifecycle events.
        // Copy mutable fields at A/B, including for dependencies the body may discover later.
        // Only this temporary cut borrows object identities; it never rereads their mutable fields.
        const live = new Map();
        const rows = new Map();
        let reusable = true;
        for (const agent of ports.liveAgents()) {
            const session = agent.session, header = session.header, sid = String(agent.id), headerId = header.id;
            if (rows.has(sid) || String(headerId) !== sid)
                reusable = false;
            live.set(sid, agent);
            rows.set(sid, { agent, session, sessionId: session.id, headerId, parent: header.parentSession, origin: header.origin, status: agent.status, header: captureStaticLiveHeader(header) });
        }
        // The counter and projection sample the same live object index only within this checkpoint.
        const countState = ports.nativeSubagentCountState?.(owner, live);
        const foreign = countState?.foreignSessionIds;
        const related = new Set([owner]);
        for (const [sid, row] of rows) {
            if (sid === owner || row.origin !== 'subagent')
                continue;
            const seen = new Set();
            let cursor = sid;
            const unresolved = () => { if (!foreign?.has(sid))
                reusable = false; };
            while (cursor !== undefined) {
                if (cursor === owner) {
                    related.add(sid);
                    for (const id of seen)
                        related.add(id);
                    break;
                }
                if (seen.has(cursor) || seen.size >= 64) {
                    unresolved();
                    break;
                }
                seen.add(cursor);
                const current = rows.get(cursor);
                if (current === undefined) {
                    unresolved();
                    break;
                }
                // A root/fork is an independent identity, not an unknown missing parent.
                if (current.origin !== 'subagent')
                    break;
                if (current.parent === undefined) {
                    unresolved();
                    break;
                }
                cursor = current.parent;
            }
        }
        // Stored native membership may outlive a live parent-chain change. Its compact IDs,
        // not that chain or the stored revision alone, prove which live objects can affect S.
        const members = countState?.memberSessionIds === undefined ? null : [...countState.memberSessionIds].sort();
        if (members === null)
            reusable = false;
        // Mirror only the counter's prospective live membership: native children of the owner
        // or a stored member, transitively. Ordinary forks are not new membership bridges.
        const prospective = new Set([owner, ...(members ?? [])]);
        for (let pass = 0; pass < 64; pass++) {
            let grew = false;
            for (const [sid, row] of rows) {
                if (row.origin !== 'subagent' || prospective.has(sid) || row.parent === undefined || !prospective.has(row.parent))
                    continue;
                prospective.add(sid);
                grew = true;
            }
            if (!grew)
                break;
        }
        for (const sid of prospective) {
            related.add(sid);
            if (sid === owner)
                continue;
            // Native depth follows all live parents, including independent root/fork identities.
            // Keep their fields/absence in A as well; no membership reclassification occurs here.
            const seen = new Set([sid]);
            let cursor = rows.get(sid)?.parent;
            while (cursor !== undefined) {
                related.add(cursor);
                if (cursor === owner)
                    break;
                if (seen.has(cursor) || seen.size >= 64) {
                    reusable = false;
                    break;
                }
                seen.add(cursor);
                const parent = rows.get(cursor);
                if (parent === undefined) {
                    reusable = false;
                    break;
                }
                cursor = parent.parent;
            }
        }
        const countRevision = ports.nativeSubagentCountRevision?.(owner) ?? 0;
        const runningSessionIds = countState?.runningSessionIds?.slice().sort();
        const countToken = countState === undefined ? null : [countState.revision, countState.known, countState.reason, countState.available, members, countState.liveMembershipToken ?? null, runningSessionIds ?? null];
        const capabilities = Object.entries(ports.capabilities).map(([key, value]) => [key, value]);
        const rowToken = (sid) => {
            const row = rows.get(sid);
            if (row === undefined)
                return null;
            const h = row.header;
            return row.token ??= [sid, liveIdentity(row.agent), liveIdentity(row.session), row.sessionId, row.headerId, h.version, h.createdAt, h.cwd, h.isSeeded, row.origin, row.parent, row.status];
        };
        const token = (dependencies) => sourceVersion([countRevision, countToken, capabilities,
            [...new Set([...related, ...dependencies, ...(reusable ? [] : [...rows.keys()].filter(sid => !foreign?.has(sid)))])].sort().map(sid => [sid, rowToken(sid)])]);
        return { reusable, token, rows, countKnown: countState?.known === true, runningSessionIds };
    };
    // Decision-only model context has no native execution or membership dependencies.
    const captureModelLiveCut = (owner, decisionOnly = false) => decisionOnly ? { token: () => 'decisions' } : captureLiveCut(owner);
    /** Start from the count-source roster, not recent execution rows or a set of the same size.
     * Each counted member needs a verifiable, effective assignment before proving a negative. */
    const effectiveLiveTicket = (owner, instanceId, assignments, cut, childId) => {
        const assignment = assignments.get(childId);
        if (assignment === undefined)
            return undefined;
        const ticketIds = new Set(assignment.ticketIds), seen = new Set();
        let cursor = childId;
        while (cursor !== owner) {
            const live = cut.rows.get(cursor), grant = assignments.get(cursor);
            if (seen.has(cursor) || seen.size >= 64 || live?.origin !== 'subagent' || live.parent === undefined || live.headerId !== cursor || live.sessionId !== cursor
                || grant?.instrumentInstanceId !== instanceId || grant.parentSessionId !== live.parent || grant.workflowId !== assignment.workflowId)
                return undefined;
            seen.add(cursor);
            if (cursor !== childId) {
                const allowed = new Set(grant.ticketIds);
                for (const ticket of ticketIds)
                    if (!allowed.has(ticket))
                        ticketIds.delete(ticket);
            }
            cursor = live.parent;
        }
        return { workflowId: assignment.workflowId, ticketIds };
    };
    const teamTicketKey = (row) => canonical([row.workflowId, row.localTicketId]);
    const linkMatches = (link, instance) => link.instrumentInstanceId === instance.instrumentInstanceId && link.rootSessionId === instance.ownerSessionId;
    const linkHeld = (link, leases) => leases.get(teamTicketKey(link))?.generation === link.generation;
    const teamVersion = (team) => team?.board?.proof ?? team?.token;
    const currentTeamReport = (link, board, task) => {
        const report = link.report;
        return task.status === 'in_progress' && report?.authorSessionId === task.ownerId && report.taskRevision === task.revision && report.modeEpoch === board.modeEpoch ? report : undefined;
    };
    const teamDeliveryAtCut = (team, instance, doc, tickets, cut, detail) => {
        if (team.summary.role !== 'lead' || ports.teamRole === undefined)
            return undefined;
        const { board } = team, root = instance.ownerSessionId;
        const held = new Map((tickets ?? []).filter(row => row.held).map(row => [teamTicketKey(row), row]));
        const links = new Map((doc?.teamLinks ?? []).filter(link => linkMatches(link, instance) && linkHeld(link, held)).map(link => [teamTicketKey(link), link]));
        const known = board !== undefined && tickets !== undefined && doc !== undefined;
        const owners = new Set(), owned = new Map();
        if (board)
            for (const task of board.tasks.values())
                if (task.status === 'in_progress' && task.ownerId !== null && task.ownerId !== root)
                    owned.set(task.ownerId, (owned.get(task.ownerId) ?? 0) + 1);
        const nativeFacts = new Map(doc?.nativeExecutions.filter(row => row.instrumentInstanceId === instance.instrumentInstanceId).map(row => [row.sessionId, row]) ?? []);
        const assignments = new Map((doc?.assignments ?? []).map(row => [row.sessionId, row]));
        const helpers = new Map(), unattributed = new Set();
        let complete = cut.countKnown && cut.runningSessionIds !== undefined;
        if (known && links.size > 0)
            for (const sid of cut.runningSessionIds ?? []) {
                const role = ports.teamRole(sid, root);
                if (role === 'direct')
                    continue;
                if (cut.rows.get(sid)?.status !== 'running' || role !== 'helper') {
                    complete = false;
                    continue;
                }
                const ancestors = new Set();
                let cursor = cut.rows.get(sid)?.parent;
                while (cursor !== undefined && cursor !== root && !ancestors.has(cursor)) {
                    ancestors.add(cursor);
                    cursor = cut.rows.get(cursor)?.parent;
                }
                if (cursor !== root) {
                    complete = false;
                    continue;
                }
                // A complete roster need not carry a unique assignment for every running helper.
                const lane = effectiveLiveTicket(root, instance.instrumentInstanceId, assignments, cut, sid);
                if (lane?.workflowId == null || lane.ticketIds.size !== 1) {
                    for (const id of ancestors)
                        unattributed.add(id);
                    continue;
                }
                const key = teamTicketKey({ workflowId: lane.workflowId, localTicketId: [...lane.ticketIds][0] });
                const prior = helpers.get(key) ?? new Set();
                for (const id of ancestors)
                    prior.add(id);
                helpers.set(key, prior);
            }
        let ownerCoverage = known;
        const rows = [...held.entries()].map(([key, lease]) => {
            const link = links.get(key), task = link === undefined ? undefined : board?.tasks.get(link.taskId);
            const row = { workflowId: lease.workflowId, localTicketId: lease.localTicketId, generation: lease.generation, taskId: link?.taskId ?? null, ownerId: null, report: null };
            if (!known)
                return { ...row, activity: 'unknown' };
            if (link === undefined)
                return { ...row, activity: 'unlinked' };
            if (task === undefined || task.status === 'deleted' || task.revision === null) {
                ownerCoverage = false;
                return { ...row, activity: 'unknown' };
            }
            if (task.status === 'completed')
                return { ...row, activity: 'native-completed' };
            if (task.status === 'pending')
                return { ...row, activity: task.ready === true ? 'ready' : task.ready === false ? 'blocked' : 'unknown' };
            const ownerId = task.ownerId;
            if (ownerId === null || ownerId === root)
                return { ...row, activity: 'assigned-unconfirmed' };
            const live = cut.rows.get(ownerId), observed = nativeFacts.get(ownerId);
            const report = currentTeamReport(link, board, task);
            const actual = live === undefined ? undefined : ports.teamRole?.(ownerId, root);
            const proven = actual === 'direct' || live === undefined && (observed?.parentSessionId === root || report !== undefined);
            if (!proven) {
                ownerCoverage = false;
                return { ...row, activity: 'assigned-unconfirmed' };
            }
            owners.add(ownerId);
            // Positive observations survive a partial roster; an idle assignee alone cannot rule out a running helper.
            const inactive = live?.status === 'idle' || live === undefined && (observed?.state === 'ended' || observed?.state === 'disposed');
            const activity = live?.status === 'running' && owned.get(ownerId) === 1 ? 'owner-running'
                : helpers.get(key)?.has(ownerId) ? 'helper-running'
                    : !inactive ? 'assigned-unconfirmed'
                        : complete && !unattributed.has(ownerId) ? 'no-visible-run' : 'unknown';
            return { ...row, ownerId, activity, report: report === undefined ? null : { authorSessionId: report.authorSessionId, value: report.value } };
        });
        const needsReview = (row) => row.activity === 'unknown' || row.activity === 'unlinked' || row.activity === 'assigned-unconfirmed' && row.report === null
            || row.activity === 'no-visible-run' && (row.report === null || row.report.value.state === 'progress');
        const count = (test) => known ? rows.filter(test).length : null;
        const counts = { owners: ownerCoverage ? owners.size : null, review: count(needsReview), waiting: count(row => row.report?.value.state === 'waiting'), candidates: count(row => row.report?.value.state === 'candidate') };
        if (!detail)
            return counts;
        rows.sort((a, b) => Number(needsReview(b) || b.report?.value.state === 'candidate') - Number(needsReview(a) || a.report?.value.state === 'candidate') || teamTicketKey(a).localeCompare(teamTicketKey(b)));
        return { ...counts, rows: rows.slice(0, TEAM_DELIVERY_ROW_LIMIT), omitted: Math.max(0, rows.length - TEAM_DELIVERY_ROW_LIMIT) };
    };
    const ticketCloseoutAtCut = (owner, instanceId, runtime, windows, cut, usage, teamLead = false) => {
        const held = windows.tickets.filter(row => row.held);
        if (held.length === 0)
            return [];
        const assignments = new Map(runtime.assignments.map(row => [row.sessionId, row]));
        const key = (workflowId, localTicketId) => JSON.stringify([workflowId, localTicketId]);
        const running = new Set(), pending = new Map();
        const memberIds = cut.runningSessionIds, counted = new Set(memberIds);
        // The actual S cut may independently attest zero even on adapters without roster support.
        const zero = usage?.countKnown === true && usage.used === 0;
        let complete = zero || memberIds !== undefined && cut.countKnown && (usage === undefined || usage.countKnown && usage.used === counted.size);
        const effectiveAssignment = (childId) => effectiveLiveTicket(owner, instanceId, assignments, cut, childId);
        const bindingsByLease = new Map(), bindingsByChild = new Map();
        for (const binding of runtime.bindings) {
            if (binding.instrumentInstanceId !== instanceId || binding.released)
                continue;
            bindingsByLease.set(binding.leaseId, bindingsByLease.has(binding.leaseId) ? null : binding);
            bindingsByChild.set(binding.sessionId, bindingsByChild.has(binding.sessionId) ? null : binding);
        }
        const leases = new Map(windows.executions.map(row => [row.leaseId, row]));
        const exactLane = (binding, lease) => {
            if (binding == null || lease === undefined || binding.runtimeId !== runtimeId || lease.runtimeId !== runtimeId || lease.state === 'released' || lease.state === 'unknown'
                || binding.instrumentInstanceId !== lease.instrumentInstanceId || binding.executionId !== lease.executionId || binding.generation !== lease.generation || binding.leaseId !== lease.leaseId
                || bindingsByLease.get(binding.leaseId) !== binding || bindingsByChild.get(binding.sessionId) !== binding)
                return undefined;
            const live = cut.rows.get(binding.sessionId);
            if (live === undefined || live.parent !== binding.parentSessionId)
                return undefined;
            const attached = exactExecutions.get(live.agent), execution = attached?.execution;
            if (execution === undefined || disposedExecutions.has(live.agent) || execution.released || attached?.incarnation !== execution.incarnation
                || execution.token.leaseId !== lease.leaseId || execution.token.generation !== lease.generation || execution.token.executionId !== lease.executionId
                || execution.token.instrumentInstanceId !== lease.instrumentInstanceId || execution.workflowId !== lease.workflowId || execution.localTicketId !== lease.localTicketId)
                return undefined;
            const current = effectiveAssignment(binding.sessionId);
            const dispatched = execution.dispatchedTicketIds ?? (lease.localTicketId !== null ? [lease.localTicketId] : lease.workflowId === null ? [] : undefined);
            // A new grant does not move an already-dispatched action to a different ticket. Likewise,
            // a release/reacquire changes the T generation, not the verified task handle itself.
            return current !== undefined && current.workflowId === lease.workflowId && dispatched !== undefined && dispatched.length === current.ticketIds.size
                && dispatched.every(ticket => current.ticketIds.has(ticket)) ? current : undefined;
        };
        if (!zero)
            for (const childId of counted) {
                const child = cut.rows.get(childId), binding = bindingsByChild.get(childId);
                const managed = binding !== undefined || child !== undefined && exactExecutions.has(child.agent);
                const lane = managed ? exactLane(binding, binding == null ? undefined : leases.get(binding.leaseId)) : effectiveAssignment(childId);
                if (child?.status !== 'running' || lane === undefined || lane.workflowId === null || lane.ticketIds.size === 0) {
                    complete = false;
                    continue;
                }
                if (teamLead && lane.ticketIds.size !== 1)
                    continue; // Multi-ticket activity cannot establish a run for a specific Team ticket.
                for (const ticketId of lane.ticketIds)
                    running.add(key(lane.workflowId, ticketId));
            }
        // Keep counts to exact known managed dispatches. Native inbox pending is not covered.
        // A prior runtime cannot prove a current pending dispatch; an uncertain current one is not zero.
        let managedPendingUnknown = false;
        for (const lease of windows.executions) {
            if (lease.runtimeId !== runtimeId || !['reserved', 'accepted', 'scheduled', 'unknown'].includes(lease.state))
                continue;
            const binding = bindingsByLease.get(lease.leaseId), lane = exactLane(binding, lease);
            if (binding == null || lane === undefined) {
                managedPendingUnknown = true;
                continue;
            }
            if (counted.has(binding.sessionId))
                continue;
            if (cut.rows.get(binding.sessionId)?.status !== 'idle') {
                managedPendingUnknown = true;
                continue;
            }
            if (lane.workflowId === null)
                continue;
            for (const ticketId of lane.ticketIds) {
                const handle = key(lane.workflowId, ticketId);
                pending.set(handle, (pending.get(handle) ?? 0) + 1);
            }
        }
        return held.map(({ workflowId, localTicketId, generation }) => {
            const lane = key(workflowId, localTicketId);
            // A native Team assignment is not a plugin ticket link. Neither does
            // idle S refute an outstanding candidate, decision or assigned whole ticket.
            return { workflowId, localTicketId, generation, runningCoverage: running.has(lane) ? 'running' : complete && !teamLead ? 'none' : 'unknown', pendingDispatches: managedPendingUnknown ? null : pending.get(lane) ?? 0 };
        });
    };
    const touchState = (instanceId) => { project.touch(instanceId); modelEpoch.touch(instanceId); };
    const pendingState = new Map();
    const stateWriting = (instance) => pendingState.has(undefined) || pendingState.has(instance);
    const holdState = (instance) => {
        pendingState.set(instance, (pendingState.get(instance) ?? 0) + 1);
        return () => {
            const count = pendingState.get(instance);
            if (count === 1)
                pendingState.delete(instance);
            else
                pendingState.set(instance, count - 1);
        };
    };
    const stateWrite = (instance, modelOnly = false) => {
        const touch = () => modelOnly ? modelEpoch.touch(instance) : touchState(instance);
        const release = holdState(instance);
        touch();
        return () => { release(); touch(); };
    };
    const associationAdmission = new AsyncLocalStorage();
    const controls = new WorkspaceControls({
        read: () => ports.controlsStorage.read(),
        async compareAndSwap(expected, next) {
            const admission = associationAdmission.getStore();
            if (admission !== undefined) {
                const association = next.associations.find(row => row.sessionId === admission.sessionId);
                const instance = next.instances.find(row => row.instrumentInstanceId === association?.instrumentInstanceId);
                if (!instance || !await allowsCollaboration(admission.sessionId, instance.controlWorkspaceId, admission.signal))
                    throw new ControlsError('feature-disabled', 'collaboration is unavailable for this session');
            }
            return ports.controlsStorage.compareAndSwap(expected, next);
        },
    }, ports.authority);
    const storage = await ports.openRuntimeStorage(parseRuntimeDocument);
    const nativeDispatch = new AsyncLocalStorage();
    const delegateAssignmentWrite = new AsyncLocalStorage();
    const cachedSessions = new Map(), nativeWindows = new Map();
    const observationFailures = new Map(), unattributedObservationFailures = new Map();
    // Replay log reads may recover independently, unlike an unconfirmed observation write.
    const observationReplayReadFailures = new Map();
    // Trusted launch configuration, not a cwd capability inference: the Host tells the runtime
    // whether the optional delegate tool was actually registered.
    let delegateRegistered = false;
    const exactExecutions = new WeakMap(), disposedExecutions = new WeakSet();
    const initialized = new Set(), readmitted = new Set();
    // A continuable child is disposed between runs and re-created when it is woken, so the same child
    // session can run several times under one dispatch. Managed executions are therefore indexed by child
    // session as well: a wake re-admits the lane into the running window instead of reading as unmanaged.
    const managedExecutions = new Map();
    const attachExecution = (agent, execution) => {
        const incarnation = {};
        execution.incarnation = incarnation;
        exactExecutions.set(agent, { execution, incarnation });
        managedExecutions.set(agent.id, execution);
    };
    const worktreeStores = new Map();
    const worktreeStorageFor = (owner) => { const store = worktreeStores.get(owner); if (!store)
        throw new ControlsError('invalid-state', 'worktree storage unopened'); return store; };
    const worktrees = createWorktreeBindings(worktreeStorageFor);
    const delegationConfirmation = createWorktreeBindings(owner => {
        const store = worktreeStorageFor(owner);
        return { read: () => store.read(), compareAndSwap: (revision, next) => delegationCAS(() => store.compareAndSwap(revision, next)) };
    });
    const openWorktrees = async (view) => { const owner = view.instance.ownerSessionId; if (!worktreeStores.has(owner))
        worktreeStores.set(owner, await ports.openUnitStorage('worktrees_' + createHash('sha256').update(view.instance.instrumentInstanceId).digest('hex').slice(0, 48), parseWorktreeBindingsDocument)); return worktrees; };
    const observationStores = new Map();
    const observations = createWorktreeObservations(owner => { const store = observationStores.get(owner); if (!store)
        throw new ControlsError('invalid-state', 'worktree observation storage unopened'); return store; });
    const openObservations = async (view) => { const owner = view.instance.ownerSessionId; if (!observationStores.has(owner))
        observationStores.set(owner, await ports.openUnitStorage('worktree_observations_' + createHash('sha256').update(view.instance.instrumentInstanceId).digest('hex').slice(0, 40), parseWorktreeObservationsDocument)); return observations; };
    const historyStores = new Map();
    const openedHistoryStores = new WeakMap();
    const historyProof = (instance) => {
        const opening = historyStores.get(instance);
        return versionedStorageProof(opening === undefined ? undefined : openedHistoryStores.get(opening));
    };
    const sourceProof = (instance, permission, decisionOnly = false) => {
        if (decisionOnly)
            return ports.consumptionStorageProof?.(instance.instrumentInstanceId, false, instance.controlWorkspaceId, true) ?? [undefined];
        const coordinator = permission.kind === 'coordinator', key = instance.instrumentInstanceId, owner = instance.ownerSessionId;
        const shared = ports.consumptionStorageProof?.(key, coordinator, instance.controlWorkspaceId) ?? [undefined];
        // Runtime rows share one document. Its only writer advances the affected owners'
        // epochs; the shared document's current health still has to be proved separately.
        return [...shared, versionedStorageProof(storage, true), ...(coordinator ? [versionedStorageProof(worktreeStores.get(owner)), versionedStorageProof(observationStores.get(owner))] : [])];
    };
    const historyFor = async (view, issueCommit) => {
        const key = view.instance.instrumentInstanceId;
        let store = historyStores.get(key);
        if (!store) {
            const opening = ports.openUnitStorage('history_' + createHash('sha256').update(key).digest('hex').slice(0, 56), parseHistoryDocument).catch(error => {
                // A failed open is not a durable handle: retaining its rejected promise prevents
                // every later capture retry, even though its source mark correctly stayed behind.
                if (historyStores.get(key) === opening)
                    historyStores.delete(key);
                throw error;
            });
            store = opening;
            historyStores.set(key, store);
        }
        const opened = await store;
        openedHistoryStores.set(store, opened);
        return new SessionHistory(view.instance, issueCommit === undefined ? opened : {
            read: () => opened.read(),
            compareAndSwap: (expected, next) => issueCommit(() => opened.compareAndSwap(expected, next)),
        });
    };
    const capturePreparedHistory = async (history, view, observations, signal, losslessHostJson) => {
        const verifyPrepared = () => requireCapturePolicy(view, signal);
        const parsing = losslessHostJson === undefined ? {} : { losslessHostJson };
        if (signal === undefined) {
            await verifyPrepared();
            return history.capture(observations, parsing);
        }
        return history.capture(observations, { ...parsing, signal, verifyPrepared });
    };
    const historyFailures = new Map();
    const modelMutationOutcomes = new WeakMap();
    const captureMarks = new Map();
    const marksFor = (key) => { let marks = captureMarks.get(key); if (marks === undefined) {
        marks = { business: new Map(), windows: null, worktrees: null, runtime: null, configuration: null, resources: null };
        captureMarks.set(key, marks);
    } return marks; };
    const storedRevision = (raw) => { if (raw === null || typeof raw !== 'object')
        return null; const value = raw.revision; return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null; };
    // Per-session successful marks are bounded to 64 compact tokens per instance. A scope
    // change replaces that session's token, rather than accumulating arbitrary grant strings.
    // This is capture bookkeeping only; current identity and permission are checked first.
    const businessCaptureVersion = (records) => createHash('sha256').update(canonical([records.revision, records.businessRevision, records.scope])).digest('hex');
    const captureBusiness = async (view, records, signal, issueCommit) => {
        signal?.throwIfAborted();
        if (!records)
            return;
        await requireCapturePolicy(view, signal);
        const marks = marksFor(view.instance.instrumentInstanceId);
        const version = (view.policy.decisionOnly ? 'decision:' : '') + businessCaptureVersion(records), consumer = view.association.sessionId;
        if (marks.business.get(consumer) === version)
            return;
        const observations = [];
        for (const [kind, rows] of [['workflow', records.workflows], ['ticket', records.tickets], ['task-reference', records.taskReferences], ['decision', records.decisions]]) {
            for (const row of rows) {
                const recordId = kind === 'workflow' ? row.workflowId : JSON.stringify([row.workflowId, 'localTicketId' in row ? row.localTicketId : 'decisionId' in row ? row.decisionId : null]);
                for (const h of row.history)
                    observations.push({ kind, recordId, recordKey: recordId, version: h.revision, snapshot: { ...h.value, references: h.references, ...(h.policySelection === undefined ? {} : { policySelection: h.policySelection }) }, source: { kind: 'authored', domain: 'instruments', author: h.author, recordedAt: h.recordedAt, coverage: 'recorded-history' }, ...(kind === 'decision' ? { flags: { done: !('pending' in h.value && h.value.pending === true) && !('awaitingImplementation' in h.value && h.value.awaitingImplementation === true) } } : {}) });
            }
        }
        if (observations.length > 0) {
            const history = await historyFor(view, issueCommit).catch(error => { signal?.throwIfAborted(); throw error; });
            await capturePreparedHistory(history, view, observations, signal, true);
        }
        marks.business.delete(consumer);
        marks.business.set(consumer, version);
        while (marks.business.size > 64)
            marks.business.delete(marks.business.keys().next().value);
    };
    // History capture is a side effect of reading the projection, not a change of it: the
    // fingerprint is computed after the capture, so invalidating here would rebuild on every
    // read and never converge. Only real document mutations touch the gate.
    const captureSafely = async (view, effect, signal) => { try {
        await effect();
        historyFailures.delete(view.instance.instrumentInstanceId);
        return { status: 'recorded', diagnostic: null };
    }
    catch (error) {
        if (signal?.aborted && error === signal.reason)
            throw error;
        const diagnostic = String(error).slice(0, 1024);
        historyFailures.set(view.instance.instrumentInstanceId, diagnostic);
        return { status: 'failed', diagnostic };
    } };
    const captureCurrent = async (view, items, signal, issueCommit) => {
        signal?.throwIfAborted();
        if (items.length === 0)
            return true;
        await requireCapturePolicy(view, signal);
        const history = await historyFor(view, issueCommit).catch(error => { signal?.throwIfAborted(); throw error; });
        signal?.throwIfAborted();
        const store = await historyStores.get(view.instance.instrumentInstanceId);
        signal?.throwIfAborted();
        const readPrior = () => store.read();
        const raw = await (signal === undefined ? readPrior() : waitForAbort(signal, readPrior));
        signal?.throwIfAborted();
        const prior = raw === undefined ? [] : memoized(raw, parseHistoryDocument).rows;
        // One latest-row index per call: the previous linear filter per item made a capture with
        // many rows and many items quadratic.
        const latest = new Map();
        for (const row of prior)
            latest.set(row.kind + '\u0000' + row.recordId + '\u0000' + row.sourceDomain, row);
        const observations = [];
        for (const item of items) {
            const snapshot = parseHostJson(item.snapshot), last = latest.get(item.kind + '\u0000' + item.recordId + '\u0000' + item.domain);
            if (last && (last.purged && item.version <= last.version || !last.purged && canonical(last.snapshot) === canonical(snapshot)))
                continue;
            observations.push({ kind: item.kind, recordId: item.recordId, recordKey: item.recordId, version: item.version, snapshot, source: { kind: last ? 'program' : 'snapshot', domain: item.domain, author: item.author ? parseHostJson(item.author) : null, recordedAt: null, coverage: last ? 'recorded-history' : 'snapshot-only' } });
        }
        signal?.throwIfAborted();
        await capturePreparedHistory(history, view, observations, signal);
        return true;
    };
    const captureRuntime = async (view, doc, signal, issueCommit) => {
        signal?.throwIfAborted();
        const owner = view.instance.instrumentInstanceId, marks = marksFor(owner);
        if (marks.runtime === doc.revision)
            return;
        const captured = await captureCurrent(view, [...doc.assignments.filter(row => row.instrumentInstanceId === owner).map(row => ({ kind: 'assignment', recordId: row.sessionId, version: doc.revision, snapshot: row, domain: 'runtime' })),
            ...doc.bindings.filter(row => row.instrumentInstanceId === owner).map(row => ({ kind: 'execution-binding', recordId: JSON.stringify([row.executionId, row.generation]), version: doc.revision, snapshot: row, domain: 'runtime' })),
            ...doc.notifications.filter(row => row.instrumentInstanceId === owner).map(row => ({ kind: 'notification', recordId: row.notificationId, version: doc.revision, snapshot: row, domain: 'runtime' })),
            ...doc.nativeExecutions.filter(row => row.instrumentInstanceId === owner).map(row => ({ kind: 'native-execution', recordId: row.executionId, version: doc.revision, snapshot: row, domain: 'runtime' }))], signal, issueCommit);
        if (captured)
            marks.runtime = doc.revision;
    };
    const readCaptureSource = async (fallback, source, read, signal) => {
        signal?.throwIfAborted();
        try {
            if (signal === undefined || source === undefined)
                return await read(fallback);
            const access = source();
            // Keep lazy initialization on the effects queue. After a successful open,
            // check cancellation before starting any read on the now-proven adapter.
            const opened = 'opened' in access ? access.opened : await access.opening;
            signal.throwIfAborted();
            return await waitForAbort(signal, () => read(opened));
        }
        catch (error) {
            signal?.throwIfAborted();
            throw error;
        }
    };
    const windowCaptureRevisions = new Map();
    const captureOthers = async (view, caller, signal, issueCommit) => {
        signal?.throwIfAborted();
        // Raw operation journals are read only after the actual owner scope has been proved.
        await requireCapturePolicy(view, signal);
        if ((await scope(caller.principalId, view.association.sessionId, view, signal)).kind !== 'coordinator')
            return;
        signal?.throwIfAborted();
        const key = view.instance.instrumentInstanceId, marks = marksFor(key), observations = [];
        let capturedThrough = windowCaptureRevisions.get(key) ?? 0, windowRevision = null;
        const raw = await readCaptureSource(ports.windowStorage, ports.captureWindowStorage?.bind(ports), store => store.read(key), signal);
        signal?.throwIfAborted();
        if (raw === undefined)
            windowRevision = 0;
        else {
            const stored = storedRevision(raw);
            if (stored === null || marks.windows !== stored) {
                const doc = parseWindowDocument(raw);
                if (doc.instrumentInstanceId !== key || doc.ownerSessionId !== view.instance.ownerSessionId)
                    denied('window history owner mismatch');
                // Only operations newer than the last captured revision are rebuilt every projection pass;
                // the journal grows with every program observation and is otherwise walked in full.
                const ops = (doc.schemaVersion === 2 ? [...doc.retainedOperations, ...doc.operations].sort((a, b) => a.revision - b.revision) : doc.operations).filter(op => op.revision > capturedThrough);
                if (ops.length > 0)
                    capturedThrough = Math.max(capturedThrough, ops[ops.length - 1].revision);
                for (const op of ops) {
                    const payload = record(JSON.parse(op.fingerprint), 'window source payload'), kind = op.kind === 'ticket' ? 'ticket-window' : op.kind === 'knowledge' ? 'runtime-knowledge' : 'execution', recordId = op.kind === 'ticket' ? JSON.stringify([payload.workflowId, payload.localTicketId]) : op.kind === 'knowledge' ? key : JSON.stringify([payload.executionId, op.generation]);
                    observations.push({ kind, recordId, recordKey: op.operationId, version: op.revision, snapshot: parseHostJson({ operation: op, payload }), source: { kind: 'program', domain: 'windows', author: op.caller === null ? null : parseHostJson({ principalId: op.caller }), recordedAt: null, coverage: 'recorded-history' } });
                }
                windowRevision = stored;
            }
        }
        const registryModule = await openWorktrees(view).catch(error => { signal?.throwIfAborted(); throw error; });
        signal?.throwIfAborted();
        // The opener may initialize storage; only the query on the opened handle is a pure read.
        const queryRegistry = () => registryModule.query(view.instance, signal);
        const registry = await (signal === undefined ? queryRegistry() : waitForAbort(signal, queryRegistry));
        signal?.throwIfAborted();
        const worktreeRevision = registry.revision, worktreePending = marks.worktrees !== worktreeRevision;
        if (worktreePending)
            for (const row of registry.rows) {
                for (const h of row.history)
                    observations.push({ kind: 'worktree', recordId: row.bindingId, recordKey: h.operationId, version: h.revision, snapshot: parseHostJson(h.value), source: { kind: h.source === 'program' ? 'program' : 'authored', domain: 'worktree-bindings', author: parseHostJson(h.author), recordedAt: h.recordedAt, coverage: 'recorded-history' }, flags: { cleanedWorktree: h.value.business.state === 'cleaned' } });
            }
        if (observations.length > 0) {
            const history = await historyFor(view, issueCommit).catch(error => { signal?.throwIfAborted(); throw error; });
            await capturePreparedHistory(history, view, observations, signal);
        }
        if (windowRevision !== null)
            marks.windows = windowRevision;
        if (worktreePending)
            marks.worktrees = worktreeRevision;
        windowCaptureRevisions.set(key, capturedThrough);
        signal?.throwIfAborted();
        const runtime = await load(signal);
        signal?.throwIfAborted();
        await captureRuntime(view, runtime, signal, issueCommit);
        signal?.throwIfAborted();
        if (marks.configuration !== savedPolicy.revision) {
            await captureCurrent(view, [{ kind: 'configuration', recordId: view.instance.controlWorkspaceId, version: savedPolicy.revision, snapshot: savedPolicy, domain: 'controls' }], signal, issueCommit);
            marks.configuration = savedPolicy.revision;
        }
        signal?.throwIfAborted();
        const resourceRaw = await readCaptureSource(ports.resourceStorage, ports.captureResourceStorage?.bind(ports), store => store.read(), signal);
        signal?.throwIfAborted();
        if (resourceRaw === undefined)
            marks.resources = 0;
        else {
            const doc = record(resourceRaw, 'resource history document'), resourceRevision = revision(doc.revision, 'resource revision');
            if (marks.resources !== resourceRevision) {
                await captureCurrent(view, array(doc.resources, 'resources').map(value => record(value, 'resource')).filter(row => row.ownerInstanceId === key).map(row => ({ kind: 'resource', recordId: id(row.resourceId, 'resourceId'), version: resourceRevision, snapshot: row, domain: 'resources' })), signal, issueCommit);
                marks.resources = resourceRevision;
            }
        }
    };
    const notificationLifetime = new AbortController();
    let closing = false;
    // Invalidates a prepared message during the Host hand-off when assignment writes start.
    const snapshotAuthority = new RefreshGate(0);
    const authorityWrites = new Map();
    const authorityWriting = (instanceId) => authorityWrites.has(undefined) || authorityWrites.has(instanceId);
    const writeSnapshotAuthority = async (instances, effect) => {
        for (const instance of instances) {
            snapshotAuthority.touch(instance);
            authorityWrites.set(instance, (authorityWrites.get(instance) ?? 0) + 1);
        }
        try {
            return await effect();
        }
        finally {
            for (const instance of instances) {
                snapshotAuthority.touch(instance);
                const active = authorityWrites.get(instance);
                if (active === 1)
                    authorityWrites.delete(instance);
                else
                    authorityWrites.set(instance, active - 1);
            }
        }
    };
    let savedPolicy = await controls.readPolicy(ports.operatorPrincipal);
    let transitioning = null;
    const mayRequireWindows = (policy) => policy.extensionEnabled && (policy.defaults.windows?.enabled === true || Object.values(policy.workspaceOverrides).some(patch => patch.windows?.enabled === true));
    // Only the live Host may establish policy eligibility. Omitted ports are older core fixtures;
    // a mounted port reporting missing, failed or misattributed policy must never use cached policy.
    const readSessionPolicy = async (sessionId, signal) => {
        signal?.throwIfAborted();
        try {
            const policy = await ports.readSessionPolicy?.(sessionId, signal);
            signal?.throwIfAborted();
            return policy;
        }
        catch {
            signal?.throwIfAborted();
            return undefined;
        }
    };
    const allowsCollaboration = async (sessionId, workspaceId, signal, management = false) => {
        if (closing)
            return false;
        if (ports.readSessionPolicy === undefined)
            return true;
        const policy = await readSessionPolicy(sessionId, signal);
        return !closing && policy !== undefined && (workspaceId === undefined || policy.controlWorkspaceId === workspaceId) && (management ? fullCollaboration(policy) : isCollaborating(policy));
    };
    const allowsView = (view, sessionId = view.association.sessionId, signal) => allowsCollaboration(sessionId, view.instance.controlWorkspaceId, signal);
    const decisionOwner = (view, sessionId) => sessionId === view.instance.ownerSessionId && view.association.parentSessionId === null;
    const readTeamAt = (view, sessionId = view.association.sessionId, board) => view.policy.decisionOnly ? undefined : ports.teamState?.(sessionId, view.instance.ownerSessionId, board);
    const teamModelAllowed = (view, sessionId = view.association.sessionId) => {
        if (view.policy.decisionOnly)
            return decisionOwner(view, sessionId);
        const role = readTeamAt(view, sessionId)?.summary.role;
        return role === undefined || role === 'lead';
    };
    const managingView = (view, sessionId = view.association.sessionId, signal) => !view.policy.decisionOnly && allowsCollaboration(sessionId, view.instance.controlWorkspaceId, signal, true);
    const requireManagement = (view) => { if (view.policy.decisionOnly)
        throw new ControlsError('feature-disabled', 'full collaboration is unavailable for this session'); };
    const requireManagementTool = (view, caller, tool) => {
        const current = policyView(view);
        requireManagement(current);
        if (caller.kind === 'agent' && current.policy.tools[tool] !== true)
            denied('tool no longer available in this workspace');
    };
    const requireCapturePolicy = async (view, signal) => {
        if (!await allowsView(view, view.association.sessionId, signal))
            throw new ControlsError('feature-disabled', 'History capture not performed: collaboration policy is unavailable');
        signal?.throwIfAborted();
    };
    const requireCollaboration = async (sessionId, signal) => {
        if (!await allowsCollaboration(sessionId, undefined, signal))
            throw new ControlsError('feature-disabled', 'collaboration is unavailable for this session');
    };
    const load = async (signal) => {
        // Runtime registration storage was opened before creating this facade.
        const read = () => storage.read();
        const raw = await (signal === undefined ? read() : waitForAbort(signal, read));
        signal?.throwIfAborted();
        return raw === undefined ? INITIAL_RUNTIME_DOCUMENT : memoized(raw, parseRuntimeDocument);
    };
    const update = async (change, eligible) => {
        for (let attempt = 0; attempt < 32; attempt++) {
            const old = await load(), candidate = await change(old);
            if (candidate === old)
                return old;
            const next = parseRuntimeDocument({ ...candidate, revision: increment(old.revision) });
            if (eligible !== undefined && !await eligible())
                return old;
            // Compute affected owners before the CAS, while change() still retains immutable
            // unchanged rows by identity. Notification-only background writes may not be tracked
            // by a tool, but a prepared body must never outlive such a relevant in-flight write.
            const before = new Set([...old.assignments, ...old.bindings, ...old.notifications, ...old.nativeExecutions, ...old.teamLinks ?? []]);
            const after = new Set([...candidate.assignments, ...candidate.bindings, ...candidate.notifications, ...candidate.nativeExecutions, ...candidate.teamLinks ?? []]);
            const owners = new Set([...before, ...after].filter(row => !before.has(row) || !after.has(row)).map(row => row.instrumentInstanceId));
            const settle = [...owners].map(owner => stateWrite(owner, true));
            let swapped;
            try {
                if (candidate.assignments !== old.assignments) {
                    const beforeAssignments = new Set(old.assignments), afterAssignments = new Set(candidate.assignments);
                    const affected = new Set([...beforeAssignments, ...afterAssignments].filter(row => !beforeAssignments.has(row) || !afterAssignments.has(row)).map(row => row.instrumentInstanceId));
                    const write = () => storage.compareAndSwap(old.revision, next);
                    swapped = await writeSnapshotAuthority(affected, () => delegateAssignmentWrite.getStore() === true ? delegationCAS(write) : write());
                }
                else
                    swapped = await storage.compareAndSwap(old.revision, next);
            }
            finally {
                for (const finish of settle)
                    finish();
            }
            if (swapped) {
                for (const owner of owners)
                    touchState(owner);
                // Capture only affected owner facts, never rebuild other owners merely because this
                // shared storage document acquired a new revision.
                const viewsByInstance = new Map();
                for (const view of cachedSessions.values())
                    if (!viewsByInstance.has(view.instance.instrumentInstanceId))
                        viewsByInstance.set(view.instance.instrumentInstanceId, view);
                let captureOutcome = null;
                for (const owner of owners) {
                    const view = viewsByInstance.get(owner);
                    if (view && await managingView(view, view.instance.ownerSessionId)) {
                        const outcome = await captureSafely(view, () => captureRuntime(view, next));
                        if (captureOutcome === null || outcome.status === 'failed')
                            captureOutcome = outcome;
                    }
                }
                if (captureOutcome !== null)
                    modelMutationOutcomes.set(next, { historyCapture: captureOutcome });
                return next;
            }
        }
        throw new ControlsError('concurrent-update', 'runtime association contention');
    };
    const check = async (caller, sessionId, signal, sessionEffect = true) => {
        if (closing)
            denied('instrument runtime is disposing');
        signal?.throwIfAborted();
        await ports.authorizeCaller(caller, sessionId, signal);
        signal?.throwIfAborted();
        if (sessionEffect && sessionId !== undefined && ports.readSessionPolicy !== undefined)
            await requireCollaboration(sessionId, signal);
    };
    const ensureSession = (principal, sessionId, signal) => ports.readSessionPolicy === undefined ? controls.ensureSession(principal, sessionId) : associationAdmission.run({ sessionId, ...(signal === undefined ? {} : { signal }) }, () => controls.ensureSession(principal, sessionId));
    const policyView = (read) => read.policy.configurationRevision < savedPolicy.revision ? { ...read, policy: resolvePolicy(savedPolicy, read.instance.controlWorkspaceId, read.policy.workspaceVerified) } : read;
    const coverageAssociationChanged = (sessionId, former, next) => {
        // Only an authenticated association can place an unattributed fault in an owner cut.
        if (former === next || !unattributedObservationFailures.has(sessionId) && nativeExecutionFailures.get(sessionId)?.owner !== null)
            return;
        if (former !== undefined)
            touchState(former);
        if (next !== undefined)
            touchState(next);
    };
    const rememberView = (sessionId, view) => {
        const formerInstance = cachedSessions.get(sessionId)?.instance.instrumentInstanceId;
        cachedSessions.set(sessionId, view);
        nativeWindows.set(sessionId, view.policy.extensionEnabled && view.policy.features.windows.requested);
        coverageAssociationChanged(sessionId, formerInstance, view.instance.instrumentInstanceId);
    };
    const identity = async (caller, sessionId, signal, register = true) => {
        const readIdentity = async () => {
            await check(caller, sessionId, signal);
            const read = register ? await ensureSession(caller.principalId, sessionId, signal) : await controls.readSession(caller.principalId, sessionId, signal);
            const view = policyView(read);
            if (view.policy.decisionOnly && !decisionOwner(view, sessionId))
                denied('decisions are managed in the owner session');
            if (ports.readSessionPolicy !== undefined && (!isCollaborating(view.policy) || !await allowsView(view, sessionId, signal)))
                throw new ControlsError('feature-disabled', 'collaboration is unavailable for this session');
            rememberView(sessionId, view);
            signal?.throwIfAborted();
            return view;
        };
        // Association creation and policy saves share the controls CAS. Serialize their admission;
        // read-only revalidation is also called by operations already holding the FIFO.
        return register && ports.readSessionPolicy !== undefined ? queue.run(readIdentity) : readIdentity();
    };
    /** Referenced admission requires a current local handle; native ticketless work stays unrestricted. */
    /** Registered (workflow, ticket) pairs; a ticket id is only meaningful inside its own workflow. */
    const registeredTickets = async (caller, sessionId) => {
        try {
            const read = await instruments.read(caller.principalId, sessionId);
            return new Set([...read.tickets, ...read.taskReferences].map(row => row.workflowId + '\u0000' + row.localTicketId));
        }
        catch {
            return null;
        }
    };
    /** Held T slots whose ticket already sits in a terminal status: the agent releases them, nothing else does. */
    function pendingReleaseFor(records, windows) {
        if (records === null || windows === null)
            return [];
        const terminal = new Map();
        for (const flow of records.workflows) {
            const axes = new Map();
            for (const axis of flow.value.axes) {
                const labels = new Map();
                for (const status of axis.statuses)
                    if (status.terminal === true)
                        labels.set(status.statusKey, status.label);
                if (labels.size > 0)
                    axes.set(axis.axisKey, labels);
            }
            if (axes.size > 0)
                terminal.set(flow.workflowId, axes);
        }
        if (terminal.size === 0)
            return [];
        const rows = [];
        const byTicket = new Map(records.tickets.map(ticket => [ticket.workflowId + '\u0000' + ticket.localTicketId, ticket]));
        for (const row of windows.tickets) {
            if (!row.held)
                continue;
            const axes = terminal.get(row.workflowId);
            if (axes === undefined)
                continue;
            const ticket = byTicket.get(row.workflowId + '\u0000' + row.localTicketId);
            if (ticket === undefined)
                continue;
            for (const [axisKey, keys] of Object.entries(ticket.value.statuses)) {
                const labels = axes.get(axisKey);
                if (labels === undefined)
                    continue;
                const status = keys.find(key => labels.has(key));
                if (status === undefined)
                    continue;
                rows.push({ workflowId: row.workflowId, localTicketId: row.localTicketId, generation: row.generation, label: labels.get(status) ?? null });
                break;
            }
        }
        return rows;
    }
    /**
     * Mechanical outcome text for the main-agent health row. 'unobservable' states the absence of a
     * readable turn/end (with its evidence pointer) and is never rendered as a cause.
     */
    const nativeOutcomeText = (stop) => {
        const where = 'session ' + stop.sessionId + (stop.turn === null ? '' : ' turn ' + stop.turn);
        const outcome = stop.outcome === 'unobservable'
            ? 'outcome unobservable (no readable turn/end' + (stop.evidence !== null && stop.evidence.seq !== null ? '; last observed seq ' + stop.evidence.seq : '') + ')'
            : stop.outcome === 'error' ? 'turn failed' + (stop.diagnostic === null ? '' : ' (' + stop.diagnostic + ')')
                : stop.outcome === 'interrupted' ? 'turn never ended normally (crash or forced stop)'
                    : stop.outcome === 'aborted' ? 'turn cancelled' + (stop.cancelCause === null ? ' (cancel cause unobservable)' : ' by ' + stop.cancelCause)
                        : 'ended with ' + stop.outcome;
        const lane = stop.lane == null || stop.lane.workflowId === null && stop.lane.localTicketId === null ? '' : ' (lane ' + String(stop.lane.workflowId ?? 'ticketless') + (stop.lane.localTicketId === null ? '' : '/' + stop.lane.localTicketId) + ')';
        return where + ' ' + outcome + lane;
    };
    /** Absent and explicit null both mean "no ticket"; a present value must still be a real id. */
    const optionalTicketId = (value, where) => {
        if (value === undefined || value === null)
            return null;
        try {
            return id(value, where);
        }
        catch {
            throw new ControlsError('invalid-input', where + ' must be a non-empty opaque id, or null when this work belongs to no ticket');
        }
    };
    const requireRegisteredTicket = async (caller, sessionId, workflowId, localTicketId) => {
        const known = await registeredTickets(caller, sessionId);
        if (known === null)
            throw new LocalHandleReadUnavailable();
        if (known.has(workflowId + '\u0000' + localTicketId))
            return;
        throw new ControlsError('invalid-input', 'task handle "' + localTicketId + '" is not registered in workflow "' + workflowId + '"; register a minimal workflows_record put-task-reference first, or omit workflowId for a ticketless research lane');
    };
    /** Raw grants are upper bounds, not independent owner overrides. Verify every real edge
     * on each read/CAS attempt; restoring a parent scope intentionally restores its raw grants. */
    const effectiveScope = async (doc, sessionId, view, signal) => {
        signal?.throwIfAborted();
        const chain = [], seen = new Set();
        let cursor = sessionId;
        while (cursor !== view.instance.ownerSessionId) {
            if (seen.has(cursor))
                denied('cyclic task delegation chain');
            seen.add(cursor);
            chain.push(cursor);
            const fact = await ports.authority.resolveSession(cursor, signal);
            signal?.throwIfAborted();
            if (fact?.kind !== 'managed-child')
                denied('task delegation parent chain unavailable');
            const row = doc.assignments.find(a => a.sessionId === cursor);
            if (row && (row.instrumentInstanceId !== view.instance.instrumentInstanceId || row.parentSessionId !== fact.parentSessionId))
                denied('task delegation parent or instance conflict');
            cursor = fact.parentSessionId;
        }
        let permission = { kind: 'coordinator' };
        for (const child of chain.reverse()) {
            const row = doc.assignments.find(a => a.sessionId === child);
            const workflowId = row?.workflowId ?? null, ticketIds = row?.ticketIds ?? [];
            permission = permission.kind === 'coordinator' ? { kind: 'assigned', workflowId, ticketIds }
                : permission.workflowId !== workflowId ? { kind: 'assigned', workflowId: null, ticketIds: [] }
                    : { kind: 'assigned', workflowId, ticketIds: ticketIds.filter(ticket => permission.kind === 'assigned' && permission.ticketIds.includes(ticket)) };
        }
        return permission;
    };
    const scope = async (principal, sessionId, view, signal) => {
        signal?.throwIfAborted();
        if (principal === ports.operatorPrincipal)
            return { kind: 'coordinator' };
        // The runtime store is already open. Let a cancelled scope lookup leave that pure read,
        // but keep verifying the actual source and effective delegation on every successful lookup.
        const current = await load(signal);
        signal?.throwIfAborted();
        return effectiveScope(current, sessionId, view, signal);
    };
    const authority = { async resolveAccess(principal, sessionId, instance, _access, signal) {
            const caller = callerFor(principal, sessionId, ports.operatorPrincipal);
            await check(caller, sessionId, signal);
            const view = await controls.readSession(principal, sessionId, signal);
            if (view.instance.instrumentInstanceId !== instance.instrumentInstanceId)
                denied('instrument authority identity mismatch');
            return { author: caller.kind === 'user' ? { kind: 'user', principalId: principal, sessionId: null } : { kind: 'agent', principalId: principal, sessionId }, scope: await scope(principal, sessionId, view, signal) };
        } };
    const ownerPolicies = new OwnerDecisionPolicyStore({
        storageFor: instance => ports.openUnitStorage(ownerDecisionPolicyTableName(instance.instrumentInstanceId), parseOwnerDecisionPolicyDocument),
        now,
        async authorizeOperator(author, instance) {
            if (author.kind !== 'user' || author.principalId !== ports.operatorPrincipal || author.sessionId !== null)
                denied('owner recommendation policy requires the authenticated operator');
            const view = await identity(author, instance.ownerSessionId, undefined, false);
            if (canonical(view.instance) !== canonical(instance))
                throw new ControlsError('association-conflict', 'owner policy instance changed');
        },
        async authorizeEnable(instance) {
            const view = await identity({ kind: 'user', principalId: ports.operatorPrincipal, sessionId: null }, instance.ownerSessionId, undefined, false);
            if (canonical(view.instance) !== canonical(instance))
                throw new ControlsError('association-conflict', 'owner policy instance changed');
            if (!recommendationConfigured(view))
                throw new ControlsError('feature-disabled', 'new recommendation authorization requires configured pending-decisions management');
        },
    });
    const recommendationConfigured = (view) => view.policy.extensionEnabled && view.policy.workspaceEnabled && view.policy.features.pendingDecisions.status === 'configured';
    const policySnapshot = (view, state) => freeze({ schemaVersion: 1, instance: view.instance, revision: state.revision, saved: { enabled: state.enabled, epoch: state.epoch }, effective: evaluateOwnerDecisionPolicy(state, recommendationConfigured(view), now()) });
    const readOwnerPolicy = async (view, signal) => {
        try {
            const state = await ownerPolicies.read(view.instance);
            signal?.throwIfAborted();
            const effective = evaluateOwnerDecisionPolicy(state, recommendationConfigured(view), now());
            return freeze({ revision: state.revision, ...effective, epochId: state.epoch?.epochId ?? null, expiresAt: state.epoch?.expiresAt ?? null, scope: 'new-decisions' });
        }
        catch {
            signal?.throwIfAborted();
            return freeze({ revision: null, status: 'unknown', epochId: null, expiresAt: null, scope: 'new-decisions', reason: 'policy-unavailable' });
        }
    };
    const requireOperator = async (caller, sessionId, signal) => {
        if (caller.kind !== 'user' || caller.principalId !== ports.operatorPrincipal || caller.sessionId !== null)
            denied('owner recommendation policy requires the authenticated operator');
        return identity(caller, id(sessionId, 'sessionId'), signal, false);
    };
    const instruments = new SessionInstruments(controls, ports.instrumentStorage, authority, now, ownerPolicies);
    let windowsProgram, consumptionProgram;
    // S is the host's live run status (live Agent.status over event-maintained membership); the ledger stays audit only.
    const windows = new SessionWindows(controls, ports.windowStorage, authority, { runtimeId, capability: 'cooperative', requireKnownRuntime: false,
        nativeActivity: (ownerSessionId, signal) => ports.nativeSubagentActivity(ownerSessionId, signal),
        bindProgram: port => { windowsProgram = port; } });
    const ownerCaller = { kind: 'user', principalId: ports.operatorPrincipal, sessionId: null };
    // Repeating an observation is not new evidence: every start/status/end edge of a native child
    // would otherwise append another durable window operation, and the next injected snapshot waits
    // for those commits. One stored unknown per runtime instance and reason is enough; a known
    // observation (or a new runtime id) re-arms the write.
    const knowledgeMemo = new Map();
    const knowledgeIsCurrent = (view, known, reason) => {
        const prior = knowledgeMemo.get(view.instance.instrumentInstanceId);
        return prior !== undefined && prior.runtimeId === runtimeId && prior.reason === (known ? null : reason ?? 'native-execution-facts-unavailable');
    };
    const markKnowledge = (view, known, reason) => {
        const key = view.instance.instrumentInstanceId, effective = known ? null : reason ?? 'native-execution-facts-unavailable';
        if (knowledgeIsCurrent(view, known, reason))
            return Promise.resolve({ appliedRevision: 0, replayed: true, ignored: false });
        return windowsProgram.reconcileKnowledge(ports.operatorPrincipal, view.instance.ownerSessionId, { operationId: randomUUID(), state: known ? 'known' : 'unknown', reason: effective }).then(result => { knowledgeMemo.set(key, { runtimeId, reason: effective }); return result; });
    };
    // A lease reports each execution state at most once while it stays in that state: repeated
    // running edges are the same audit fact and must not queue another window commit.
    const receiptStates = new Map();
    const sendReceipt = (token, state) => {
        if (state === 'running' && receiptStates.get(token.leaseId) === 'running')
            return Promise.resolve();
        receiptStates.set(token.leaseId, state);
        return windowsProgram.receipt({ ...token, operationId: randomUUID(), state }).catch(error => { if (receiptStates.get(token.leaseId) === state)
            receiptStates.delete(token.leaseId); throw error; });
    };
    const initialize = async (view) => {
        const key = view.instance.instrumentInstanceId;
        if (initialized.has(key) || !await managingView(view, view.instance.ownerSessionId))
            return;
        const actual = await ports.nativeActivity(view.instance.ownerSessionId);
        if (!await managingView(view, view.instance.ownerSessionId))
            return;
        // The host reports complete enumeration only when its catalog traversal had no
        // diagnostics; an unsupported or rejected listing stays explicitly unknown.
        await markKnowledge(view, actual.known, actual.reason);
        initialized.add(key);
    };
    /**
     * A hot reload or restart drops the in-memory dispatch map while the child keeps running. The
     * persisted bindings plus live-Agent facts re-admit exactly the lanes that are running now, so the
     * execution ledger keeps its audit rows; a lane that cannot be re-admitted stays visible as
     * unknown window facts instead. The projected S count never depends on this re-admission.
     */
    const readmitPersistedLanes = async (view) => {
        try {
            if (!(view.policy.extensionEnabled && view.policy.features.windows.requested) || !await managingView(view, view.instance.ownerSessionId))
                return;
            const owner = view.instance.ownerSessionId, document = await load();
            const rows = document.bindings.filter(row => row.instrumentInstanceId === view.instance.instrumentInstanceId && !row.released);
            if (rows.length === 0)
                return;
            const live = new Map(ports.liveAgents().filter(agent => agent.id !== owner && agent.session.header.origin === 'subagent' && agent.status === 'running').map(agent => [agent.id, agent]));
            if (live.size === 0)
                return;
            const coordinator = callerFor(ports.operatorPrincipal, owner, ports.operatorPrincipal);
            const current = await windows.read(coordinator.principalId, view.association.sessionId);
            const admitted = new Set(current.executions.filter(row => row.state === 'running' || row.state === 'accepted').map(row => row.executionId));
            const leases = new Map(current.executions.map(lease => [lease.leaseId, lease]));
            for (const row of rows) {
                const agent = live.get(row.sessionId);
                const lease = leases.get(row.leaseId);
                if (agent === undefined || agent.session.header.id !== row.sessionId || agent.session.header.parentSession !== row.parentSessionId || lease?.executionId !== row.executionId || lease.generation !== row.generation || admitted.has(row.executionId))
                    continue;
                try {
                    const token = { instrumentInstanceId: row.instrumentInstanceId, executionId: row.executionId, generation: row.generation, leaseId: row.leaseId };
                    const execution = { principalId: 'agent:' + row.parentSessionId, parentSessionId: row.parentSessionId, workspaceId: view.instance.controlWorkspaceId, workflowId: lease.workflowId, localTicketId: lease.localTicketId, token, released: false, incarnation: null };
                    await track(view.instance.instrumentInstanceId, async () => {
                        const eligible = async () => ports.liveAgent(row.sessionId) === agent && await managingView(view, row.sessionId) && ports.liveAgent(row.sessionId) === agent;
                        if (!await eligible())
                            return;
                        await sendReceipt(token, 'running');
                        if (!await eligible())
                            return;
                        attachExecution(agent, execution);
                        await update(old => ({ ...old, bindings: [...old.bindings.filter(binding => binding.sessionId !== agent.id), { ...token, sessionId: agent.id, parentSessionId: row.parentSessionId, runtimeId, released: false }] }), eligible);
                    });
                }
                catch { /* One lane that cannot be re-admitted stays an unknown window fact; it never fails the mount. */ }
            }
        }
        catch { /* Persistence or windows unavailable during mount: the ordinary read path reports unknown. */ }
    };
    const resourceModule = (caller, view, signal, resourceStorage = ports.resourceStorage) => {
        const getGit = () => concreteGitAdapter(ports.gitRunnerForSession(view.association.sessionId, signal));
        return createResourceModule({ storage: resourceStorage, lifecycle: ports.resourceLifecycle,
            authority: { async authorize(principal, access, resource) {
                    if (principal !== caller.principalId)
                        denied('resource caller mismatch');
                    await check(caller, view.association.sessionId, signal);
                    const readSignal = access === 'read' ? signal : undefined;
                    const current = await controls.readSession(principal, view.association.sessionId, readSignal), permission = await scope(principal, view.association.sessionId, current, readSignal);
                    if (resource && resource.ownerInstanceId !== current.instance.instrumentInstanceId)
                        denied('resource belongs to another owner');
                    if (permission.kind !== 'coordinator')
                        denied('legacy resource access requires actual owner coordinator');
                    if ((access === 'create' || access === 'borrow') && current.policy.features.binding.status !== 'configured')
                        throw new ControlsError('feature-disabled', 'new worktree resources require enabled binding intent');
                    if (access === 'retire' && current.policy.features.lifecycle.status !== 'configured')
                        throw new ControlsError('feature-disabled', 'physical retirement requires enabled lifecycle intent');
                    return { controlWorkspaceId: current.instance.controlWorkspaceId, instrumentInstanceId: current.instance.instrumentInstanceId, authorId: principal };
                } }, git: { planCreate: (spec, s) => getGit().planCreate(spec, s), create: (planned, s) => getGit().create(planned, s), borrow: (path, s) => getGit().borrow(path, s), inspect: (r, s) => { s?.throwIfAborted(); return getGit().inspect(r, s); }, retire: (r, d, s) => getGit().retire(r, d, s) } });
    };
    /** Small, current-only UI reads share the permission FIFO, not the full snapshot machinery.
     * Yield between members so a 32-session batch cannot monopolize the effect queue. */
    const summaries = async (caller, input, signal) => {
        const request = parseSessionSummaryRequest(input);
        await check(caller, undefined, signal);
        const rows = [];
        for (const selected of request.sessions) {
            let result;
            try {
                const readMember = () => queue.read(signal, async () => {
                    await check(caller, selected.sessionId, signal, false);
                    // List navigation authenticates an existing association without registering it.
                    const view = policyView(await controls.readSession(caller.principalId, selected.sessionId, signal));
                    const currentPolicy = async () => {
                        if (ports.readSessionPolicy === undefined)
                            return view.policy;
                        const latest = await readSessionPolicy(selected.sessionId, signal);
                        if (latest !== undefined && latest.controlWorkspaceId !== view.instance.controlWorkspaceId)
                            throw new ControlsError('association-conflict', 'summary policy workspace does not match the association');
                        return latest;
                    };
                    let p = await currentPolicy();
                    if (p === undefined)
                        return undefined;
                    let collaborationEnabled = isCollaborating(p) && (!p.decisionOnly || decisionOwner(view, selected.sessionId));
                    let records = null, sourceRevision = null, permission = null;
                    const health = [];
                    if (collaborationEnabled) {
                        try {
                            // Reuse only this member's checked initial identity, policy and scope.
                            const initialScope = await scope(caller.principalId, selected.sessionId, view, signal);
                            // Scope is independent of record storage health. Keep it in the
                            // version and recheck it even when current counts are unavailable.
                            permission = initialScope;
                            const author = caller.kind === 'user' ? { kind: 'user', principalId: caller.principalId, sessionId: null } : { kind: 'agent', principalId: caller.principalId, sessionId: selected.sessionId };
                            const current = await instruments.readSummaryAtCut(view.instance, { author, scope: initialScope }, signal);
                            sourceRevision = current.revision;
                            permission = current.scope;
                            records = { businessRevision: current.businessRevision, viewerRevision: current.viewerRevision, summary: current.summary };
                        }
                        catch (error) {
                            signal.throwIfAborted();
                            if (error instanceof ControlsError && ['access-denied', 'unknown-session', 'unknown-workspace', 'association-conflict'].includes(error.code))
                                throw error;
                            health.push({ scope: 'records', status: 'unknown', reason: 'records-unavailable' });
                        }
                    }
                    await check(caller, selected.sessionId, signal, false);
                    // Never stamp the old body's owner/scope onto a changed source, including when a
                    // known version was supplied. Retained lineage is checked again, not cached as access.
                    const after = policyView(await controls.readSession(caller.principalId, selected.sessionId, signal));
                    if (canonical([view.instance, view.association]) !== canonical([after.instance, after.association]))
                        throw new ControlsError('association-conflict', 'summary owner changed during read');
                    if (permission !== null && canonical(permission) !== canonical(await scope(caller.principalId, selected.sessionId, after, signal)))
                        throw new ControlsError('revision-conflict', 'summary scope changed during read');
                    if (collaborationEnabled) {
                        p = await currentPolicy();
                        if (p === undefined)
                            return undefined;
                        collaborationEnabled = isCollaborating(p) && (!p.decisionOnly || decisionOwner(view, selected.sessionId));
                        if (!collaborationEnabled) {
                            records = null;
                            sourceRevision = null;
                            permission = null;
                            health.length = 0;
                        }
                    }
                    signal.throwIfAborted();
                    const policy = { configurationRevision: p.configurationRevision, controlWorkspaceId: p.controlWorkspaceId, workspaceVerified: p.workspaceVerified, extensionEnabled: p.extensionEnabled, workspaceEnabled: p.workspaceEnabled, collaborationEnabled, ...(p.decisionOnly ? { decisionOnly: true } : {}), display: p.display };
                    // A hint is never an authorization shortcut. This cut includes the actual scope and
                    // mount/source/viewer identity even when its visible numeric count happens not to change.
                    // Only the version carries native assignment changes, not the task board.
                    const team = collaborationEnabled && !p.decisionOnly ? readTeamAt(after, selected.sessionId, 'compact') : undefined;
                    const inputDecisionVisible = collaborationEnabled && p.display.inputSummary && records !== null
                        && (p.decisionOnly ? decisionOwner(after, selected.sessionId) : !after.policy.decisionOnly && (team === undefined || team.summary.role === 'lead'));
                    const reader = { kind: caller.kind, principalId: caller.principalId, sessionId: caller.sessionId };
                    // Separate the authorized cache boundary from business churn. Never relax assignment fencing.
                    const inputProgressScope = inputDecisionVisible && permission?.kind === 'coordinator'
                        ? createHash('sha256').update(canonical([runtimeId, selected.sessionId, reader, after.instance, after.association, policy, permission,
                            snapshotAuthority.epoch(after.instance.instrumentInstanceId), team?.summary.role ?? null, team?.board?.modeEpoch ?? null])).digest('hex') : undefined;
                    const summary = freeze({ sessionId: selected.sessionId, caller: reader, instance: view.instance, policy, records, health, inputDecisionVisible,
                        ...(inputProgressScope === undefined ? {} : { inputProgressScope }) });
                    const version = createHash('sha256').update(canonical([runtimeId, after.documentRevision, sourceRevision, permission, summary, team?.token ?? null])).digest('hex');
                    return selected.version === version ? { sessionId: selected.sessionId, status: 'unchanged', version } : { sessionId: selected.sessionId, status: 'current', version, summary };
                });
                // Only missing policy proof retries; take a new FIFO turn and reauthorize with the same signal.
                result = await readMember() ?? await readMember() ?? { sessionId: selected.sessionId, status: 'unavailable', reason: 'summary-policy-unavailable' };
            }
            catch (error) {
                signal.throwIfAborted();
                result = { sessionId: selected.sessionId, status: 'unavailable', reason: error instanceof ControlsError ? error.code : 'summary-unavailable' };
            }
            const fallback = (sessionId) => ({ sessionId, status: 'unavailable', reason: 'summary-response-budget-exceeded' });
            const remaining = request.sessions.slice(rows.length + 1).map(row => fallback(row.sessionId));
            // Reserve room for an explicit result for every selected ID, including worst-case IDs.
            if (Buffer.byteLength(JSON.stringify({ rows: [...rows, result, ...remaining] })) > SUMMARY_RESPONSE_LIMIT)
                result = fallback(selected.sessionId);
            rows.push(result);
        }
        signal.throwIfAborted();
        return freeze({ rows });
    };
    // This route has its own authorization barriers and never enters snapshot(), history,
    // native replay, resource inspection or the model-consumption frontier.
    const teamActor = async (caller, signal, lead, registerMember = false) => {
        if (caller.kind !== 'agent' || caller.sessionId === null)
            denied('Team tools require the actual agent session');
        const sid = caller.sessionId, agent = ports.liveAgent(sid), session = agent?.session;
        if (agent === undefined)
            denied('Team tools require a live agent');
        // A member created while collaboration was off has no controls association.
        // Register only a verified direct member, outside the read/effect FIFO.
        if (registerMember) {
            const parent = session?.header.parentSession;
            if (!parent || ports.teamRole?.(sid, parent) !== 'direct')
                denied('Team reports require a direct member');
        }
        const view = await identity(caller, sid, signal, registerMember), { instance } = view;
        requireManagementTool(view, caller, 'team');
        if (view.policy.features.windows.status !== 'configured')
            denied('Team delivery requires the configured T window');
        const authorized = () => {
            const { policy } = policyView(view);
            return !signal.aborted && fullCollaboration(policy) && policy.tools.team && ports.liveAgent(sid) === agent && agent.session === session
                && ports.teamRole?.(sid, instance.ownerSessionId) === (lead ? 'lead' : 'direct');
        };
        if (!authorized())
            denied(lead ? 'Team link management requires the Lead' : 'Team reports require a direct member');
        const board = () => authorized() ? readTeamAt(view, instance.ownerSessionId, 'compact')?.board : undefined;
        const leases = async () => new Map((await windowsProgram.readTicketLeasesAtCut(view, signal)).filter(row => row.held).map(row => [teamTicketKey(row), row]));
        return { sid, agent: agent, session, view, board, leases, authorized };
    };
    // Bind even the first report to the mode seen by status without exposing the root log position.
    const teamModeToken = (link, board) => createHash('sha256').update(canonical([link.linkId, board.modeEpoch])).digest('hex');
    const teamStatusView = (link, board, task) => {
        const report = currentTeamReport(link, board, task);
        return { taskId: link.taskId, linkId: link.linkId, generation: link.generation, taskRevision: task.revision, modeToken: teamModeToken(link, board), reportRevision: report?.revision ?? 0, report: report?.value ?? null };
    };
    const currentOwnedTeamLink = (doc, instance, leases, board, sid, taskId) => {
        const link = doc.teamLinks?.find(row => linkMatches(row, instance) && row.taskId === taskId && linkHeld(row, leases)), task = board.tasks.get(taskId);
        if (link === undefined || task?.status !== 'in_progress' || task.revision === null || task.revision < 1 || task.ownerId !== sid)
            throw new ControlsError('access-denied', 'no current linked Team ticket owned by this member');
        return { link, task };
    };
    const teamAction = async (caller, request, signal) => {
        const lead = request.action === 'link' || request.action === 'unlink';
        const initial = await teamActor(caller, signal, lead, request.action === 'status');
        const effect = async () => {
            const actor = await teamActor(caller, signal, lead), instance = actor.view.instance;
            if (initial.agent !== actor.agent || initial.session !== actor.session || !sameObservedBody(initial.view.instance, instance))
                denied('Team caller identity changed');
            const leases = await actor.leases();
            const board = actor.board();
            if (board === undefined)
                throw new ControlsError('association-conflict', 'native Team board unavailable');
            const task = board.tasks.get(request.taskId);
            const fence = () => {
                signal.throwIfAborted();
                const latest = actor.board();
                if (latest === undefined || latest.modeEpoch !== board.modeEpoch || canonical(latest.tasks.get(request.taskId) ?? null) !== canonical(task ?? null))
                    throw new ControlsError('revision-conflict', 'Team mode, task or caller changed; reread and reconcile');
            };
            if (request.action === 'status') {
                const doc = await load(signal);
                fence();
                const owned = currentOwnedTeamLink(doc, instance, leases, board, actor.sid, request.taskId);
                return parseHostJson(teamStatusView(owned.link, board, owned.task));
            }
            if ((task !== undefined && task.revision !== request.taskRevision) || (task === undefined && request.action !== 'unlink'))
                throw new ControlsError('revision-conflict', 'native task revision changed; reread the task');
            let result = null;
            await update(doc => {
                fence();
                const all = doc.teamLinks ?? [], scoped = all.filter(row => linkMatches(row, instance));
                const byTask = scoped.find(row => row.taskId === request.taskId);
                if (request.action === 'unlink') {
                    if (byTask === undefined) {
                        result = { status: 'unlinked', taskId: request.taskId };
                        return doc;
                    }
                    if (byTask.linkId !== request.linkId || byTask.generation !== request.generation)
                        throw new ControlsError('revision-conflict', 'Team delivery link changed');
                    result = { status: 'unlinked', taskId: request.taskId };
                    return { ...doc, teamLinks: all.filter(row => row !== byTask) };
                }
                if (request.action === 'link') {
                    if (task?.status !== 'pending' && task?.status !== 'in_progress')
                        throw new ControlsError('invalid-input', 'link a pending or in-progress Team task');
                    const lease = leases.get(teamTicketKey(request));
                    if (lease === undefined || lease.generation !== request.generation)
                        throw new ControlsError('revision-conflict', 'T is not held at that generation');
                    const sameTicket = scoped.find(row => teamTicketKey(row) === teamTicketKey(lease));
                    if (byTask !== undefined && linkHeld(byTask, leases) || sameTicket !== undefined && linkHeld(sameTicket, leases)) {
                        if (byTask === undefined || byTask !== sameTicket || byTask.generation !== lease.generation)
                            throw new ControlsError('operation-conflict', 'Team task or ticket already has a live link; unlink it first');
                        result = { status: 'linked', taskId: byTask.taskId, linkId: byTask.linkId, generation: byTask.generation };
                        return doc;
                    }
                    const row = { linkId: randomUUID(), instrumentInstanceId: instance.instrumentInstanceId, rootSessionId: instance.ownerSessionId, taskId: request.taskId,
                        workflowId: lease.workflowId, localTicketId: lease.localTicketId, generation: lease.generation };
                    result = { status: 'linked', taskId: row.taskId, linkId: row.linkId, generation: row.generation };
                    return { ...doc, teamLinks: [...all.filter(link => !linkMatches(link, instance) || linkHeld(link, leases)), row] };
                }
                const owned = currentOwnedTeamLink(doc, instance, leases, board, actor.sid, request.taskId), { link } = owned;
                if (link.generation !== request.generation || link.linkId !== request.linkId)
                    throw new ControlsError('revision-conflict', 'Team delivery link changed; read status');
                if (request.modeToken !== teamModeToken(link, board))
                    throw new ControlsError('revision-conflict', 'Team mode changed; read status');
                const previous = currentTeamReport(link, board, owned.task);
                if (previous !== undefined && canonical(previous.value) === canonical(request.report)) {
                    result = parseHostJson(teamStatusView(link, board, owned.task));
                    return doc;
                }
                if ((previous?.revision ?? 0) !== request.expectedReportRevision)
                    throw new ControlsError('revision-conflict', 'Team report changed; read status');
                const next = { ...link, report: { revision: increment(link.report?.revision ?? 0), taskRevision: request.taskRevision, modeEpoch: board.modeEpoch, authorSessionId: actor.sid, value: request.report } };
                result = parseHostJson(teamStatusView(next, board, owned.task));
                return { ...doc, teamLinks: all.map(row => row === link ? next : row) };
            });
            fence();
            return result;
        };
        return request.action === 'status' ? queue.read(signal, effect) : track(initial.view.instance.instrumentInstanceId, effect);
    };
    const teamMemberContext = async (caller, signal) => queue.read(signal, async () => {
        const actor = await teamActor(caller, signal, false), instance = actor.view.instance;
        const storageProof = versionedStorageProof(storage), windowProof = ports.consumptionStorageProof?.(instance.instrumentInstanceId, true, instance.controlWorkspaceId);
        if (typeof storageProof !== 'number' || windowProof === undefined || windowProof.includes(null))
            return undefined;
        const doc = await load(signal);
        const links = doc.teamLinks?.filter(row => linkMatches(row, instance)) ?? [];
        if (links.length === 0)
            return undefined;
        const board = actor.board();
        if (board === undefined)
            return undefined;
        const owned = links.filter(row => board.tasks.get(row.taskId)?.status === 'in_progress' && board.tasks.get(row.taskId)?.ownerId === actor.sid);
        if (owned.length === 0)
            return undefined;
        const leases = await actor.leases();
        const rows = owned.filter(row => linkHeld(row, leases)).slice(0, 3).flatMap(link => {
            const task = board.tasks.get(link.taskId);
            if (task.revision === null || task.revision < 1)
                return [];
            const status = teamStatusView(link, board, task);
            return [{ taskId: status.taskId, reported: status.report?.state ?? null }];
        });
        if (rows.length === 0)
            return undefined;
        const current = () => actor.board()?.proof === board.proof && storageProof === versionedStorageProof(storage)
            && sameSources(windowProof, ports.consumptionStorageProof?.(instance.instrumentInstanceId, true, instance.controlWorkspaceId) ?? []);
        return current() ? { current, text: 'Current verified linked Team tasks (yours only, up to 3): ' + JSON.stringify(rows)
                + '. workflows_team status returns the current link, generation, mode token, task revision and reportRevision for a report. Reports are authored states, not run receipts or native messages.' } : undefined;
    });
    const deliveryBindings = async (instance, signal) => ports.readDeliverySource === undefined ? undefined
        : openDeliveryMap(instance, ports.openUnitStorage.bind(ports), ports.readDeliverySource, signal);
    // Bindings may hide an obsolete marker from an already authorized reader. Only the
    // ordinary owner can resolve any document fields; assigned readers retain just their handles.
    const withoutMarker = (row) => {
        const { progress: _progress, ...value } = row.value;
        const masked = { ...row, value: Object.freeze(value) };
        Object.freeze(masked);
        return masked;
    };
    const projectionOwner = (view, sessionId, permission) => sessionId === view.instance.ownerSessionId && permission.kind === 'coordinator' && view.policy.workspaceVerified
        && view.policy.collaborationEnabled && !view.policy.decisionOnly && !readTeamAt(view, sessionId);
    const inputProgress = (caller, sessionId, signal) => queue.read(signal, async () => {
        const conflict = () => new ControlsError('revision-conflict', 'input progress authorization changed during read');
        const readCut = async () => {
            const live = caller.kind === 'agent' ? ports.liveAgent(sessionId) : undefined, liveSession = live?.session;
            if (caller.kind === 'agent' && live === undefined)
                denied('input progress requires the actual live reader');
            await check(caller, sessionId, signal, false);
            const view = policyView(await controls.readSession(caller.principalId, sessionId, signal));
            const instanceId = view.instance.instrumentInstanceId, epoch = snapshotAuthority.epoch(instanceId);
            if (authorityWriting(instanceId))
                throw conflict();
            const p = ports.readSessionPolicy === undefined ? view.policy : await readSessionPolicy(sessionId, signal);
            if (p === undefined)
                throw new ControlsError('unknown-workspace', 'input-progress-policy-unavailable');
            if (p.controlWorkspaceId !== view.instance.controlWorkspaceId)
                throw new ControlsError('association-conflict', 'input progress policy workspace does not match the association');
            if (!p.extensionEnabled || !p.workspaceEnabled || !p.skillsEnabled || !p.display.inputSummary)
                throw new ControlsError('feature-disabled', 'input progress display is disabled');
            if (!p.workspaceVerified || !view.policy.workspaceVerified)
                throw new ControlsError('unknown-workspace', 'input-progress-policy-unavailable');
            if (!p.collaborationEnabled || p.decisionOnly !== view.policy.decisionOnly || p.configurationRevision !== view.policy.configurationRevision)
                throw conflict();
            if (p.decisionOnly && !decisionOwner(view, sessionId))
                denied('decisions are managed in the owner session');
            const permission = await scope(caller.principalId, sessionId, view, signal);
            const grants = await waitForAbort(signal, () => ports.readPolicyGrants());
            signal.throwIfAborted();
            // Assignment CAS can start outside the read queue. A matching value alone cannot
            // prove that a concurrent revocation did not cross the cut (including A→B→A).
            if (authorityWriting(instanceId) || snapshotAuthority.epoch(instanceId) !== epoch
                || live !== undefined && (ports.liveAgent(sessionId) !== live || live.session !== liveSession))
                throw conflict();
            return { view, p, permission, grantRevision: grants.revision, live, liveSession, epoch };
        };
        const before = await readCut(), { view, p, permission } = before;
        const team = readTeamAt(view, sessionId, 'compact');
        const suppressed = team?.summary.role === 'member' || team?.summary.role === 'unknown';
        const health = [];
        const covered = async (source, read) => {
            try {
                const value = await read();
                signal.throwIfAborted();
                return value;
            }
            catch (error) {
                signal.throwIfAborted();
                if (error instanceof ControlsError && ['access-denied', 'unknown-session', 'unknown-workspace', 'association-conflict', 'revision-conflict', 'feature-disabled', 'deadline-exceeded'].includes(error.code))
                    throw error;
                health.push({ scope: source, status: 'unknown', reason: source + '-unavailable' });
                return null;
            }
        };
        const author = caller.kind === 'user' ? { kind: 'user', principalId: caller.principalId, sessionId: null } : { kind: 'agent', principalId: caller.principalId, sessionId };
        if (suppressed)
            for (const source of ['records', 'windows'])
                health.push({ scope: source, status: 'unknown', reason: 'team-summary-not-shown' });
        const maps = p.decisionOnly || suppressed ? undefined : await deliveryBindings(view.instance, signal);
        const mapped = projectionOwner(view, sessionId, permission) ? await maps?.view(p.windows.ticketWindowSize) : undefined;
        const markerMode = maps?.active ? (flow, ticket) => !maps.includes(flow, ticket) ? undefined
            : mapped === undefined ? 'unmarked' : 'exclude' : undefined;
        const records = suppressed ? null : await covered('records', () => instruments.readInputProgressAtCut(view.instance, { author, scope: permission }, signal, p.decisionOnly, markerMode));
        const windowUsage = p.decisionOnly || suppressed ? null : await covered('windows', async () => {
            await ports.prepareConsumptionStorage?.('windows');
            signal.throwIfAborted();
            const native = ports.nativeSubagentProgressActivity?.(view.instance.ownerSessionId, view.instance.controlWorkspaceId, signal);
            return windowsProgram.readUsageAtCut({ ...view, policy: p }, native, signal);
        });
        let teamSummary = team?.summary;
        let teamRuntimeProof, teamWindowProof;
        if (team?.summary.role === 'lead' && p.features.windows.status === 'configured' && ports.teamRole !== undefined) {
            const teamSources = () => ports.consumptionStorageProof?.(view.instance.instrumentInstanceId, true, view.instance.controlWorkspaceId) ?? [];
            let doc, leases;
            try {
                teamRuntimeProof = versionedStorageProof(storage);
                teamWindowProof = teamSources();
                doc = await load(signal);
                if (windowUsage !== null)
                    leases = await windowsProgram.readTicketLeasesAtCut({ ...view, policy: p }, signal);
            }
            catch {
                signal.throwIfAborted();
            }
            const delivery = teamDeliveryAtCut(team, view.instance, doc, leases, captureLiveCut(sessionId), false);
            teamSummary = { ...team.summary, ...(delivery === undefined ? {} : { delivery }) };
        }
        const decisionPolicy = suppressed ? undefined : await readOwnerPolicy({ ...view, policy: p }, signal);
        const after = await readCut();
        const key = (cut) => canonical([cut.view.instance, cut.view.association, cut.view.documentRevision, cut.p, cut.permission, cut.grantRevision, cut.epoch]);
        if (before.live !== after.live || before.liveSession !== after.liveSession || key(before) !== key(after)
            || teamVersion(team) !== teamVersion(readTeamAt(after.view, sessionId, 'compact'))
            || teamWindowProof !== undefined && (teamRuntimeProof !== versionedStorageProof(storage)
                || !sameSources(teamWindowProof, ports.consumptionStorageProof?.(view.instance.instrumentInstanceId, true, view.instance.controlWorkspaceId) ?? [])))
            throw conflict();
        signal.throwIfAborted();
        const policy = { configurationRevision: p.configurationRevision, controlWorkspaceId: p.controlWorkspaceId, workspaceVerified: p.workspaceVerified,
            extensionEnabled: p.extensionEnabled, workspaceEnabled: p.workspaceEnabled, collaborationEnabled: p.collaborationEnabled, ...(p.decisionOnly ? { decisionOnly: true } : {}), display: p.display };
        return parseInputProgress({ sessionId, caller, instance: view.instance, policy, policyGrants: { revision: before.grantRevision }, scope: permission,
            ...(mapped === undefined ? {} : { deliveryMap: { used: mapped.used, capacity: mapped.capacity, total: mapped.used === null ? null : mapped.rows.length,
                    // Preserve the small normal read. When totals are unknown, only individually current sources can open.
                    progress: mapped.progress, sources: mapped.sources.map(({ batch, source, status }) => mapped.used === null
                        ? { batch, source, status } : { batch, source }) } }),
            records, windows: windowUsage, health, ...(teamSummary === undefined ? {} : { team: teamSummary }), ...(decisionPolicy === undefined ? {} : { ownerDecisionPolicy: {
                    status: decisionPolicy.status === 'active' && decisionPolicy.expiresAt !== null && decisionPolicy.expiresAt <= now() ? 'expired' : decisionPolicy.status, expiresAt: decisionPolicy.expiresAt
                } }) });
    }).catch(error => { signal.throwIfAborted(); throw error; });
    /** Model recovery is deliberately separate from snapshot(): no historical projection/capture. */
    const modelIdentity = async (caller, sessionId, signal) => {
        const view = await identity(caller, sessionId, signal, false);
        const permission = await scope(caller.principalId, sessionId, view, signal);
        if (caller.kind === 'agent' && !teamModelAllowed(view, sessionId))
            denied('collaboration is unavailable for this Team role');
        return { view, identity: { instance: view.instance, caller, sessionId, scope: permission } };
    };
    const validateModelIdentity = async (caller, sessionId, expected, signal) => {
        const current = (await modelIdentity(caller, sessionId, signal)).identity;
        if (canonical(current) !== canonical(expected))
            throw new ControlsError('revision-conflict', 'model identity or authorization changed');
    };
    const recordKinds = ['workflow', 'ticket', 'task-reference', 'decision', 'status-count'];
    const recordSources = (records, kind, maps) => {
        const sources = {
            workflow: () => ('workflows' in records ? records.workflows : []).map(row => ({ ...modelSource('records', ['workflow', row.workflowId], row.revision, row), recordId: row.workflowId, workflowId: row.workflowId, durable: true, preview: { workflowId: row.workflowId, revision: row.revision, title: row.value.title } })),
            ticket: () => ('tickets' in records ? records.tickets : []).map(row => ({ ...modelSource('records', ['ticket', row.workflowId, row.localTicketId], row.revision, row), recordId: JSON.stringify([row.workflowId, row.localTicketId]), workflowId: row.workflowId, durable: true, preview: { workflowId: row.workflowId, localTicketId: row.localTicketId, revision: row.revision, title: row.value.title, statuses: row.value.statuses } })),
            'task-reference': () => ('taskReferences' in records ? records.taskReferences : []).map(row => {
                const { workflowId, localTicketId, revision } = row;
                const mapped = maps?.includes(workflowId, localTicketId);
                const { progress, ...fields } = row.value;
                const value = mapped ? { ...row, value: fields, progressSource: 'delivery-map' } : row;
                const version = mapped ? sourceVersion([revision, maps.configuration]) : revision;
                return { ...modelSource('records', ['task-reference', workflowId, localTicketId], version, value),
                    recordId: JSON.stringify([workflowId, localTicketId]), workflowId, durable: true,
                    preview: { kind: 'task-reference', workflowId, localTicketId, revision, label: fields.label, source: fields.source,
                        locator: fields.locator, sourceObservation: 'authored-unverified',
                        ...(mapped ? { progressSource: 'delivery-map' } : progress === undefined ? {} : { progressStatus: progress.status }) } };
            }),
            decision: () => ('decisions' in records ? records.decisions : []).map(row => ({ ...modelSource('records', ['decision', row.workflowId, row.decisionId], sourceVersion([row.revision, records.viewerRevision, modelRecommendationOutcome(row.recommendationSupport)]), row), recordId: JSON.stringify([row.workflowId, row.decisionId]), workflowId: row.workflowId, durable: true, preview: { workflowId: row.workflowId, decisionId: row.decisionId, revision: row.revision, question: row.value.question, status: row.value.status, pending: row.value.pending, awaitingImplementation: row.value.awaitingImplementation, view: row.view } })),
            'status-count': () => ('summary' in records ? records.summary.statusCounts : 'statusCounts' in records ? records.statusCounts : []).map(value => ({ ...modelSource('records', ['status-count', value.workflowId, value.axisKey], records.revision, value), recordId: JSON.stringify([value.workflowId, value.axisKey]), workflowId: value.workflowId, durable: true, preview: { ...value } })),
        };
        return kind === undefined ? recordKinds.flatMap(key => sources[key]()) : sources[kind]();
    };
    const bindingSource = (row) => {
        const last = row.latest;
        const value = { bindingId: row.bindingId, revision: row.revision, value: row.value, source: last.source, author: last.author, recordedAt: last.recordedAt };
        return { ...modelSource('worktree-binding', [row.bindingId], row.revision, value), recordId: row.bindingId, durable: true, preview: { bindingId: row.bindingId, operationId: row.value.operationId, parentSessionId: row.value.parentSessionId, plannedChildSessionId: row.value.plannedChildSessionId, revision: row.revision, source: last.source, businessState: row.value.business.state, acceptance: row.value.acceptance, outcome: row.value.outcome, actualChildSessionId: row.value.actualChildSessionId, requestedCwd: row.value.requestedCwd, actualCwd: row.value.actualCwd, cleanupDue: row.value.business.state !== 'cleaned' && row.value.actualChildSessionId !== null && ports.liveAgent(row.value.actualChildSessionId) === undefined } };
    };
    const observationSource = (row) => {
        const last = row.latest, observed = row.creation;
        const value = { observationId: row.observationId, revision: row.revision, value: row.value, source: observed.source, author: observed.author, recordedAt: observed.recordedAt, provenance: { source: last.source, author: last.author, recordedAt: last.recordedAt } };
        return { ...modelSource('observation', [row.observationId], row.revision, value), recordId: row.observationId, durable: true, preview: { observationId: row.observationId, revision: row.revision, source: observed.source, creatorSessionId: row.value.creatorSessionId, path: row.value.path, branch: row.value.branch, businessState: row.value.business.state, businessSource: 'authored', checkState: row.value.check.state } };
    };
    const modelCurrent = async (caller, sessionId, signal, selectedKind) => modelReadOrder(signal, async () => {
        const { identity: who, view } = await modelIdentity(caller, sessionId, signal);
        if (selectedKind !== 'decision')
            requireManagement(view);
        const overview = selectedKind === undefined, healthOnly = selectedKind === 'health', withHealth = overview || healthOnly;
        const wants = (kind) => withHealth || selectedKind === kind || selectedKind === 'worktree-overview' && (kind === 'worktree-binding' || kind === 'worktree-observation');
        const coordinator = who.scope.kind === 'coordinator';
        const ownerDecisionPolicy = overview || selectedKind === 'decision' ? await readOwnerPolicy(view, signal) : undefined;
        const collections = {};
        const health = [];
        const add = (kind, rows, version, coverage = 'current', reason) => {
            collections[kind] = { rows, version: sourceVersion(version), coverage, ...(reason === undefined ? {} : { reason }) };
        };
        // This cut still knows the primary row set. Keep its pagination available, but
        // authenticate the missing-enrichment state so recovery cannot mix representations.
        const addEnriched = (kind, rows, version, missing) => {
            if (missing === undefined)
                add(kind, rows, version);
            else {
                add(kind, rows, [version, missing], 'current', missing);
                if (withHealth)
                    health.push({ scope: kind, status: 'unknown', reason: missing });
            }
        };
        const checkSourceFailure = (error) => {
            signal.throwIfAborted();
            if (error instanceof ControlsError && ['access-denied', 'unknown-session', 'unknown-workspace', 'association-conflict', 'feature-disabled', 'revision-conflict'].includes(error.code))
                throw error;
        };
        let records = null, windowView = null, windowRows = null;
        const recordSelection = healthOnly ? 'source-health' : selectedKind === 'pending-release' ? selectedKind : recordKinds.find(kind => kind === selectedKind);
        if (withHealth || recordSelection !== undefined) {
            try {
                records = recordSelection === undefined ? await instruments.readCurrent(caller.principalId, sessionId, signal) : await instruments.readModelCurrent(caller.principalId, sessionId, recordSelection, signal);
            }
            catch (error) {
                checkSourceFailure(error);
                health.push({ scope: 'records', status: 'unknown', reason: modelDiagnosticCode(error, 'source-unavailable') });
            }
            for (const kind of recordKinds)
                if (wants(kind) && (!healthOnly || records === null)) {
                    const maps = kind === 'task-reference' && records && 'taskReferences' in records && records.taskReferences.length
                        ? await deliveryBindings(view.instance, signal) : undefined;
                    const rows = records === null ? [] : recordSources(records, kind, maps);
                    const version = kind === 'status-count' ? records?.revision ?? null : records === null ? null : [records.revision, records.viewerRevision, ...(kind === 'decision' ? [rows.map(row => [row.key, row.sourceVersion])] : [])];
                    add(kind, rows, maps?.configuration ? [version, maps.configuration] : version, records === null ? 'unknown' : 'current');
                }
        }
        const readStops = () => {
            if (!coordinator || !wants('native-stop'))
                return undefined;
            // The counter's witnessed outcomes are independent of durable window leases,
            // the binding ledger, and created-tree observations. Read the actual source.
            try {
                return ports.nativeSubagentStops?.(view.instance.ownerSessionId);
            }
            catch (error) {
                checkSourceFailure(error);
                return undefined;
            }
        };
        let stopFacts = withHealth ? undefined : readStops();
        const recoverCloseout = selectedKind === 'window-ticket' && coordinator && sessionId === view.instance.ownerSessionId && caller.kind === 'agent';
        const needTickets = wants('window-ticket') || wants('pending-release'), needExecutions = wants('window-execution') || recoverCloseout || (stopFacts?.length ?? 0) > 0;
        if (withHealth || needTickets || needExecutions) {
            try {
                windowRows = withHealth ? (windowView = await windows.read(caller.principalId, sessionId, signal)) : await windowsProgram.readModelRows(caller.principalId, sessionId, { tickets: needTickets, executions: needExecutions }, signal);
            }
            catch (error) {
                checkSourceFailure(error);
                health.push({ scope: 'windows', status: 'unknown', reason: modelDiagnosticCode(error, 'source-unavailable') });
            }
        }
        if (wants('window-execution'))
            add('window-execution', windowRows?.executions?.map(row => ({ ...modelSource('windows', ['execution', row.executionId], windowRows.revision, row), recordId: row.executionId, durable: true, preview: { ...row } })) ?? [], windowRows?.revision ?? null, windowRows?.executions === undefined ? 'unknown' : 'current');
        if (withHealth)
            stopFacts = readStops();
        const enrichStops = (stopFacts?.length ?? 0) > 0;
        let runtime, runtimeMissing;
        if (withHealth || recoverCloseout || (coordinator && (wants('worktree-observation') || wants('native-execution') || enrichStops))) {
            // Initial and final scope proof remain fail-closed. The full aggregate requires
            // its runtime ledger unless we have an independent terminal outcome to preserve.
            try {
                runtime = await load(signal);
            }
            catch (error) {
                checkSourceFailure(error);
                if (overview && !enrichStops)
                    throw error;
                runtimeMissing = 'runtime-source-unavailable';
            }
        }
        const closeoutCut = recoverCloseout && runtime !== undefined && windowRows?.tickets !== undefined && windowRows.executions !== undefined
            ? captureLiveCut(sessionId) : undefined;
        const closeoutRole = closeoutCut === undefined ? undefined : readTeamAt(view, sessionId)?.summary.role;
        if (wants('window-ticket')) {
            const rows = windowRows?.tickets;
            const annotations = closeoutCut === undefined ? [] : ticketCloseoutAtCut(sessionId, view.instance.instrumentInstanceId, runtime, { tickets: rows, executions: windowRows.executions }, closeoutCut, undefined, closeoutRole === 'lead');
            const byTicket = new Map(annotations.map(row => [JSON.stringify([row.workflowId, row.localTicketId]), row]));
            add('window-ticket', rows?.map(row => {
                const recordId = JSON.stringify([row.workflowId, row.localTicketId]), annotation = byTicket.get(recordId);
                return { ...modelSource('windows', ['ticket', row.workflowId, row.localTicketId], windowRows.revision, row), recordId, workflowId: row.workflowId, durable: true,
                    preview: { ...row, ...(annotation === undefined ? {} : { runningCoverage: annotation.runningCoverage, pendingDispatches: annotation.pendingDispatches, nativePendingCoverage: 'unknown' }) } };
            }) ?? [], annotations.length === 0 ? windowRows?.revision ?? null : [windowRows?.revision, annotations], rows === undefined ? 'unknown' : 'current');
        }
        signal.throwIfAborted();
        for (const kind of ['worktree-binding', 'worktree-observation', 'resource', 'native-execution', 'native-stop'])
            if (!coordinator && wants(kind)) {
                add(kind, [], null, 'restricted');
                health.push({ scope: kind, status: 'restricted', reason: 'coordinator registry is not assigned-child task data' });
            }
        let bindingRows = [], observationRows = [];
        let bindingMissing, observationMissing;
        if (coordinator && (wants('worktree-binding') || wants('worktree-observation') || wants('native-execution'))) {
            try {
                signal.throwIfAborted();
                const registryModule = await openWorktrees(view);
                signal.throwIfAborted();
                const registry = await registryModule.readCurrent(view.instance);
                signal.throwIfAborted();
                bindingRows = registry.rows;
                // Live cleanup observations fence page cuts, never the durable binding body's version.
                if (wants('worktree-binding')) {
                    const projected = bindingRows.map(bindingSource);
                    add('worktree-binding', projected, [registry.revision, projected.map(row => [row.key, row.preview.cleanupDue])]);
                }
            }
            catch (error) {
                checkSourceFailure(error);
                bindingMissing = 'worktree-binding-source-unavailable';
                if (wants('worktree-binding'))
                    add('worktree-binding', [], null, 'unknown', modelDiagnosticCode(error, 'source-unavailable'));
            }
        }
        if (coordinator && (wants('worktree-observation') || enrichStops)) {
            try {
                signal.throwIfAborted();
                const registryModule = await openObservations(view);
                signal.throwIfAborted();
                const registry = await registryModule.readCurrent(view.instance);
                signal.throwIfAborted();
                observationRows = registry.rows;
                if (wants('worktree-observation')) {
                    const missing = [runtimeMissing, bindingMissing].filter(Boolean).join('; ') || undefined;
                    const native = runtime?.nativeExecutions.filter(row => row.instrumentInstanceId === view.instance.instrumentInstanceId);
                    const rows = observationRows.map(row => {
                        const source = observationSource(row), agent = ports.liveAgent(row.value.creatorSessionId), assignment = runtime?.assignments.find(item => item.sessionId === row.value.creatorSessionId && item.instrumentInstanceId === view.instance.instrumentInstanceId), binding = bindingRows.find(item => item.value.plannedChildSessionId === row.value.creatorSessionId || item.value.actualChildSessionId === row.value.creatorSessionId);
                        const lane = assignment === undefined && binding === undefined ? null : { workflowId: assignment?.workflowId ?? null, ticketIds: assignment?.ticketIds ?? binding?.value.ticketIds ?? [], task: binding?.value.task ?? null, source: 'inferred' };
                        return { ...source, preview: { ...source.preview, creatorActivity: agent === undefined ? 'gone' : agent.status === 'running' ? 'running' : 'idle', ...(missing === undefined ? { lane } : {}), ...(native === undefined ? {} : { nativeChildren: nativeChildrenForObservation(row.value.creatorSessionId, native) }) } };
                    });
                    addEnriched('worktree-observation', rows, [registry.revision, runtime?.revision, bindingRows.map(row => [row.bindingId, row.revision]), observationRows.map(row => [row.value.creatorSessionId, ports.liveAgent(row.value.creatorSessionId)?.status ?? 'gone'])], missing);
                }
            }
            catch (error) {
                checkSourceFailure(error);
                observationMissing = 'worktree-observation-source-unavailable';
                if (wants('worktree-observation'))
                    add('worktree-observation', [], null, 'unknown', modelDiagnosticCode(error, 'source-unavailable'));
            }
        }
        if (coordinator && wants('resource')) {
            try {
                const raw = await ports.resourceStorage.read(), data = raw === undefined ? null : memoized(raw, parseResourceDocument);
                add('resource', data?.resources.filter(row => row.ownerInstanceId === view.instance.instrumentInstanceId).map(row => ({ ...modelSource('resource', [row.resourceId], data.revision, row), recordId: row.resourceId, durable: true, preview: { resourceId: row.resourceId, status: row.status, identity: row.identity, business: row.business, ledgerRevision: data.revision, physicalCoverage: 'not-checked-current-overview' } })) ?? [], data?.revision ?? 0);
            }
            catch (error) {
                signal.throwIfAborted();
                add('resource', [], null, 'unknown', modelDiagnosticCode(error, 'source-unavailable'));
            }
        }
        if (coordinator && wants('native-execution') && runtime !== undefined) {
            // The durable collection already has one current fact per child; the injection/UI cap is not a model query limit.
            const facts = runtime.nativeExecutions.filter(row => row.instrumentInstanceId === view.instance.instrumentInstanceId);
            const nativeRows = facts.map(fact => {
                const assignment = runtime.assignments.find(row => row.sessionId === fact.sessionId), binding = bindingRows.find(row => row.value.plannedChildSessionId === fact.sessionId || row.value.actualChildSessionId === fact.sessionId);
                const { lane, ...primary } = projectNativeExecution(fact, assignment, binding?.value, ports.liveAgent(fact.sessionId));
                const value = bindingMissing === undefined ? { ...primary, lane } : primary;
                return { ...modelSource('native-execution', [fact.sessionId], sourceVersion([runtime.revision, binding?.revision ?? null, value.activity, fact.recordedAt]), value), recordId: fact.sessionId, durable: false, preview: { ...value } };
            });
            addEnriched('native-execution', nativeRows, nativeRows.map(row => [row.key, row.sourceVersion]), bindingMissing);
        }
        else if (coordinator && wants('native-execution'))
            add('native-execution', [], null, 'unknown', runtimeMissing);
        if (wants('pending-release')) {
            const tickets = windowRows?.tickets, cut = [records?.revision, windowRows?.revision];
            if (healthOnly) {
                if (records === null || tickets === undefined)
                    add('pending-release', [], cut, 'unknown');
            }
            else {
                const source = records !== null && 'workflows' in records && 'tickets' in records ? records : null;
                const releases = pendingReleaseFor(source, tickets === undefined ? null : { tickets });
                add('pending-release', releases.map(row => ({ ...modelSource('pending-release', [row.workflowId, row.localTicketId], sourceVersion(cut), row), recordId: JSON.stringify([row.workflowId, row.localTicketId]), workflowId: row.workflowId, durable: false, preview: { ...row } })), cut, source === null || tickets === undefined ? 'unknown' : 'current');
            }
        }
        const stops = (stopFacts ?? []).map(stop => {
            const managed = managedExecutions.get(stop.sessionId);
            const binding = runtime?.bindings.find(row => row.sessionId === stop.sessionId && row.instrumentInstanceId === view.instance.instrumentInstanceId && !row.released);
            const lease = binding === undefined ? undefined : windowRows?.executions?.find(row => row.executionId === binding.executionId && row.instrumentInstanceId === binding.instrumentInstanceId && row.generation === binding.generation);
            const lane = managed?.token.instrumentInstanceId === view.instance.instrumentInstanceId ? { lane: { workflowId: managed.workflowId, localTicketId: managed.localTicketId } } : lease !== undefined ? { lane: { workflowId: lease.workflowId, localTicketId: lease.localTicketId } } : runtime === undefined || windowRows?.executions === undefined ? {} : { lane: null };
            const createdWorktrees = observationMissing !== undefined ? {} : { createdWorktrees: observationRows.filter(row => row.value.creatorSessionId === stop.sessionId).map(row => ({ path: row.value.path, branch: row.value.branch, businessState: row.value.business.state })) };
            return modelNativeStop({ ...stop, ...lane, ...createdWorktrees });
        });
        if (coordinator && wants('native-stop')) {
            const stopRows = stops.map((row, index) => ({ ...modelSource('native-stop', [row.sessionId, index], sourceVersion(row), row), recordId: row.sessionId, durable: false, preview: { ...row } }));
            const missing = enrichStops ? [windowRows?.executions === undefined ? 'windows-source-unavailable' : undefined, runtimeMissing, observationMissing].filter(Boolean).join('; ') || undefined : undefined;
            if (stopFacts === undefined)
                add('native-stop', [], null, 'unknown', 'native-stop-source-unavailable');
            else
                addEnriched('native-stop', stopRows, stops, missing);
        }
        if (withHealth) {
            if (runtime === undefined)
                health.push({ scope: 'notifications', status: 'unknown', reason: 'runtime-source-unavailable' });
            else {
                const notificationRows = runtime.notifications.filter(row => row.instrumentInstanceId === view.instance.instrumentInstanceId), pending = notificationRows.filter(row => row.state === 'pending').length, accepted = notificationRows.filter(row => row.state === 'accepted').length;
                health.push({ scope: 'notifications', status: pending > 0 ? 'pending' : accepted > 0 ? 'accepted' : 'current', reason: pending > 0 || accepted > 0 ? 'pending=' + pending + ', accepted-not-consumed=' + accepted : null });
            }
            for (const [kind, collection] of Object.entries(collections))
                if (collection.coverage === 'unknown')
                    health.push({ scope: kind, status: 'unknown', reason: collection.reason ?? 'source-unavailable' });
            for (const stop of stops)
                health.push({ scope: 'native-subagent-outcome', status: 'unsupported', reason: nativeOutcomeText(stop) });
            if (windowView)
                health.push({ scope: 'native-count', status: windowView.S.countKnown ? 'current' : 'unknown', reason: windowView.S.countReason }, { scope: 'execution-admission', status: windowView.S.countKnown ? 'current' : 'unsupported', reason: windowView.S.countReason });
            const failure = historyFailures.get(view.instance.instrumentInstanceId);
            if (failure)
                health.push({ scope: 'history', status: 'unknown', reason: 'history-capture-unavailable' });
            for (const [session, row] of nativeExecutionFailures)
                if (row.owner === view.instance.instrumentInstanceId || row.owner === null && cachedSessions.get(session)?.instance.instrumentInstanceId === view.instance.instrumentInstanceId)
                    health.push({ scope: 'native-executions', status: 'unknown', reason: 'native-execution-recording-unavailable' });
            const observationFailure = observationFailures.get(view.instance.instrumentInstanceId);
            if (observationFailure)
                health.push({ scope: 'worktree-observations', status: 'unknown', reason: 'worktree-observation-recording-unavailable' });
            else if (coordinator && observationReplayReadFailures.has(view.instance.instrumentInstanceId))
                health.push({ scope: 'worktree-observations', status: 'unknown', reason: 'worktree-observation-source-unavailable' });
        }
        if (wants('capability')) {
            const capabilities = Object.entries(ports.capabilities).map(([key, status]) => ({ key, status, reason: status === 'unsupported' ? key + '-host-seam-unavailable' : null }));
            add('capability', capabilities.map(row => ({ ...modelSource('capability', [row.key], sourceVersion(row), row), recordId: row.key, durable: false, preview: row })), capabilities);
        }
        if (withHealth)
            add('health', health.map((row, index) => ({ ...modelSource('health', [row.scope, index], sourceVersion(row), row), recordId: String(index), durable: false, preview: row })), health);
        signal.throwIfAborted();
        assertProjectionScope({ records, windows: windowRows }, who.scope);
        if ([records, windowRows].some(row => row !== null && canonical(row.instance) !== canonical(who.instance)))
            throw new ControlsError('revision-conflict', 'model source instance changed');
        await validateModelIdentity(caller, sessionId, who, signal);
        if (closeoutCut !== undefined && (closeoutCut.token([]) !== captureLiveCut(sessionId).token([]) || closeoutRole !== readTeamAt(view, sessionId)?.summary.role))
            throw new ControlsError('revision-conflict', 'running coverage changed during the page read');
        if (ownerDecisionPolicy !== undefined && sourceVersion(ownerDecisionPolicy) !== sourceVersion(await readOwnerPolicy((await modelIdentity(caller, sessionId, signal)).view, signal)))
            throw new ControlsError('revision-conflict', 'owner policy source changed during model projection');
        return { ...who, policy: view.policy, revisions: { configuration: view.policy.configurationRevision, records: records?.revision ?? null, business: records?.businessRevision ?? null, viewer: records?.viewerRevision ?? null, windows: windowRows?.revision ?? null }, records: records === null ? null : !('summary' in records) ? 'capabilities' in records ? { capabilities: records.capabilities } : null : { capabilities: records.capabilities, localCoverage: 'local-current', sourceObservation: 'authored-unverified', revision: records.revision, businessRevision: records.businessRevision, viewerRevision: records.viewerRevision, summary: { ...records.summary, statusCounts: undefined } }, windows: windowView === null ? null : { revision: windowView.revision, configurationRevision: windowView.configurationRevision, status: windowView.status, reason: windowView.reason, runtimeKnowledge: windowView.runtimeKnowledge, T: windowView.T, S: windowView.S }, nativeCount: windowView?.nativeBaseline ?? null, collections };
    }).catch(error => { signal.throwIfAborted(); throw error; });
    const modelReadSource = async (caller, sessionId, selector, signal) => modelReadOrder(signal, async () => {
        const { identity: who, view } = await modelIdentity(caller, sessionId, signal), domain = selector.domain, key = selector.key;
        if (domain !== 'records')
            requireManagement(view);
        let source = null, ownerPolicyToken = null;
        if (domain === 'records') {
            const ownerDecisionPolicy = await readOwnerPolicy(view, signal);
            ownerPolicyToken = sourceVersion(ownerDecisionPolicy);
            const current = await instruments.readCurrent(caller.principalId, sessionId, signal);
            assertProjectionScope({ records: current, windows: null }, who.scope);
            const maps = !view.policy.decisionOnly && current.taskReferences.length ? await deliveryBindings(view.instance, signal) : undefined;
            source = recordSources(current, view.policy.decisionOnly ? 'decision' : undefined, maps).find(row => row.key === key) ?? null;
        }
        else if (domain === 'policy' && key === sourceKey(domain, 'effective', view.instance.controlWorkspaceId))
            source = modelSource(domain, ['effective', view.instance.controlWorkspaceId], view.policy.configurationRevision, view.policy);
        else if (domain === 'policy') {
            await ports.authority.authorizePolicy(caller.principalId, 'read');
            const policy = await controls.readPolicy(caller.principalId);
            if (key === sourceKey(domain, 'defaults'))
                source = modelSource(domain, ['defaults'], policy.revision, policy.defaults);
            else
                for (const [workspace, value] of Object.entries(policy.workspaceOverrides))
                    if (key === sourceKey(domain, 'workspace', workspace)) {
                        source = modelSource(domain, ['workspace', workspace], policy.revision, value);
                        break;
                    }
        }
        else if (domain === 'windows') {
            const current = await windows.read(caller.principalId, sessionId, signal);
            assertProjectionScope({ records: null, windows: current }, who.scope);
            source = [...current.tickets.map(row => modelSource(domain, ['ticket', row.workflowId, row.localTicketId], current.revision, row)), ...current.executions.map(row => modelSource(domain, ['execution', row.executionId], current.revision, row))].find(row => row.key === key) ?? null;
        }
        else if (domain === 'assignment') {
            const runtime = await load();
            for (const row of runtime.assignments) {
                if (row.instrumentInstanceId !== who.instance.instrumentInstanceId || sourceKey(domain, row.sessionId) !== key)
                    continue;
                const allowed = row.sessionId === sessionId || row.parentSessionId === sessionId;
                if (!allowed)
                    denied('assignment detail requires self or authenticated direct parent');
                const permission = await effectiveScope(runtime, row.sessionId, view, signal);
                const effective = permission.kind === 'coordinator' ? row : { ...row, workflowId: permission.workflowId, ticketIds: permission.ticketIds };
                if (who.scope.kind === 'assigned' && (effective.workflowId !== null && effective.workflowId !== who.scope.workflowId || effective.ticketIds.some(ticket => who.scope.kind === 'assigned' && !who.scope.ticketIds.includes(ticket))))
                    throw new ControlsError('revision-conflict', 'assignment body exceeds model authorization cut');
                source = modelSource(domain, [row.sessionId], sourceVersion(effective), effective);
                break;
            }
        }
        else if (['worktree-binding', 'observation', 'resource', 'history'].includes(domain)) {
            if (who.scope.kind !== 'coordinator')
                denied('source requires actual owner coordinator');
            if (domain === 'worktree-binding')
                source = (await (await openWorktrees(view)).readCurrent(view.instance)).rows.map(bindingSource).find(row => row.key === key) ?? null;
            else if (domain === 'observation')
                source = (await (await openObservations(view)).readCurrent(view.instance)).rows.map(observationSource).find(row => row.key === key) ?? null;
            else if (domain === 'resource') {
                const raw = await ports.resourceStorage.read(), data = raw === undefined ? null : memoized(raw, parseResourceDocument), row = data?.resources.find(row => row.ownerInstanceId === who.instance.instrumentInstanceId && sourceKey(domain, row.resourceId) === key);
                if (row)
                    source = modelSource(domain, [row.resourceId], data.revision, row);
            }
            else {
                // Pure retained history read. Never call historyAction/captureBusiness/captureOthers here.
                const history = await historyFor(view), row = await history.selectBody(row => sourceKey(domain, row.historyId) === key);
                if (row)
                    source = modelSource(domain, [row.historyId], row.version, row);
            }
        }
        else
            throw new ControlsError('invalid-input', 'unsupported detail source domain');
        await validateModelIdentity(caller, sessionId, who, signal);
        if (ownerPolicyToken !== null && ownerPolicyToken !== sourceVersion(await readOwnerPolicy((await modelIdentity(caller, sessionId, signal)).view, signal)))
            throw new ControlsError('revision-conflict', 'owner policy source changed during model content selection');
        signal.throwIfAborted();
        return { identity: who, source };
    }).catch(error => { signal.throwIfAborted(); throw error; });
    /** Every body must belong to the same authorization cut as its cache/publication key. */
    const assertProjectionScope = (value, permission) => {
        const token = sourceVersion(permission);
        if (value.records !== null && sourceVersion(value.records.scope) !== token || value.windows !== null && sourceVersion(value.windows.scope) !== token || permission.kind === 'assigned' && value.assignment !== undefined && sourceVersion({ kind: 'assigned', ...value.assignment }) !== token)
            throw new ControlsError('revision-conflict', 'snapshot authorization cut changed');
    };
    const validateProjection = async (caller, value, permission, signal, currentOnly = false) => {
        const { identity: current, view } = await modelIdentity(caller, value.sessionId, signal);
        if (canonical(current.instance) !== canonical(value.instance) || sourceVersion(current.scope) !== sourceVersion(permission))
            throw new ControlsError('revision-conflict', 'snapshot identity or authorization changed');
        if (currentOnly && sourceVersion(view.policy) !== sourceVersion(value.policy))
            throw new ControlsError('revision-conflict', 'effective policy changed during model projection');
        if (sourceVersion(value.ownerDecisionPolicy) !== sourceVersion(await readOwnerPolicy((await modelIdentity(caller, value.sessionId, signal)).view, signal)))
            throw new ControlsError('revision-conflict', 'owner policy source or expiry bucket changed during projection');
        assertProjectionScope(value, permission);
    };
    const currentProjectionKey = (view, permission, ownerPolicy, teamToken) => sourceVersion([view.instance, view.policy, permission, ownerPolicy, teamToken ?? null]);
    const yieldToQueuedWrite = Symbol('automatic projection must release its FIFO permit');
    function snapshot(caller, sessionId, signal, mode = 'full', timing, forceProjection = false) {
        return queue.run(async () => {
            const currentOnly = mode === 'current', observed = mode === 'observed';
            timing?.enterQueue();
            // Native count establishment/background reconciliation may change its generation mid-read.
            // Rebuild once under this same FIFO permit; never stamp B onto the discarded A body.
            for (let attempt = 0; attempt < 2; attempt++) {
                const view = await identity(caller, sessionId, signal, false);
                // A producer can queue its real write after a prior identity check has left
                // the FIFO. Rebuilding under this permit cannot let that queued write settle.
                if (currentOnly && stateWriting(view.instance.instrumentInstanceId))
                    throw yieldToQueuedWrite;
                const permission = await scope(caller.principalId, sessionId, view, signal);
                if (caller.kind === 'agent' && !teamModelAllowed(view, sessionId))
                    denied('collaboration is unavailable for this Team role');
                if (view.policy.decisionOnly || currentOnly && recordTool(view.policy) === 'decisions') {
                    // The owner and the record store are the entire read set. In particular, do not
                    // open or replay worktree, window, native execution or supervision sources.
                    if (currentOnly)
                        await ports.prepareConsumptionStorage?.('records');
                    const ownerDecisionPolicy = await readOwnerPolicy(view, signal);
                    const instance = view.instance, key = instance.instrumentInstanceId, epoch = modelEpoch.epoch(key);
                    const sources = sourceProof(instance, permission, true);
                    const health = [];
                    let records = null;
                    try {
                        records = currentOnly ? await instruments.readCurrent(caller.principalId, sessionId, signal, true) : await instruments.read(caller.principalId, sessionId, {}, signal);
                    }
                    catch (error) {
                        signal.throwIfAborted();
                        health.push({ scope: 'records', status: 'unknown', reason: 'records-unavailable' });
                    }
                    const grants = await waitForAbort(signal, () => ports.readPolicyGrants());
                    const value = freeze({ sessionId, caller, instance, policy: view.policy, ownerDecisionPolicy, records, health,
                        policyGrants: { ...grants, grants: [] }, windows: null, resources: [], capabilities: [] });
                    await validateProjection(caller, value, permission, signal, currentOnly);
                    if (currentOnly) {
                        if (stateWriting(key))
                            throw yieldToQueuedWrite;
                        if (sources.includes(null) || epoch !== modelEpoch.epoch(key) || !sameSources(sources, sourceProof(instance, permission, true))) {
                            if (attempt === 0)
                                continue;
                            throw new ControlsError('revision-conflict', 'decision sources changed during construction');
                        }
                        attachCurrentCut(value, { key: currentProjectionKey(view, permission, ownerDecisionPolicy), epoch, sources, history: undefined,
                            decisionOnly: true, liveToken: 'decisions', dependencies: [], observedAt: performance.now(),
                            eventDriven: sources.every(proof => typeof proof === 'number') && ownerDecisionPolicy.status !== 'unknown' && records !== null });
                    }
                    return value;
                }
                // Demand arms live-only replay; a hot projection never waits for or rescans a log.
                if (permission.kind === 'coordinator')
                    void replayWorktreeObservations(view).catch(() => undefined);
                const projectionBase = caller.principalId + '|' + sessionId + '|' + (currentOnly ? 'current' : 'full');
                const openFailures = new Map();
                if (currentOnly) {
                    // Establish required handles under this same FIFO permit and budget, before A.
                    // A possibly effectful open stays ordered even if the caller stops waiting.
                    const prepare = async (source, open) => {
                        signal.throwIfAborted();
                        try {
                            const opening = open();
                            if (opening !== undefined)
                                await opening;
                            else
                                return;
                        }
                        catch (error) {
                            openFailures.set(source, error);
                        }
                        signal.throwIfAborted();
                        // Workspace/identity can disappear independently of this FIFO while opening.
                        const current = await modelIdentity(caller, sessionId, signal);
                        if (canonical(current.view.instance) !== canonical(view.instance) || sourceVersion(current.identity.scope) !== sourceVersion(permission))
                            throw new ControlsError('revision-conflict', 'projection authorization changed while opening sources');
                    };
                    const prepareHost = (source) => prepare(source, () => ports.prepareConsumptionStorage?.(source));
                    await prepareHost('records');
                    await prepareHost('windows');
                    if (permission.kind === 'coordinator') {
                        await prepareHost('resources');
                        await prepare('worktree-bindings', () => worktreeStores.has(view.instance.ownerSessionId) ? undefined : openWorktrees(view));
                        await prepare('worktree-observations', () => observationStores.has(view.instance.ownerSessionId) ? undefined : openObservations(view));
                    }
                    if (stateWriting(view.instance.instrumentInstanceId))
                        throw yieldToQueuedWrite;
                }
                const requireOpened = (source) => { if (openFailures.has(source))
                    throw openFailures.get(source); };
                const ownerDecisionPolicy = await readOwnerPolicy(view, signal);
                const liveCut = captureLiveCut(view.instance.ownerSessionId);
                const board = currentOnly ? 'compact' : 'detail';
                const team = readTeamAt(view, sessionId, board);
                const teamCurrent = () => {
                    const latest = readTeamAt(view, sessionId, board);
                    return teamVersion(latest) === teamVersion(team) && (currentOnly || canonical(latest?.summary ?? null) === canonical(team?.summary ?? null));
                };
                const projectionKey = currentOnly ? currentProjectionKey(view, permission, ownerDecisionPolicy, teamVersion(team))
                    : sourceVersion([ownerDecisionPolicy, teamVersion(team) ?? null, team?.summary ?? null]) + '|' + projectionBase + '|' + view.documentRevision + '|' + savedPolicy.revision + '|' + sourceVersion(permission);
                const epoch = (currentOnly ? modelEpoch : project).epoch(view.instance.instrumentInstanceId);
                const sources = currentOnly ? sourceProof(view.instance, permission) : [];
                const maps = await deliveryBindings(view.instance, signal);
                const projection = projectionCache.get(projectionBase);
                const prior = projection?.current;
                const currentProofMatches = prior !== undefined && epoch === prior.epoch && !stateWriting(view.instance.instrumentInstanceId) && !sources.includes(null) && sameSources(sources, prior.sources);
                if (!maps?.active && !observed && openFailures.size === 0 && !forceProjection && projection !== undefined && liveCut.reusable && !historyFailures.has(view.instance.instrumentInstanceId) && projection.key === projectionKey && projection.liveToken === liveCut.token(projection.dependencies)
                    && (currentOnly ? currentProofMatches && (prior.eventDriven || performance.now() - prior.observedAt < reconciliationMs) : !project.shouldRefresh(projectionBase, view.instance.instrumentInstanceId))) {
                    await validateProjection(caller, projection.value, permission, signal, currentOnly);
                    if (currentOnly && stateWriting(view.instance.instrumentInstanceId))
                        throw yieldToQueuedWrite;
                    if (!teamCurrent() || liveCut.token(projection.dependencies) !== captureLiveCut(view.instance.ownerSessionId).token(projection.dependencies)
                        || currentOnly && (epoch !== modelEpoch.epoch(view.instance.instrumentInstanceId) || !sameSources(sources, sourceProof(view.instance, permission)))) {
                        if (attempt === 0)
                            continue;
                        throw new ControlsError('revision-conflict', 'projection sources changed during validation');
                    }
                    return projection.value;
                }
                if (currentOnly)
                    try {
                        ports.reportConsumptionActivity?.('projectionBuilds');
                    }
                    catch { /* Diagnostics never change the result. */ }
                const health = [];
                const runtimeDocument = await load();
                signal.throwIfAborted();
                let windowReadAt;
                let records = null, windowView = null, resources = [];
                try {
                    requireOpened('records');
                    records = currentOnly ? await instruments.readCurrent(caller.principalId, sessionId, signal) : observed ? await instruments.readObserved(caller.principalId, sessionId, signal) : await instruments.read(caller.principalId, sessionId, {}, signal);
                }
                catch (error) {
                    signal.throwIfAborted();
                    health.push({ scope: 'records', status: 'unknown', reason: String(error) });
                }
                try {
                    requireOpened('windows');
                    windowView = await windows.read(caller.principalId, sessionId, signal);
                    windowReadAt = Date.now();
                }
                catch (error) {
                    signal.throwIfAborted();
                    health.push({ scope: 'windows', status: 'unknown', reason: String(error) });
                }
                try {
                    requireOpened('resources');
                    if (permission.kind === 'coordinator') {
                        const registry = resourceModule(caller, view, signal);
                        resources = await (currentOnly ? registry.listForConsumption : registry.resources.list)(caller.principalId, signal);
                    }
                    else
                        health.push({ scope: 'resources', status: 'restricted', reason: 'coordinator registry is not assigned-child task data' });
                }
                catch (error) {
                    signal.throwIfAborted();
                    health.push({ scope: 'resources', status: 'unknown', reason: String(error) });
                }
                let worktreeBindings = [];
                let bindingRows = [];
                try {
                    signal.throwIfAborted();
                    requireOpened('worktree-bindings');
                    if (permission.kind === 'coordinator') {
                        const registryModule = await openWorktrees(view);
                        signal.throwIfAborted();
                        const registry = await registryModule.query(view.instance);
                        signal.throwIfAborted();
                        bindingRows = registry.rows;
                        worktreeBindings = registry.current.map(row => ({ ...row, cleanupDue: row.value.business.state !== 'cleaned' && row.value.actualChildSessionId !== null && ports.liveAgent(row.value.actualChildSessionId) === undefined }));
                    }
                    else
                        health.push({ scope: 'worktree-bindings', status: 'restricted', reason: 'coordinator registry is not assigned-child task data' });
                }
                catch (error) {
                    signal.throwIfAborted();
                    health.push({ scope: 'worktree-bindings', status: 'unknown', reason: String(error) });
                }
                // Observed native creations are durable facts plus read-time live facts (creator activity and
                // ticket lane). The plugin never decides whether a tree is still wanted and never records who
                // "uses" it: directory use is not observable in DSH.
                let worktreeObservations = [];
                let observationRows = [];
                try {
                    if (permission.kind === 'coordinator') {
                        requireOpened('worktree-observations');
                        signal.throwIfAborted();
                        const registryModule = await openObservations(view);
                        signal.throwIfAborted();
                        const registry = await registryModule.query(view.instance);
                        signal.throwIfAborted();
                        const assignments = runtimeDocument.assignments;
                        observationRows = registry.rows;
                        // Child facts belong to this owner instance only; nativeChildren is a read-time observed
                        // association, never a strong binding and never a directory-usage claim.
                        const ownerFacts = runtimeDocument.nativeExecutions.filter(row => row.instrumentInstanceId === view.instance.instrumentInstanceId);
                        worktreeObservations = registry.current.map(row => {
                            const agent = ports.liveAgent(row.value.creatorSessionId);
                            const assignment = assignments.find(item => item.sessionId === row.value.creatorSessionId);
                            const binding = bindingRows.find(item => item.value.plannedChildSessionId === row.value.creatorSessionId || item.value.actualChildSessionId === row.value.creatorSessionId);
                            const lane = assignment === undefined && binding === undefined ? null : { workflowId: assignment?.workflowId ?? null, ticketIds: assignment?.ticketIds ?? binding?.value.ticketIds ?? [], task: binding?.value.task ?? null, source: 'inferred' };
                            return { ...row, value: currentOnly ? modelObservationDiagnostic(row.value) : row.value, creatorActivity: agent === undefined ? 'gone' : agent.status === 'running' ? 'running' : 'idle', lane,
                                nativeChildren: nativeChildrenForObservation(row.value.creatorSessionId, ownerFacts) };
                        });
                        // Only sessions that actually recorded a failure are visited: the previous scan built an
                        // array over every cached Session on each rebuild even when there was nothing to report.
                        const failure = observationFailures.get(view.instance.instrumentInstanceId)
                            ?? [...unattributedObservationFailures].find(([sessionId]) => cachedSessions.get(sessionId)?.instance.instrumentInstanceId === view.instance.instrumentInstanceId)?.[1]
                            ?? unattributedObservationFailures.get(view.association.sessionId);
                        const replayFailure = observationReplayReadFailures.get(view.instance.instrumentInstanceId)?.values().next().value;
                        if (failure !== undefined)
                            health.push({ scope: 'worktree-observations', status: 'unknown', reason: failure });
                        else if (replayFailure !== undefined)
                            health.push({ scope: 'worktree-observations', status: 'unknown', reason: currentOnly ? 'worktree-observation-source-unavailable' : replayFailure.reason });
                    }
                    else
                        health.push({ scope: 'worktree-observations', status: 'restricted', reason: 'coordinator registry is not assigned-child task data' });
                }
                catch (error) {
                    signal.throwIfAborted();
                    health.push({ scope: 'worktree-observations', status: 'unknown', reason: String(error) });
                }
                // Native execution facts are owner-coordinator data. An assigned child gets one restricted
                // health row, never sibling facts; a recorded write failure is surfaced, never hidden.
                let nativeExecutions = [];
                if (permission.kind === 'coordinator') {
                    const ownerFacts = runtimeDocument.nativeExecutions.filter(row => row.instrumentInstanceId === view.instance.instrumentInstanceId);
                    nativeExecutions = latestNativeExecutions(ownerFacts).map(fact => {
                        const assignment = runtimeDocument.assignments.find(row => row.sessionId === fact.sessionId);
                        const binding = bindingRows.find(row => row.value.plannedChildSessionId === fact.sessionId || row.value.actualChildSessionId === fact.sessionId);
                        return projectNativeExecution(fact, assignment, binding?.value, ports.liveAgent(fact.sessionId));
                    });
                    const failure = [...nativeExecutionFailures].find(([sessionId, row]) => row.owner === view.instance.instrumentInstanceId
                        || row.owner === null && cachedSessions.get(sessionId)?.instance.instrumentInstanceId === view.instance.instrumentInstanceId);
                    if (failure !== undefined)
                        health.push({ scope: 'native-executions', status: 'unknown', reason: failure[1].reason });
                }
                else
                    health.push({ scope: 'native-executions', status: 'restricted', reason: 'coordinator registry is not assigned-child task data' });
                const observedByCreator = new Map();
                for (const row of observationRows) {
                    const list = observedByCreator.get(row.value.creatorSessionId) ?? [];
                    list.push({ path: row.value.path, branch: row.value.branch, businessState: row.value.business.state });
                    observedByCreator.set(row.value.creatorSessionId, list);
                }
                try {
                    const notifications = runtimeDocument.notifications.filter(n => n.instrumentInstanceId === view.instance.instrumentInstanceId);
                    const pending = notifications.filter(n => n.state === 'pending').length, accepted = notifications.filter(n => n.state === 'accepted').length;
                    health.push({ scope: 'notifications', status: pending > 0 ? 'pending' : accepted > 0 ? 'accepted' : 'current', reason: pending > 0 || accepted > 0 ? 'pending=' + pending + ', accepted-not-consumed=' + accepted : null });
                }
                catch (error) {
                    signal.throwIfAborted();
                    health.push({ scope: 'notifications', status: 'unknown', reason: String(error).slice(0, 1024) });
                }
                signal.throwIfAborted();
                // Once capture has accepted a persistent write, let that obligation settle.
                if (await allowsView(view, sessionId, signal))
                    await captureSafely(view, async () => {
                        if (records !== null) {
                            // Only a new source/scope version or failed prior capture pays for retained histories.
                            // The current path still performs every native/resource observation above.
                            if ('changes' in records)
                                await captureBusiness(view, records, signal);
                            else if (marksFor(view.instance.instrumentInstanceId).business.get(view.association.sessionId) !== businessCaptureVersion(records)) {
                                signal.throwIfAborted();
                                const retained = await instruments.read(caller.principalId, sessionId, {}, signal).catch(error => { signal.throwIfAborted(); throw error; });
                                signal.throwIfAborted();
                                await captureBusiness(view, retained, signal);
                            }
                        }
                        signal.throwIfAborted();
                        await captureOthers(view, caller, signal);
                    }, signal);
                signal.throwIfAborted();
                const historyFailure = historyFailures.get(view.instance.instrumentInstanceId);
                if (historyFailure)
                    health.push({ scope: 'history', status: 'unknown', reason: historyFailure });
                // Execution admission coverage is the native running-count knowledge, not ledger reconciliation.
                if (windowView)
                    health.push(windowView.S.countKnown
                        ? { scope: 'execution-admission', status: 'current', reason: null }
                        : { scope: 'execution-admission', status: 'unsupported', reason: windowView.S.countReason ?? 'native-subagent-activity-unavailable' });
                // Open terminal-outcome items are actionable and must reach the main agent; each row states
                // the published outcome (or that it is unobservable) and the lane names the last known managed
                // dispatch or persisted binding for that child when one exists.
                let nativeStops = [];
                let nativeCount;
                if (windowView !== null) {
                    const raw = permission.kind === 'coordinator' ? (ports.nativeSubagentStops?.(view.instance.ownerSessionId) ?? []) : [];
                    if (raw.length > 0) {
                        const doc = runtimeDocument;
                        nativeStops = raw.map(stop => {
                            const managed = managedExecutions.get(stop.sessionId);
                            const binding = doc.bindings.find(row => row.sessionId === stop.sessionId && !row.released);
                            const lease = binding === undefined ? undefined : windowView.executions.find(row => row.executionId === binding.executionId && row.instrumentInstanceId === binding.instrumentInstanceId && row.generation === binding.generation);
                            const lane = managed !== undefined ? { workflowId: managed.workflowId, localTicketId: managed.localTicketId }
                                : lease === undefined ? null : { workflowId: lease.workflowId, localTicketId: lease.localTicketId };
                            const created = observedByCreator.get(stop.sessionId);
                            const row = { ...stop, lane, ...(created === undefined ? {} : { createdWorktrees: created }) };
                            return currentOnly ? modelNativeStop(row) : row;
                        });
                        for (const stop of nativeStops)
                            health.push({ scope: 'native-subagent-outcome', status: 'unsupported', reason: nativeOutcomeText(stop) });
                    }
                    nativeCount = { reestablished: windowView.nativeBaseline.reestablished, runtimeId: windowView.nativeBaseline.runtimeId, previousRuntimeId: windowView.nativeBaseline.previousRuntimeId };
                    health.push({ scope: 'native-count', status: 'current', reason: nativeCount.reestablished ? 're-established after runtime ' + String(nativeCount.previousRuntimeId) : null });
                }
                signal.throwIfAborted();
                const assignment = runtimeDocument.assignments.find(row => row.sessionId === sessionId), assignmentScope = assignment === undefined ? null : await effectiveScope(runtimeDocument, sessionId, view, signal);
                // This adapter was opened at Host mount and only reads an immutable value.
                // End the wait on abort without abandoning accepted writes or publishing a late cut.
                const grants = await waitForAbort(signal, () => ports.readPolicyGrants());
                signal.throwIfAborted();
                const managed = new Set([view.instance.ownerSessionId, ...runtimeDocument.assignments.filter(row => row.instrumentInstanceId === view.instance.instrumentInstanceId).map(row => row.sessionId)]);
                // Cache only the redacted program diagnostics on the separate automatic model cut.
                // Raw source history capture and the full Remote cut above remain unchanged.
                if (currentOnly) {
                    resources = resources.map(modelBackendDiagnostic);
                    worktreeBindings = worktreeBindings.map(row => ({ ...row, value: modelBackendDiagnostic(row.value) }));
                }
                const ticketCloseout = currentOnly && sessionId === view.instance.ownerSessionId && permission.kind === 'coordinator' && windowView !== null
                    ? ticketCloseoutAtCut(sessionId, view.instance.instrumentInstanceId, runtimeDocument, windowView, liveCut, windowView.S, team?.summary.role === 'lead') : undefined;
                const delivery = team?.summary.role === 'lead' && permission.kind === 'coordinator' && view.policy.features.windows.status === 'configured'
                    ? teamDeliveryAtCut(team, view.instance, runtimeDocument, windowView?.tickets, liveCut, true) : undefined;
                const renderedTeam = team?.summary.role === 'lead' && delivery !== undefined ? { ...team.summary, delivery } : team?.summary;
                const showMap = maps?.active && projectionOwner(view, sessionId, permission);
                const deliveryMap = showMap && (!currentOnly || view.policy.windows.injectT) ? await maps.view(view.policy.windows.ticketWindowSize) : undefined;
                if (maps?.active && records) {
                    const taskReferences = showMap
                        ? records.taskReferences.filter(row => !maps.includes(row.workflowId, row.localTicketId))
                        : records.taskReferences.map(row => maps.includes(row.workflowId, row.localTicketId) ? withoutMarker(row) : row);
                    records = Object.freeze({ ...records, taskReferences: Object.freeze(taskReferences),
                        summary: Object.freeze({ ...records.summary, totalTaskReferences: taskReferences.length }) });
                }
                const draft = { sessionId, caller, delegateRegistered, ownerDecisionPolicy, policyGrants: { ...grants, grants: grants.grants.filter(row => permission.kind === 'coordinator' ? managed.has(row.sessionId) : row.sessionId === sessionId) }, instance: view.instance, policy: view.policy, ...(assignment === undefined ? {} : { assignment: assignmentScope?.kind === 'assigned' ? { workflowId: assignmentScope.workflowId, ticketIds: assignmentScope.ticketIds } : { workflowId: assignment.workflowId, ticketIds: assignment.ticketIds } }), records, windows: windowView, resources, worktreeBindings, worktreeObservations, pendingRelease: pendingReleaseFor(records, windowView), nativeStops, ...(permission.kind === 'coordinator' ? { nativeExecutions } : {}), ...(nativeCount === undefined ? {} : { nativeCount }), ...(ticketCloseout === undefined ? {} : { ticketCloseout }),
                    ...(deliveryMap === undefined ? {} : { deliveryMap }), ...((currentOnly || deliveryMap !== undefined) && windowReadAt !== undefined ? { windowReadAt } : {}),
                    ...(renderedTeam === undefined ? {} : { team: renderedTeam, ...(currentOnly ? { teamToken: team.token } : {}) }),
                    capabilities: Object.entries(ports.capabilities).map(([key, status]) => ({ key, status, reason: status === 'unsupported' ? key + '-host-seam-unavailable' : null })), health };
                const value = observed ? draft : freeze(draft);
                await validateProjection(caller, value, permission, signal, currentOnly || observed);
                const dependencies = [...new Set([
                        ...(observed ? [sessionId] : []),
                        ...bindingRows.flatMap(row => [row.value.parentSessionId, row.value.plannedChildSessionId, ...(row.value.actualChildSessionId === null ? [] : [row.value.actualChildSessionId])]),
                        ...observationRows.map(row => row.value.creatorSessionId),
                        ...runtimeDocument.nativeExecutions.filter(row => row.instrumentInstanceId === view.instance.instrumentInstanceId).flatMap(row => [row.sessionId, row.parentSessionId]),
                    ])].sort();
                const liveToken = liveCut.token(dependencies);
                if (currentOnly && stateWriting(view.instance.instrumentInstanceId))
                    throw yieldToQueuedWrite;
                if (!teamCurrent() || liveToken !== captureLiveCut(view.instance.ownerSessionId).token(dependencies)
                    || observed && epoch !== project.epoch(view.instance.instrumentInstanceId)
                    || currentOnly && (sources.includes(null) || epoch !== modelEpoch.epoch(view.instance.instrumentInstanceId) || !sameSources(sources, sourceProof(view.instance, permission)))) {
                    if (attempt === 0)
                        continue;
                    throw new ControlsError('revision-conflict', 'projection sources changed during construction');
                }
                signal.throwIfAborted();
                if (observed) {
                    // Always run the full read above, including current native/physical facts,
                    // source health and the normal FIFO. This memo only interns its result.
                    const prior = observedProjections.get(projectionBase);
                    observedProjections.delete(projectionBase);
                    const reusable = liveCut.reusable && ownerDecisionPolicy.status !== 'unknown' && !health.some(row => row.status === 'unknown');
                    if (reusable && prior?.key === projectionKey && prior.liveToken === liveToken && sameObservedBody(observedContent(prior.value), observedContent(value))) {
                        observedProjections.set(projectionBase, prior);
                        return prior.value;
                    }
                    // The records producer already guarantees a detached, deeply frozen body.
                    const { records, ...other } = value;
                    const frozen = Object.freeze({ ...freeze(other), records });
                    if (reusable) {
                        observedProjections.set(projectionBase, { key: projectionKey, liveToken, dependencies, value: frozen });
                        // Keep this independent of the old full/model cache and bound retained graphs.
                        while (observedProjections.size > 16)
                            observedProjections.delete(observedProjections.keys().next().value);
                    }
                    return frozen;
                }
                const current = currentOnly ? { key: projectionKey, liveToken, dependencies, epoch, sources, history: undefined, observedAt: performance.now(),
                    ...(team === undefined ? {} : { teamToken: teamVersion(team) }),
                    eventDriven: liveCut.reusable && sources.every(proof => typeof proof === 'number') && resources.length === 0 && windowView?.S.countKnown === true
                        && ownerDecisionPolicy.status !== 'unknown' && !health.some(row => ['stale', 'unknown', 'unavailable', 'error', 'failed'].includes(row.status)) } : undefined;
                attachCurrentCut(value, current);
                if (!currentOnly)
                    project.record(projectionBase, epoch, view.instance.instrumentInstanceId);
                projectionCache.delete(projectionBase);
                projectionCache.set(projectionBase, { key: projectionKey, liveToken, dependencies, value, ...(current === undefined ? {} : { current }) });
                while (projectionCache.size > 64)
                    projectionCache.delete(projectionCache.keys().next().value);
                return value;
            }
            throw new ControlsError('revision-conflict', 'live projection sources did not stabilize');
        }).catch(error => { signal.throwIfAborted(); throw error; });
    }
    const activeSnapshot = async (caller, signal, timing, forceProjection) => {
        const read = () => snapshot(caller, caller.sessionId, signal, 'current', timing, forceProjection);
        const raw = await read().catch(error => {
            if (error !== yieldToQueuedWrite)
                throw error;
            signal.throwIfAborted();
            timing.requeue();
            // Re-enter only once, behind the already queued work. Use the same
            // signal and captured frontier; never start a fresh consumption budget.
            return read().catch(repeated => {
                if (repeated === yieldToQueuedWrite)
                    throw new ControlsError('revision-conflict', 'projection sources did not settle after one FIFO retry');
                throw repeated;
            });
        });
        timing.finishProjection();
        const view = await identity(caller, caller.sessionId, signal, false);
        const cut = verifiedCurrentCuts.get(raw), instanceId = view.instance.instrumentInstanceId;
        if (!teamModelAllowed(view, caller.sessionId))
            denied('collaboration is unavailable for this Team role');
        const withCut = (value, history) => attachCurrentCut(value, cut === undefined ? undefined : { ...cut, history, eventDriven: cut.eventDriven && typeof history === 'number' });
        // Remote snapshots retain their original diagnostics; automatic model context does not forward them.
        const current = { ...raw, health: raw.health.map(row => row.status === 'unknown' && PLUGIN_HEALTH_SCOPES.has(row.scope) ? { ...row, reason: row.scope + '-unavailable' } : row) };
        if (recordTool(current.policy) === 'decisions') {
            // Limit model delivery without changing the operator's full view or feature settings.
            return attachCurrentCut({ ...current, policy: { ...current.policy, decisionOnly: true } }, cut);
        }
        const records = current.records;
        if (!records || current.health.some(row => row.scope === 'history' && row.status === 'unknown'))
            return withCut(current);
        try {
            const history = await historyFor(view), proof = historyProof(instanceId);
            const rows = await history.activeContext(), included = new Set(rows.map(row => JSON.stringify([row.kind, row.recordId])));
            if (proof !== historyProof(instanceId))
                throw new ControlsError('revision-conflict', 'active-context source changed during read');
            const decisions = records.decisions.filter(row => row.value.pending === true || row.value.awaitingImplementation === true);
            // An opted-out (or mapped) view cannot reintroduce hidden rows via host T.
            const held = current.sessionId === current.instance.ownerSessionId && current.policy.windows.injectT && !current.deliveryMap
                && current.windows?.scope.kind === 'coordinator' ? current.windows.tickets.filter(row => row.held) : [];
            const required = new Set([...held.map(row => JSON.stringify([row.workflowId, row.localTicketId])),
                ...decisions.flatMap(row => (row.value.ticketIds ?? []).map(ticket => JSON.stringify([row.workflowId, ticket])))]);
            const requiredFlows = new Set([...held.map(row => row.workflowId), ...decisions.map(row => row.workflowId)]);
            const workflows = records.workflows.filter(row => requiredFlows.has(row.workflowId) || included.has(JSON.stringify(['workflow', row.workflowId])));
            const tickets = records.tickets.filter(row => required.has(JSON.stringify([row.workflowId, row.localTicketId])) || included.has(JSON.stringify(['ticket', JSON.stringify([row.workflowId, row.localTicketId])])));
            const taskReferences = records.taskReferences.filter(row => required.has(JSON.stringify([row.workflowId, row.localTicketId])) || included.has(JSON.stringify(['task-reference', JSON.stringify([row.workflowId, row.localTicketId])])));
            const contextConclusions = records.decisions.filter(row => row.value.pending !== true && row.value.awaitingImplementation !== true && (row.value.result != null || row.policySelection !== undefined) && included.has(JSON.stringify(['decision', JSON.stringify([row.workflowId, row.decisionId])]))).map(row => ({ decisionId: row.decisionId, workflowId: row.workflowId, result: row.value.result ?? null, references: row.provenance.references, ...(row.value.ticketIds === undefined ? {} : { ticketIds: row.value.ticketIds }), ...(row.policySelection === undefined ? {} : { policySelection: row.policySelection }), sourceRevision: row.revision, source: { kind: 'authored', domain: 'instruments', author: row.provenance.author, recordedAt: row.provenance.recordedAt } }));
            const statusCounts = records.summary.statusCounts.filter(row => workflows.some(w => w.workflowId === row.workflowId)).map(row => { const active = tickets.filter(ticket => ticket.workflowId === row.workflowId); return { ...row, unreported: active.filter(ticket => (ticket.value.statuses[row.axisKey] ?? []).length === 0).length, statuses: row.statuses.map(status => ({ ...status, count: active.filter(ticket => ticket.value.statuses[row.axisKey]?.includes(status.statusKey)).length })) }; });
            return withCut({ ...current, records: { ...records, workflows, tickets, taskReferences, decisions, summary: { ...records.summary, totalTickets: tickets.length, totalTaskReferences: taskReferences.length, statusCounts } },
                ...(taskReferences.length === records.taskReferences.length ? {} : { taskReferenceProgressCoverage: 'partial-current' }), contextConclusions }, proof);
        }
        catch (error) {
            signal.throwIfAborted();
            return withCut({ ...current, health: [...current.health, { scope: 'active-context', status: 'unknown', reason: modelDiagnosticCode(error, 'active-context-unavailable') }] });
        }
    };
    const consumption = new InstrumentConsumption({ ...(options.consumptionTimeoutMs === undefined ? {} : { timeoutMs: options.consumptionTimeoutMs }),
        onTiming: sample => ports.reportConsumptionTiming?.(sample),
        bindProgram: port => { consumptionProgram = port; }, readSnapshot: async (caller, signal, timing, forceProjection) => {
            const actual = callerFor(caller.principalId, caller.sessionId, ports.operatorPrincipal), value = await activeSnapshot(actual, signal, timing, forceProjection);
            const current = (await modelIdentity(actual, caller.sessionId, signal)).identity;
            if (current.instance.instrumentInstanceId !== caller.instrumentInstanceId || current.instance.ownerSessionId !== caller.ownerSessionId || canonical(current.instance) !== canonical(value.instance) || caller.scopeFingerprint !== sourceVersion(current.scope))
                throw new ControlsError('revision-conflict', 'consumption authorization binding changed');
            if (caller.sourceToken !== sourceVersion(value.ownerDecisionPolicy))
                throw new ControlsError('revision-conflict', 'owner policy source changed before consumption');
            assertProjectionScope(value, current.scope);
            const readScopes = current.scope.kind === 'coordinator' ? new Set(['records', 'windows', 'resources', 'worktree-bindings', 'active-context']) : new Set(['records', 'active-context']);
            if (value.health.some(row => row.status === 'unknown' && readScopes.has(row.scope)))
                throw new Error('current instrument sources could not be read');
            return attachCurrentCut({ ...value, authorizationScope: current.scope }, verifiedCurrentCuts.get(value));
        } });
    // Resource rejections in the tracked paths are raised before any write (unknown or foreign
    // resource, unsupported legacy action), so they settle like other pre-commit rejections.
    const preCommit = (error) => isPreCommitRejection(error) || error instanceof ResourceError || error instanceof LocalHandleReadUnavailable;
    const track = (instanceId, effect) => {
        const settle = stateWrite(instanceId);
        // Also invalidate after settlement: an earlier read may still be resolving identity
        // when this effect is queued and must not stamp the pre-commit state as fresh.
        const commit = queue.run(async () => { try {
            return await effect();
        }
        finally {
            settle();
        } });
        // The frontier guards reads against acknowledged-but-unpersisted writes. A command that
        // was rejected before its durable write claims nothing, so it must not degrade the next
        // snapshot to unknown durability. Real write outcomes stay unknown.
        consumptionProgram.trackCommit(instanceId, commit.then(() => undefined, error => { if (preCommit(error))
            return; throw error; }));
        return commit;
    };
    // Use from inside the permission FIFO when validation/preparation is pure and the
    // caller can identify the exact CAS. Register before issuing it; cancellation cannot
    // release the fence after dispatch or turn an uncertain outcome into a rejection of preparation.
    const committing = (instanceId, effect) => {
        const settle = stateWrite(instanceId);
        let resolve, reject;
        const commit = new Promise((ok, no) => { resolve = ok; reject = no; });
        consumptionProgram.trackCommit(instanceId, commit);
        void (async () => { try {
            resolve(await effect());
        }
        catch (error) {
            reject(error);
        }
        finally {
            settle();
        } })();
        return commit;
    };
    const consumptionIdentity = (caller, view, permission, ownerPolicy) => Object.assign({ principalId: caller.principalId, sessionId: view.association.sessionId, instrumentInstanceId: view.instance.instrumentInstanceId, ownerSessionId: view.instance.ownerSessionId }, { decisionOnly: recordTool(view.policy) === 'decisions', scopeFingerprint: sourceVersion(permission), sourceToken: sourceVersion(ownerPolicy) });
    // Observe only creation through the native tool pipeline (including PTC sub-dispatches).
    // Failed calls, entries into existing trees and unrecognized results write nothing.
    // An observation failure never replaces the native tool result.
    const observationLifetime = new AbortController();
    const nativeWorktreeKey = (creator, path) => JSON.stringify([creator, path]);
    const pendingNativeWorktrees = new Map();
    const replayRetryMs = 30_000;
    const observationReplays = new Map();
    const deferWorktreeReplay = (permit, agent, entry) => {
        entry.retryAfter = performance.now() + replayRetryMs;
        permit.retries.set(String(agent.id), new WeakRef(agent));
    };
    const revokeObservationReplay = (key) => {
        const permit = observationReplays.get(key);
        observationReplays.delete(key);
        permit?.controller.abort();
    };
    // Durable owner index for a session whose retained view is gone (for example after disposal).
    // It is not policy evidence; it only attributes a coverage gap to the right coordinator.
    const nativeExecutionOwners = new Map();
    const deliveryStarts = new Map();
    const lifecycleFlights = new Map();
    /** DSH publishes one start for each unique runId before its end. Capture that order
     * before any lookup can yield; a flight is retained only while local observers overlap.
     * This is an ordering fence, not permission to observe or to reuse a policy result. */
    const beginLifecycle = (event) => {
        if (event.kind === 'agent-status' || (event.kind !== 'agent-disposed' && !event.local))
            return undefined;
        const { sessionId, actualAgent } = event;
        let flight = lifecycleFlights.get(sessionId);
        if (flight === undefined) {
            flight = { pending: 0, disposed: new WeakSet() };
            lifecycleFlights.set(sessionId, flight);
        }
        const state = flight;
        state.pending++;
        const header = actualAgent?.session.header;
        if (event.kind === 'subagent-start' && actualAgent !== undefined && ports.liveAgent(sessionId) === actualAgent
            && header?.id === sessionId && header.origin === 'subagent' && typeof header.parentSession === 'string'
            && typeof event.runId === 'string' && event.runId.length > 0 && state.start?.runId !== event.runId) {
            const observedAt = Date.now(), ownerCreatedAt = ports.liveAgent(header.parentSession)?.session.header.createdAt;
            state.start = { agent: actualAgent, parentSessionId: header.parentSession, runId: event.runId, provider: event.provider, observedAt,
                ...(ownerCreatedAt === undefined ? {} : { delivery: { createdAt: header.createdAt, ownerCreatedAt, observedAt, runId: event.runId } }) };
        }
        if (event.kind === 'agent-disposed' && actualAgent !== undefined)
            state.disposed.add(actualAgent);
        const start = state.start;
        const pairedStart = event.kind === 'subagent-end' && start !== undefined && start.runId === event.runId && start.provider === event.provider
            && (actualAgent === undefined || actualAgent === start.agent) ? start : undefined;
        return { pairedStart, current: () => {
                if (state.start !== start)
                    return false;
                const live = ports.liveAgent(sessionId);
                if (event.kind === 'subagent-start')
                    return actualAgent !== undefined && live === actualAgent && !state.disposed.has(actualAgent);
                return actualAgent === undefined || live === undefined || live === actualAgent;
            }, finish: () => { if (--state.pending === 0)
                lifecycleFlights.delete(sessionId); } };
    };
    const markObservationFailure = (target, error) => {
        const owner = 'instanceId' in target, failures = owner ? observationFailures : unattributedObservationFailures;
        const key = owner ? target.instanceId : target.sessionId, reason = String(error).slice(0, 1024);
        if (failures.get(key) !== reason) {
            failures.set(key, reason);
            touchState(owner ? target.instanceId : undefined);
        }
    };
    const programAuthor = { kind: 'user', principalId: ports.operatorPrincipal, sessionId: null };
    const nativeExecutionFailures = new Map();
    /** Attribute a coverage gap to an already proved owner when the event itself lacks one;
     * an unknown owner stays unattributed rather than appearing on another owner's health row. */
    const markNativeExecutionFailure = (sessionId, error, ownerInstance) => {
        const owner = ownerInstance === undefined ? (cachedSessions.get(sessionId)?.instance.instrumentInstanceId ?? null) : ownerInstance;
        const reason = String(error).slice(0, 1024);
        const prior = nativeExecutionFailures.get(sessionId);
        if (prior?.owner === owner && prior.reason === reason)
            return;
        nativeExecutionFailures.set(sessionId, { owner, reason });
        const associated = cachedSessions.get(sessionId)?.instance.instrumentInstanceId;
        const nextInstance = owner ?? associated;
        const formerInstance = prior?.owner ?? associated;
        if (prior !== undefined && formerInstance !== undefined && formerInstance !== nextInstance)
            touchState(formerInstance);
        touchState(nextInstance);
    };
    const clearNativeExecutionFailure = (sessionId) => {
        const prior = nativeExecutionFailures.get(sessionId);
        if (prior === undefined)
            return;
        nativeExecutionFailures.delete(sessionId);
        touchState(prior.owner ?? cachedSessions.get(sessionId)?.instance.instrumentInstanceId);
    };
    /** First readable child header cwd. This is only the header source value: it does not
     * prove the child's actual initial/current directory or any tree use. */
    const nativeExecutionHeaderCwd = (agent) => {
        const cwd = agent.session.header.cwd;
        return typeof cwd === 'string' && isAbsolute(cwd) && normalize(cwd) === cwd && !/[\u0000-\u001f\u007f]/u.test(cwd) ? cwd : null;
    };
    /** Resolve the owner instrument instance from this runtime's retained session associations,
     * then from the live parent chain, then from the durable association. A missing view is an
     * observation failure, never a native-event failure. */
    const nativeExecutionViewFor = async (agent) => {
        const sessionId = String(agent.id), direct = cachedSessions.get(sessionId);
        if (direct !== undefined)
            return direct;
        const visited = new Set();
        let cursor = agent.session.header.parentSession;
        while (cursor !== undefined && !visited.has(cursor) && visited.size < 128) {
            visited.add(cursor);
            const retained = cachedSessions.get(cursor);
            if (retained !== undefined)
                return retained;
            cursor = ports.liveAgent(cursor)?.session.header.parentSession;
        }
        try {
            return await controls.readSession(ports.operatorPrincipal, sessionId);
        }
        catch {
            return undefined;
        }
    };
    const nativeExecutionEvent = (agent, view, kind, edge = {}) => {
        const header = agent.session.header;
        if (header.id !== agent.id || header.origin !== 'subagent')
            return null;
        const parent = header.parentSession;
        if (typeof parent !== 'string' || parent.length === 0)
            return null;
        const base = { sessionId: String(agent.id), parentSessionId: parent, instrumentInstanceId: view.instance.instrumentInstanceId, headerCwd: nativeExecutionHeaderCwd(agent) };
        if (kind === 'created')
            return { ...base, kind, createdAt: typeof header.createdAt === 'number' && Number.isSafeInteger(header.createdAt) && header.createdAt >= 0 ? header.createdAt : null };
        if (kind === 'start')
            return { ...base, kind, provider: typeof edge.provider === 'string' ? edge.provider : null, runId: typeof edge.runId === 'string' ? edge.runId : null };
        if (kind === 'end')
            return typeof edge.stopReason === 'string' ? { ...base, kind, outcome: edge.stopReason, runId: typeof edge.runId === 'string' ? edge.runId : null,
                ...(edge.pairedStart?.parentSessionId === parent ? { pairedStart: edge.pairedStart } : {}) } : null;
        return { ...base, kind };
    };
    const recordNativeExecution = async (view, event, current = () => true) => {
        const ingress = lifecycleFlights.get(event.sessionId)?.start;
        const proof = (event.kind === 'start' || event.kind === 'end' && event.pairedStart === ingress)
            && ingress?.runId === event.runId ? ingress?.delivery : undefined;
        // C writes follow the same optional-extension gate as worktree observations. Existing rows
        // remain readable; management-off adds or updates nothing and is not an observation failure.
        if (ports.readSessionPolicy === undefined && !view.policy.extensionEnabled)
            return;
        const eligible = async () => current() && await managingView(view, event.sessionId) && current();
        if (!await eligible())
            return;
        nativeExecutionOwners.set(event.sessionId, view.instance.instrumentInstanceId);
        try {
            await track(view.instance.instrumentInstanceId, async () => {
                if (!await eligible())
                    return;
                const saved = await update(old => {
                    if (!current())
                        return old;
                    const row = old.nativeExecutions.find(row => row.executionId === event.sessionId);
                    const next = applyNativeExecutionEvent(row, event, Date.now());
                    if (next === null)
                        return old;
                    return { ...old, nativeExecutions: row === undefined ? [...old.nativeExecutions, next] : old.nativeExecutions.map(row => row.executionId === next.executionId ? next : row) };
                }, eligible);
                if (proof && saved.nativeExecutions.some(row => row.sessionId === event.sessionId && row.runId === proof.runId)
                    && deliveryStarts.get(event.sessionId)?.runId !== proof.runId)
                    deliveryStarts.set(event.sessionId, proof);
                if (await eligible())
                    clearNativeExecutionFailure(event.sessionId);
            });
        }
        catch (error) {
            if (current())
                markNativeExecutionFailure(event.sessionId, error, view.instance.instrumentInstanceId);
        }
    };
    const nativeExecutionViewForInstance = (instanceId) => {
        for (const view of cachedSessions.values())
            if (view.instance.instrumentInstanceId === instanceId)
                return view;
        return undefined;
    };
    /**
     * A published `subagent/end` can arrive after its Agent was disposed, so the host event carries
     * no `actualAgent`. The durable owner row plus a retained SessionControlsView are enough to
     * record that same run; no row is created, no cold log is read and S/nativeStops/notifications
     * are untouched. Missing evidence or a run/owner conflict becomes an explicit native-executions
     * coverage gap for the row's owner, never a guessed outcome or another owner's health row.
     */
    const recordLateNativeExecutionEnd = async (event, current, pairedStart) => {
        const sessionId = event.sessionId;
        // Management off intentionally records nothing; it is not an observation failure.
        if (!await allowsCollaboration(sessionId, undefined, undefined, true) || ports.readSessionPolicy === undefined && !savedPolicy.extensionEnabled)
            return;
        const retained = cachedSessions.get(sessionId);
        if (retained !== undefined && !await managingView(retained, sessionId))
            return;
        try {
            const document = await load();
            if (!current())
                return;
            const row = document.nativeExecutions.find(execution => execution.executionId === sessionId);
            if (row === undefined) {
                markNativeExecutionFailure(sessionId, new ControlsError('association-conflict', 'native end has no durable execution row; outcome coverage is unknown'), retained?.instance.instrumentInstanceId ?? nativeExecutionOwners.get(sessionId) ?? null);
                return;
            }
            if (retained !== undefined && retained.instance.instrumentInstanceId !== row.instrumentInstanceId) {
                markNativeExecutionFailure(sessionId, new ControlsError('association-conflict', 'native end row and retained session view disagree on the owner instrument instance'), row.instrumentInstanceId);
                return;
            }
            const view = nativeExecutionViewForInstance(row.instrumentInstanceId);
            if (view === undefined) {
                markNativeExecutionFailure(sessionId, new ControlsError('unknown-session', 'native end owner view is unavailable; outcome coverage is unknown'), row.instrumentInstanceId);
                return;
            }
            await recordNativeExecution(view, { kind: 'end', sessionId: row.sessionId, parentSessionId: row.parentSessionId,
                instrumentInstanceId: row.instrumentInstanceId, headerCwd: row.headerCwd, outcome: event.stopReason, runId: event.runId ?? null,
                ...(pairedStart?.parentSessionId === row.parentSessionId ? { pairedStart } : {}) }, current);
        }
        catch (error) {
            if (current())
                markNativeExecutionFailure(sessionId, error, cachedSessions.get(sessionId)?.instance.instrumentInstanceId ?? nativeExecutionOwners.get(sessionId) ?? null);
        }
    };
    const recordNativeExecutionEdge = async (agent, kind, current, edge = {}) => {
        const sessionId = String(agent.id);
        if (!await allowsCollaboration(sessionId, undefined, undefined, true))
            return;
        try {
            const view = await nativeExecutionViewFor(agent);
            if (!current())
                return;
            if (view === undefined) {
                markNativeExecutionFailure(sessionId, new ControlsError('unknown-session', 'native execution owner association is unavailable'));
                return;
            }
            const event = nativeExecutionEvent(agent, view, kind, edge);
            if (event !== null)
                await recordNativeExecution(view, event, current);
        }
        catch (error) {
            if (current())
                markNativeExecutionFailure(sessionId, error);
        }
    };
    const stepPosition = (stepKey) => {
        if (stepKey === undefined)
            return { turn: null, step: null };
        const parts = stepKey.split(':'), turn = Number(parts[0]), step = Number(parts[1]);
        return { turn: Number.isSafeInteger(turn) ? turn : null, step: Number.isSafeInteger(step) ? step : null };
    };
    const applyObservationCheck = async (view, creator, input, signal, stillCurrent) => {
        if (signal.aborted || !stillCurrent())
            return;
        await track(view.instance.instrumentInstanceId, async () => {
            if (signal.aborted || !await managingView(view, creator, signal))
                return;
            const registry = await openObservations(view);
            if (!signal.aborted && await managingView(view, creator, signal))
                await registry.check(view.instance, programAuthor, input, () => !signal.aborted && stillCurrent());
        });
    };
    /** E2: prove the checkout with the authorized Git runner anchored at the owner session. A
     * creator child may already be disposed; the owner is the live anchor, and inspect carries no
     * workspace-write containment. Unknown stays unknown: no failure is reported as success. */
    const verifyWorktreeObservation = async (view, row, signal = observationLifetime.signal, stillCurrent = () => true) => {
        if (signal.aborted || !stillCurrent())
            return;
        const { observationId, value: { creatorSessionId: creator, path, callId: expectedCallId } } = row;
        const generation = { observationId, expectedCallId };
        try {
            if (!await managingView(view, creator, signal) || signal.aborted || !stillCurrent())
                return;
            const probe = await probeWorktree(ports.gitRunnerForSession(view.instance.ownerSessionId, signal), path, signal);
            if (!stillCurrent())
                return;
            if (!probe.exists) {
                await applyObservationCheck(view, creator, { ...generation, kind: 'absent' }, signal, stillCurrent);
                return;
            }
            if (probe.repositoryPath === null || probe.gitCommonDir === null || probe.gitDir === null || probe.pathIdentity === null || probe.headOid === null)
                throw new ControlsError('invalid-state', 'probe returned an incomplete identity');
            await applyObservationCheck(view, creator, { ...generation, kind: 'facts', facts: { repositoryPath: probe.repositoryPath, gitCommonDir: probe.gitCommonDir, gitDir: probe.gitDir, pathIdentity: probe.pathIdentity, branchRef: probe.branchRef, branchOid: probe.branchOid, headOid: probe.headOid } }, signal, stillCurrent);
        }
        catch (error) {
            if (signal.aborted || !stillCurrent())
                return;
            try {
                await applyObservationCheck(view, creator, { ...generation, kind: 'failed', diagnostic: String(error).slice(0, 1024) }, signal, stillCurrent);
            }
            catch (writeError) {
                if (!signal.aborted)
                    markObservationFailure({ instanceId: view.instance.instrumentInstanceId }, writeError);
            }
        }
    };
    /** E1: append the creation fact with the tool result, then verify asynchronously. The append is
     * awaited so the durable row exists before the result reaches the model; any failure is recorded
     * as an honest observation failure and never replaces or blocks the native tool result. */
    const recordWorktreeObservation = async (caller, exec, result, stepKey) => {
        if (caller.sessionId === null || result.isError || !isWorktreeCreationTool(exec.name))
            return;
        const creation = worktreeCreationFromValue(exec.name, result.value);
        if (creation === null)
            return;
        const creator = caller.sessionId, position = stepPosition(stepKey);
        const pendingKey = nativeWorktreeKey(creator, creation.path);
        pendingNativeWorktrees.set(pendingKey, (pendingNativeWorktrees.get(pendingKey) ?? 0) + 1);
        try {
            if (!await allowsCollaboration(creator, undefined, undefined, true))
                return;
            const input = { creatorSessionId: creator, callId: String(exec.callId), rootCallId: String(exec.rootCallId), turn: position.turn, step: position.step, ...creation };
            const view = await identity(caller, creator);
            if (ports.readSessionPolicy === undefined && !view.policy.extensionEnabled)
                return;
            const observation = await track(view.instance.instrumentInstanceId, async () => {
                if (!await managingView(view, creator))
                    return;
                const registry = await openObservations(view);
                if (await managingView(view, creator))
                    return registry.observe(view.instance, caller, input, 'program');
            });
            if (observation?.recorded)
                void verifyWorktreeObservation(view, observation.row);
        }
        catch (error) {
            // A failed append must stay visible: attribute it to the creator's instrument instance when
            // one is already known, otherwise to the creator session so an owner read can report it.
            if (!observationLifetime.signal.aborted && await allowsCollaboration(creator, undefined, undefined, true)) {
                const known = cachedSessions.get(creator)?.instance.instrumentInstanceId;
                markObservationFailure(known === undefined ? { sessionId: creator } : { instanceId: known }, error);
                // A failed live append is new relevant evidence, unlike ordinary log growth. A
                // later owner demand may recover the native result once it is in this live log.
                const permit = known === undefined ? undefined : observationReplays.get(known), agent = exec.agent;
                if (permit !== undefined && agent !== undefined && ports.liveAgent(creator) === agent) {
                    const entry = permit.creators.get(agent);
                    if (entry?.session === agent.session)
                        deferWorktreeReplay(permit, agent, entry);
                }
            }
        }
        finally {
            const remaining = pendingNativeWorktrees.get(pendingKey) - 1;
            if (remaining === 0)
                pendingNativeWorktrees.delete(pendingKey);
            else
                pendingNativeWorktrees.set(pendingKey, remaining);
        }
    };
    /** E4: recover lower-evidence creations from a live descendant's own log. First demand
     * considers live creators; thereafter only exact newly live sources and eligible retries run. */
    const replayWorktreeObservations = async (view, target) => {
        if (closing || !fullCollaboration(view.policy))
            return;
        const { instrumentInstanceId: key, ownerSessionId, controlWorkspaceId } = view.instance;
        const owner = ports.liveAgent(ownerSessionId);
        const sameOwner = (permit, current) => permit.owner === undefined ? current === undefined
            : current !== undefined && permit.owner.agent.deref() === current && permit.owner.session.deref() === current.session;
        let held = observationReplays.get(key);
        if (held !== undefined && (held.workspaceId !== controlWorkspaceId || !sameOwner(held, owner))) {
            revokeObservationReplay(key);
            held = undefined;
        }
        if (target !== undefined && held === undefined)
            return;
        if (target === undefined && held !== undefined && held.retries.size === 0)
            return;
        const permit = held ?? { workspaceId: controlWorkspaceId,
            owner: owner === undefined ? undefined : { agent: new WeakRef(owner), session: new WeakRef(owner.session) },
            controller: new AbortController(), creators: new WeakMap(), retries: new Map() };
        if (held === undefined)
            observationReplays.set(key, permit);
        const signal = AbortSignal.any([observationLifetime.signal, permit.controller.signal]);
        const ownerCurrent = () => !signal.aborted && sameOwner(permit, ports.liveAgent(ownerSessionId));
        const eligible = async () => {
            if (ownerCurrent() && await managingView(view, ownerSessionId, signal) && ownerCurrent())
                return true;
            // A stale flight cannot evict a fresh permit started after re-enable.
            if (observationReplays.get(key) === permit)
                revokeObservationReplay(key);
            return false;
        };
        const scan = async (agent) => {
            const creatorSessionId = String(agent.id);
            if (creatorSessionId === ownerSessionId || agent.session.header.origin !== 'subagent' || ports.liveAgent(creatorSessionId) !== agent)
                return;
            const prior = permit.creators.get(agent), session = agent.session;
            if (prior?.session === session && performance.now() < prior.retryAfter)
                return;
            const entry = { session, retryAfter: Infinity };
            permit.creators.set(agent, entry);
            permit.retries.delete(creatorSessionId);
            const previousReadFailure = observationReplayReadFailures.get(key)?.get(creatorSessionId);
            const current = () => ownerCurrent() && ports.liveAgent(creatorSessionId) === agent && agent.session === session && permit.creators.get(agent) === entry;
            const canObserveCreator = async () => {
                if (!current() || !await managingView(view, creatorSessionId, signal) || !current())
                    return false;
                const child = await controls.readSession(ports.operatorPrincipal, creatorSessionId, signal).catch(() => undefined);
                return child?.instance.instrumentInstanceId === key && current();
            };
            try {
                if (!await eligible() || !await canObserveCreator())
                    return;
                let facts;
                try {
                    facts = await ports.sessionFacts(creatorSessionId, signal, agent);
                }
                catch (error) {
                    if (!current() || !await eligible() || !await canObserveCreator())
                        return;
                    const failures = observationReplayReadFailures.get(key) ?? new Map();
                    const reason = String(error).slice(0, 1024), prior = failures.get(creatorSessionId);
                    failures.set(creatorSessionId, { reason });
                    observationReplayReadFailures.set(key, failures);
                    if (prior?.reason !== reason)
                        touchState(key);
                    deferWorktreeReplay(permit, agent, entry);
                    return;
                }
                if (!facts.live || !await eligible() || !await canObserveCreator())
                    return;
                const creations = scanObservedCreations(facts.events, creatorSessionId);
                const uniqueCalls = new Map(), lastPath = new Map();
                for (const [position, input] of creations.entries()) {
                    uniqueCalls.set(input.callId, uniqueCalls.has(input.callId) ? null : { input, position });
                    lastPath.set(input.path, position);
                }
                let complete = true;
                for (const [position, input] of creations.entries()) {
                    if (signal.aborted)
                        return;
                    const pendingKey = nativeWorktreeKey(creatorSessionId, input.path);
                    const stillCurrent = () => current() && !pendingNativeWorktrees.has(pendingKey);
                    const earlier = (callId) => {
                        const prior = uniqueCalls.get(callId);
                        return prior && uniqueCalls.get(input.callId) && prior.position < position ? prior.input : undefined;
                    };
                    // The snapshot never awaits replay. Queue admission here so a policy save cannot
                    // slip between eligibility and starting the observation's durable append.
                    const observation = await queue.run(async () => {
                        if (!await eligible() || !await canObserveCreator())
                            return;
                        const registry = await openObservations(view);
                        if (!await canObserveCreator())
                            return;
                        try {
                            return await registry.observe(view.instance, programAuthor, input, 'replay', { earlier, stillCurrent });
                        }
                        catch (error) {
                            // A conflicting entry cannot be replayed, but it does not invalidate
                            // an independent creation later in the same authorized event suffix.
                            if (!(error instanceof ControlsError) || !['operation-conflict', 'revision-conflict'].includes(error.code))
                                throw error;
                            if (await canObserveCreator() && !signal.aborted)
                                markObservationFailure({ instanceId: key }, error);
                        }
                    });
                    if (observation === undefined)
                        complete = false;
                    if (observation?.recorded) {
                        touchState(key);
                        // An older creation can be retained unverified, but a probe of today’s
                        // checkout cannot prove a pre-replacement generation.
                        if (lastPath.get(input.path) === position)
                            void verifyWorktreeObservation(view, observation.row, signal, stillCurrent);
                    }
                }
                // Clear only this creator's prior read failure, after proving that this exact
                // authorized replay processed the whole log without an unconfirmed append.
                if (complete && previousReadFailure !== undefined && await eligible() && await canObserveCreator()) {
                    const failures = observationReplayReadFailures.get(key);
                    if (failures?.get(creatorSessionId) === previousReadFailure) {
                        failures.delete(creatorSessionId);
                        if (failures.size === 0)
                            observationReplayReadFailures.delete(key);
                        touchState(key);
                    }
                }
            }
            catch (error) {
                if (current() && await eligible() && await canObserveCreator()) {
                    markObservationFailure({ instanceId: key }, error);
                    deferWorktreeReplay(permit, agent, entry);
                }
            }
        };
        if (target !== undefined) {
            await scan(target);
            return;
        }
        if (held === undefined) {
            for (const agent of ports.liveAgents()) {
                if (signal.aborted)
                    return;
                await scan(agent);
            }
            return;
        }
        for (const [sessionId, ref] of [...permit.retries]) {
            const agent = ref.deref();
            if (agent === undefined || ports.liveAgent(sessionId) !== agent) {
                permit.retries.delete(sessionId);
                continue;
            }
            await scan(agent);
        }
    };
    const directParentMessage = (exec) => {
        if (exec.name !== 'send_message' || !exec.agent)
            return false;
        const args = exec.arguments;
        if (!args || typeof args !== 'object' || Array.isArray(args))
            return false;
        const target = Object.getOwnPropertyDescriptor(args, 'agent_id');
        return !!target && Object.hasOwn(target, 'value') && typeof target.value === 'string' && exec.agent.session.header.origin === 'subagent' && exec.agent.session.header.parentSession === target.value;
    };
    // Advisory instruments never install native admission guards. Native permissions still apply.
    const guard = () => { };
    const notificationFlights = new Map();
    const notificationAttempts = new Set(), earlyNotificationCommits = new Map();
    const flushNotifications = (ownerSessionId, retryAccepted = false) => {
        const existing = notificationFlights.get(ownerSessionId);
        if (existing)
            return existing;
        const flight = (async () => {
            await ports.notificationObserverReady;
            const eligible = () => allowsCollaboration(ownerSessionId, cachedSessions.get(ownerSessionId)?.instance.controlWorkspaceId, notificationLifetime.signal);
            if (closing || notificationLifetime.signal.aborted || !await eligible())
                return;
            const attempted = new Set();
            while (!closing) {
                const current = await queue.run(async () => await eligible() ? load() : undefined);
                if (current === undefined)
                    return;
                const policy = await readSessionPolicy(ownerSessionId, notificationLifetime.signal);
                const mode = policy === undefined ? true : recordTool(policy);
                if (mode === false)
                    return;
                const rows = current.notifications.filter(n => n.ownerSessionId === ownerSessionId && (mode !== 'decisions' || n.notificationId.startsWith('decision:')) && !attempted.has(n.notificationId) && (n.state === 'pending' || retryAccepted && n.state === 'accepted'));
                if (rows.length === 0)
                    return;
                for (const intent of rows) {
                    if (!await eligible())
                        return;
                    attempted.add(intent.notificationId);
                    notificationAttempts.add(intent.notificationId);
                    let receipt;
                    try {
                        receipt = await ports.notifyOwner({ notificationId: intent.notificationId, ownerSessionId: intent.ownerSessionId, instrumentInstanceId: intent.instrumentInstanceId, businessRevision: intent.businessRevision, authorPrincipalId: intent.authorPrincipalId }, notificationLifetime.signal);
                    }
                    catch {
                        notificationAttempts.delete(intent.notificationId);
                        earlyNotificationCommits.delete(intent.notificationId);
                        return;
                    }
                    if (receipt.status !== 'accepted' || receipt.messageId === null) {
                        notificationAttempts.delete(intent.notificationId);
                        earlyNotificationCommits.delete(intent.notificationId);
                        return;
                    }
                    try {
                        await queue.run(async () => {
                            if (!await eligible())
                                return;
                            await update(old => {
                                const committed = earlyNotificationCommits.get(intent.notificationId) === receipt.messageId;
                                return { ...old, notifications: old.notifications.map(n => n.notificationId === intent.notificationId && n.state !== 'consumed' ? { ...n, state: committed ? 'consumed' : 'accepted', messageId: receipt.messageId } : n) };
                            }, eligible);
                        });
                    }
                    finally {
                        notificationAttempts.delete(intent.notificationId);
                        earlyNotificationCommits.delete(intent.notificationId);
                    }
                }
            }
        })();
        notificationFlights.set(ownerSessionId, flight);
        void flight.finally(() => { notificationFlights.delete(ownerSessionId); }).catch(() => undefined);
        return flight;
    };
    const scheduleNotification = (ownerSessionId, retryAccepted = false) => { void flushNotifications(ownerSessionId, retryAccepted).catch(() => undefined); };
    /**
     * One wake per terminal-outcome item through the existing notification path. The durable row is
     * also the dedup ledger: the item key is the child session id + turn (+ runId when the host gave
     * one), so a repeated observation, a plugin hot reload or a DSH restart reuses the stored row
     * instead of reporting the same failed turn again.
     */
    const reportNativeStop = (event) => queue.run(async () => {
        const view = cachedSessions.get(event.ownerSessionId);
        if (view === undefined)
            return;
        const stop = event.item;
        const observationStillAdmitted = () => event.nativeAdmission?.stillCurrent() !== false;
        const formerRunWorkspace = event.nativeAdmission?.formerRunWorkspaceId ?? null;
        const eligible = async () => {
            if (!observationStillAdmitted() || !await managingView(view, event.ownerSessionId) || !observationStillAdmitted())
                return false;
            // Native provenance is scoped to this exact effect. Do not ask a same-id replacement
            // (or an unreadable cold log) to authorize the already observed former run.
            return (formerRunWorkspace === null ? await managingView(view, stop.sessionId) : formerRunWorkspace === view.instance.controlWorkspaceId) && observationStillAdmitted();
        };
        if (!await eligible())
            return;
        const notificationId = 'native-stop:' + stop.itemId;
        await update(old => old.notifications.some(n => n.notificationId === notificationId) ? old : { ...old, notifications: [...old.notifications, { notificationId, instrumentInstanceId: view.instance.instrumentInstanceId, ownerSessionId: view.instance.ownerSessionId, businessRevision: view.documentRevision, authorPrincipalId: 'program:native-outcome', state: 'pending', messageId: null }] }, eligible);
        if (observationStillAdmitted())
            scheduleNotification(event.ownerSessionId);
    });
    const baselines = new Map();
    // A publication slot belongs to an exact Agent/Session and a monotonically admitted position.
    let stepSerial = 0;
    const snapshotSteps = new WeakMap();
    const sameSnapshot = (a, b) => a === b || a.id === b.id && canonical({ source: a.source, content: a.content }) === canonical({ source: b.source, content: b.content });
    const discardSessionPresentation = (sessionId) => {
        const suffix = ',' + JSON.stringify(sessionId) + ']';
        for (const key of baselines.keys())
            if (key.endsWith(suffix))
                baselines.delete(key);
        for (const [key, entry] of projectionCache)
            if (entry.value.sessionId === sessionId)
                projectionCache.delete(key);
        for (const key of preparedCuts.keys())
            if (key.endsWith(suffix))
                preparedCuts.delete(key);
    };
    const failureReason = (error) => error instanceof ControlsError ? error.code : error instanceof ResourceError ? error.code : 'internal-error';
    const prepare = async (caller, stepKey, signal, acceptedMessages = []) => {
        signal.throwIfAborted();
        const sessionId = caller.sessionId, agent = sessionId === null ? undefined : ports.liveAgent(sessionId);
        if (sessionId === null || agent === undefined)
            return [];
        const session = agent.session, identityKey = JSON.stringify([caller.principalId, sessionId]);
        const previousStep = snapshotSteps.get(agent);
        if (previousStep?.session === session) {
            const older = stepPosition(stepKey), latest = stepPosition(previousStep.key);
            if (older.turn !== null && latest.turn !== null && (older.turn < latest.turn || older.turn === latest.turn && older.step !== null && latest.step !== null && older.step < latest.step))
                return [];
        }
        const step = previousStep?.key === stepKey && previousStep.session === session ? previousStep : { key: stepKey, session, published: false };
        snapshotSteps.set(agent, step);
        delete step.approved;
        delete step.pointer;
        const stillCurrent = () => !closing && snapshotSteps.get(agent) === step && ports.liveAgent(sessionId) === agent && agent.session === session;
        const eligible = () => allowsCollaboration(sessionId, undefined, signal);
        const readRegisteredOwner = async () => {
            if (ports.readPreparedOwnerCut === undefined || caller.kind !== 'agent' || caller.principalId !== 'agent:' + sessionId)
                return undefined;
            if (!stillCurrent())
                return null;
            const cut = await ports.readPreparedOwnerCut(agent, signal);
            signal.throwIfAborted();
            if (!stillCurrent())
                return null;
            if (cut === undefined || cut === null)
                return cut;
            const view = policyView(cut);
            if (cut.association.sessionId !== sessionId || cut.association.parentSessionId !== null || cut.instance.ownerSessionId !== sessionId
                || cut.association.instrumentInstanceId !== cut.instance.instrumentInstanceId || cut.policy.controlWorkspaceId !== cut.instance.controlWorkspaceId
                || !isCollaborating(cut.policy) || !isCollaborating(view.policy))
                return null;
            rememberView(sessionId, view);
            return view;
        };
        const onSurface = (message) => {
            try {
                return ports.snapshotVisible?.(caller, agent, message) === true;
            }
            catch {
                return false;
            }
        };
        const sameSessionPresentation = (prior) => prior?.agent === agent && prior.session === session ? prior : undefined;
        let decisionOnly = false;
        const install = (text, baselineKey, instanceId, freshness, actionKey, guidance) => {
            signal.throwIfAborted();
            if (!stillCurrent())
                return [];
            const approve = (candidate, full) => {
                const { message, anchor } = candidate;
                // Recheck after any outer middleware awaits. Once selected, the full variant
                // stays selected for this step and still needs an actual append to be promoted.
                let restored = false;
                const fallback = anchor && full ? { full, recheck: () => {
                        if (!restored && onSurface(anchor))
                            return message;
                        if (!restored) {
                            restored = true;
                            presentation.pending = { scopeKey: baselineKey, message: full, text, actionKey, guidance };
                        }
                        return full;
                    } } : undefined;
                step.approved = { message, ...(fallback && { fallback }), ...(instanceId === undefined ? {} : { instanceId }),
                    epoch: snapshotAuthority.epoch(instanceId), ...(freshness === undefined ? {} : { freshness }) };
                step.published = true;
            };
            const prior = baselines.get(identityKey);
            const presentation = sameSessionPresentation(prior) ?? { agent, session };
            if (prior !== undefined && prior !== presentation)
                baselines.delete(identityKey);
            const pending = presentation.pending;
            const promoted = pending !== undefined && onSurface(pending.message);
            if (promoted) {
                presentation.visible = pending;
                delete presentation.pending;
            }
            // An exact candidate already in this assembly may be retained, but it is not
            // yet proof of delivery. Never resurrect an earlier visible body after a different
            // accepted current body has superseded it.
            const matches = (candidate) => candidate?.scopeKey === baselineKey && candidate.guidance === guidance
                && candidate.actionKey === actionKey && (actionKey !== undefined || candidate.text === text);
            const exact = (candidate) => matches(candidate) && candidate.text === text
                && (!candidate.anchor || onSurface(candidate.anchor)) ? candidate : undefined;
            const supplied = exact(pending) ?? exact(presentation.visible);
            if (supplied && acceptedMessages.some(message => sameSnapshot(message, supplied.message))) {
                approve(supplied, supplied.anchor ? ports.makeSnapshotMessage(text, decisionOnly) : undefined);
                return [];
            }
            const visible = presentation.visible;
            // A facts-only append must never become the proof of its own missing guidance.
            // Check both messages on the actual surface, including when actionKey is unchanged.
            const visiblePair = visible?.scopeKey === baselineKey && visible.guidance === guidance
                && (promoted || onSurface(visible.message)) && (!visible.anchor || onSurface(visible.anchor));
            if (visiblePair && matches(visible))
                return [];
            if (step.published)
                return [];
            const full = ports.makeSnapshotMessage(text, decisionOnly);
            const anchor = visiblePair && guidance ? visible.anchor ?? visible.message : undefined;
            const message = anchor ? ports.makeSnapshotMessage(text.slice(guidance.length), decisionOnly) : full;
            presentation.pending = { scopeKey: baselineKey, message, text, actionKey, guidance, ...(anchor && { anchor }) };
            baselines.set(identityKey, presentation);
            approve(presentation.pending, full);
            try {
                ports.reportConsumptionActivity?.('candidates');
            }
            catch { /* A prepared message is not proof of append. */ }
            return [message];
        };
        const isVerifiedOwner = async () => {
            try {
                return (await ports.authority.resolveSession(sessionId, signal))?.kind === 'owner';
            }
            catch {
                signal.throwIfAborted();
                return false;
            }
        };
        // Unproved child scopes cannot trigger a snapshot, even in a failure path.
        const deliverOwnerFailure = async (error) => {
            // A known live root can receive a fact-free failure even if its identity store is down.
            const nativeRoot = session.header.origin !== 'subagent' && session.header.parentSession === undefined;
            if (!(nativeRoot || await isVerifiedOwner()) || !await eligible())
                return [];
            const policy = await readSessionPolicy(sessionId, signal);
            if (policy && !recordTool(policy))
                return [];
            decisionOnly = policy !== undefined && recordTool(policy) === 'decisions';
            if (decisionOnly)
                return install('Decision state unavailable. Read workflows_decision before acting.', 'decision-unavailable|' + identityKey);
            return install('Instrument context unavailable: ' + failureReason(error) + '. Accepted business input is retained; missing facts are not execution capacity or business completion proof.', 'unavailable|' + identityKey);
        };
        let view, permission;
        try {
            const registered = await readRegisteredOwner();
            if (registered === null) {
                if (stillCurrent())
                    discardSessionPresentation(sessionId);
                return [];
            }
            if (registered !== undefined)
                view = registered;
            else {
                if (!await eligible()) {
                    if (stillCurrent())
                        discardSessionPresentation(sessionId);
                    return [];
                }
                const saved = await controls.readPolicy(caller.principalId);
                if (!saved.extensionEnabled && !cachedSessions.has(sessionId))
                    return [];
                try {
                    view = await identity(caller, sessionId, signal, false);
                }
                catch (error) {
                    // Only an actual owner needing its initial association may enter the mutation FIFO here.
                    if (!(error instanceof ControlsError) || error.code !== 'unknown-session' || !await isVerifiedOwner())
                        throw error;
                    view = await identity(caller, sessionId, signal);
                }
            }
            permission = await scope(caller.principalId, sessionId, view, signal);
        }
        catch (error) {
            signal.throwIfAborted();
            return deliverOwnerFailure(error);
        }
        const owner = sessionId === view.instance.ownerSessionId && permission.kind === 'coordinator';
        const recordMode = recordTool(view.policy);
        if (!recordMode) {
            discardSessionPresentation(sessionId);
            return [];
        }
        decisionOnly = recordMode === 'decisions';
        const assigned = sessionId !== view.instance.ownerSessionId && permission.kind === 'assigned' && permission.workflowId !== null && permission.ticketIds.length > 0;
        if (!stillCurrent())
            return [];
        if (!teamModelAllowed(view, sessionId)) {
            discardSessionPresentation(sessionId);
            return [];
        }
        if (!owner && (decisionOnly || !assigned)) {
            baselines.delete(identityKey);
            return [];
        }
        // Read-only source sample. Full-body publication checks it again across the authority fence.
        const ownerDecisionPolicy = await readOwnerPolicy(view, signal);
        const key = consumptionIdentity(caller, view, permission, ownerDecisionPolicy);
        const instanceId = view.instance.instrumentInstanceId;
        const team = decisionOnly ? undefined : readTeamAt(view, sessionId, 'compact');
        // Bind guidance to effective permissions, not a global revision, viewer settings or live usage.
        const limits = !owner || decisionOnly || !view.policy.features.windows.requested ? null :
            [view.policy.windows.injectT ? view.policy.windows.ticketWindowSize : null, team?.summary.role === 'lead' ? null : view.policy.windows.runningSubagentLimit];
        const baselineKey = JSON.stringify([key.principalId, key.sessionId, key.instrumentInstanceId, key.ownerSessionId, view.instance.controlWorkspaceId, key.scopeFingerprint, decisionOnly, view.policy.tools,
            owner ? key.sourceToken : null, view.policy.features, view.policy.pendingDecisions, limits, owner && !decisionOnly && view.policy.windows.injectT]);
        // Source-proof cache policy is independent of whether the previous read was publishable.
        const projectionKey = currentProjectionKey(view, permission, ownerDecisionPolicy, teamVersion(team));
        const prepareEpoch = modelEpoch.epoch(instanceId);
        const initialLive = captureModelLiveCut(view.instance.ownerSessionId, decisionOnly);
        const priorCut = preparedCuts.get(identityKey);
        const initialSources = sourceProof(view.instance, permission, decisionOnly), initialHistory = decisionOnly ? undefined : historyProof(instanceId);
        const refreshMapped = owner && !decisionOnly && view.policy.windows.injectT && (await deliveryBindings(view.instance, signal))?.active;
        const held = !refreshMapped && priorCut !== undefined && priorCut.key === projectionKey && priorCut.epoch === prepareEpoch && !stateWriting(instanceId) && (decisionOnly || !historyFailures.has(instanceId))
            && (priorCut.failure === true || !initialSources.includes(null) && initialHistory !== null)
            && sameSources(priorCut.sources, initialSources) && initialHistory === priorCut.history
            && priorCut.liveToken === initialLive.token(priorCut.dependencies)
            && (priorCut.eventDriven || performance.now() - priorCut.observedAt < reconciliationMs) ? consumption.prepared(key) : null;
        if (held === null)
            preparedCuts.delete(identityKey);
        if (held !== null) {
            try {
                ports.reportConsumptionTiming?.({ mode: 'prepared-cache', outcome: held.fresh ? 'current' : 'degraded' });
            }
            catch { /* Reporting cannot fence publication. */ }
        }
        const result = held === null ? await consumption.readForConsumption(key, signal) : null;
        if (result?.reason === 'superseded-read' || !stillCurrent())
            return [];
        const failed = result === null ? held.failed : result.snapshot === undefined;
        const cut = failed ? undefined : held !== null ? priorCut : result?.snapshot === undefined ? undefined : verifiedCurrentCuts.get(result.snapshot);
        const text = result === null ? held.text : result.text ?? consumption.cachedText(key);
        const reason = result === null ? held.reason : result.reason;
        const actionKey = result === null ? held.actionKey : result.actionKey;
        const guidance = result === null ? held.guidance : result.guidance;
        const publish = async () => {
            if (!stillCurrent() || authorityWriting(instanceId))
                return [];
            const epoch = snapshotAuthority.epoch(instanceId);
            if (!await allowsView(view, sessionId, signal)) {
                if (stillCurrent())
                    discardSessionPresentation(sessionId);
                return [];
            }
            if (!failed && key.sourceToken !== sourceVersion(await readOwnerPolicy(view, signal)))
                return [];
            // Do not use the pre-read cut here: both current authorization and its source
            // are rechecked after the independent owner-policy observation and any body read.
            const registered = await readRegisteredOwner();
            if (registered === null) {
                if (stillCurrent())
                    discardSessionPresentation(sessionId);
                return [];
            }
            const current = registered === undefined ? await modelIdentity(caller, sessionId, signal)
                : { view: registered, identity: { scope: await scope(caller.principalId, sessionId, registered, signal) } };
            if (!teamModelAllowed(current.view, sessionId) || !decisionOnly && teamVersion(readTeamAt(current.view, sessionId, 'compact')) !== teamVersion(team))
                return [];
            if (authorityWriting(instanceId) || epoch !== snapshotAuthority.epoch(instanceId) || !stillCurrent()
                || current.view.policy.configurationRevision !== view.policy.configurationRevision
                || canonical(current.view.instance) !== canonical(view.instance) || sourceVersion(current.identity.scope) !== key.scopeFingerprint)
                return [];
            if (!failed && currentProjectionKey(current.view, current.identity.scope, ownerDecisionPolicy, teamVersion(team)) !== projectionKey)
                return [];
            if (assigned || owner && !decisionOnly)
                step.pointer = { instanceId, epoch, signal, coordinator: owner };
            const latestLive = captureModelLiveCut(view.instance.ownerSessionId, decisionOnly), latestEpoch = modelEpoch.epoch(instanceId);
            const latestSources = sourceProof(view.instance, permission, decisionOnly), latestHistory = decisionOnly ? undefined : historyProof(instanceId);
            if (cut !== undefined && (cut.key !== projectionKey || cut.liveToken !== latestLive.token(cut.dependencies) || stateWriting(instanceId) || !decisionOnly && cut.eventDriven && historyFailures.has(instanceId)
                || cut.epoch !== latestEpoch || !sameSources(cut.sources, latestSources)
                || typeof cut.history === 'number' && cut.history !== latestHistory))
                return [];
            // A cache hit is not a refresh. Fallback uses the instant the body was actually
            // observed, even if a different request reused the inner cache before publication.
            if (result !== null) {
                preparedCuts.delete(identityKey);
                if (cut !== undefined)
                    preparedCuts.set(identityKey, cut);
                else if (failed && prepareEpoch === latestEpoch && sameSources(initialSources, latestSources) && initialHistory === latestHistory) {
                    const dependencies = priorCut?.dependencies ?? [], liveToken = initialLive.token(dependencies);
                    if (liveToken === latestLive.token(dependencies))
                        preparedCuts.set(identityKey, { key: projectionKey, epoch: prepareEpoch,
                            sources: initialSources, history: initialHistory, liveToken, dependencies, observedAt: performance.now(), eventDriven: false, failure: true });
                }
                while (preparedCuts.size > 64)
                    preparedCuts.delete(preparedCuts.keys().next().value);
            }
            // A pure read timeout establishes no new facts. Keep its retry/health state,
            // never supersede a visible baseline or publish a cold timeout diagnostic.
            if (text === null || reason === 'consumption-timeout')
                return [];
            try {
                return install(text, baselineKey, instanceId, cut === undefined ? undefined : { cut, instance: view.instance, permission, ownerPolicy: ownerDecisionPolicy }, actionKey, guidance);
            }
            catch (error) {
                signal.throwIfAborted();
                return install('Instrument snapshot exceeds its representation boundary. Current detail is unknown here, not zero or release proof. Accepted business input is retained; use instrument tools for detail.', baselineKey, instanceId);
            }
        };
        // Final read-only authorization is fenced against writes without waiting on unrelated FIFO work.
        try {
            return await publish();
        }
        catch (error) {
            signal.throwIfAborted();
            return owner ? deliverOwnerFailure(error) : [];
        }
    };
    // No registration, history capture or instrument projection on the grant lookup path.
    const withDeliveryContext = (caller, sessionId, signal, write, effect, activateWorkspace) => {
        const queuedAt = performance.now();
        const execute = async () => {
            try {
                ports.reportDeliveryWait?.(performance.now() - queuedAt);
            }
            catch { /* A diagnostic sink cannot alter the grant or block a receipt. */ }
            const conflict = () => { throw new ControlsError('revision-conflict', 'delivery view changed'); };
            const readAuthority = async () => {
                const agent = ports.liveAgent(sessionId), session = agent?.session;
                if (caller.kind === 'agent' && !agent)
                    denied('live delivery reader required');
                await check(caller, sessionId, signal, false);
                const registered = await controls.readSession(caller.principalId, sessionId, signal).catch(async (error) => {
                    // Only explicit receiver activation may register a live root predating
                    // collaboration. List, settings, stale tool calls and replays are reads here.
                    if (!(error instanceof ControlsError) || error.code !== 'unknown-session' || !write || !activateWorkspace
                        || caller.kind !== 'agent' || caller.sessionId !== sessionId || !agent || session?.header.origin === 'subagent')
                        throw error;
                    const policy = await readSessionPolicy(sessionId, signal);
                    if (!fullCollaboration(policy) || policy.controlWorkspaceId !== activateWorkspace || policy.tools.record !== true
                        || agent.session !== session || ports.liveAgent(sessionId) !== agent)
                        throw error;
                    return ensureSession(caller.principalId, sessionId, signal);
                });
                const view = policyView(registered);
                const { instance, policy, association } = view;
                const { ownerSessionId: owner, instrumentInstanceId: key } = instance;
                const epoch = snapshotAuthority.epoch(key), modeEpoch = ports.deliveryModeEpoch?.(owner);
                const coordinator = decisionOwner(view, sessionId);
                if (!fullCollaboration(policy) || !policy.workspaceVerified || caller.kind === 'agent' && policy.tools.record !== true
                    || !coordinator && (caller.kind === 'user' || association.parentSessionId !== owner))
                    denied('delivery unavailable');
                if (ports.readSessionPolicy) {
                    const current = await readSessionPolicy(sessionId, signal);
                    if (!fullCollaboration(current) || current.controlWorkspaceId !== instance.controlWorkspaceId
                        || current.configurationRevision !== policy.configurationRevision || caller.kind === 'agent' && current.tools.record !== true)
                        conflict();
                }
                const root = ports.liveAgent(owner), rootSession = root?.session;
                const header = rootSession?.header ?? (await ports.sessionFacts(owner, signal)).header;
                if (header.id !== owner || header.origin === 'subagent')
                    denied('delivery owner unavailable');
                const ownerCreatedAt = header.createdAt, actorCreatedAt = session?.header.createdAt ?? ownerCreatedAt;
                const leadRef = deliveryMemberRef(key, owner, ownerCreatedAt);
                const actorRef = coordinator ? leadRef : deliveryMemberRef(key, sessionId, actorCreatedAt);
                const permission = coordinator ? { kind: 'coordinator' } : await scope(caller.principalId, sessionId, view, signal);
                if (!coordinator && (!session || permission.kind !== 'assigned' || !permission.ticketIds.length))
                    denied('delivery assignment required');
                if (!root && !await ports.deliveryOrdinary?.(owner, signal, ownerCreatedAt))
                    denied('ordinary session required');
                const proof = sourceVersion([caller, instance, association, policy.configurationRevision, leadRef, actorRef, permission, epoch, modeEpoch]);
                const current = () => {
                    signal.throwIfAborted();
                    if (closing || authorityWriting(key) || snapshotAuthority.epoch(key) !== epoch || ports.deliveryModeEpoch?.(owner) !== modeEpoch
                        || ports.liveAgent(sessionId) !== agent || agent?.session !== session || ports.liveAgent(owner) !== root || root?.session !== rootSession
                        || rootSession && (rootSession.header.id !== owner || rootSession.header.createdAt !== ownerCreatedAt)
                        || session && (session.id !== sessionId || session.header.id !== sessionId || session.header.createdAt !== actorCreatedAt
                            || !coordinator && (session.header.origin !== 'subagent' || session.header.parentSession !== owner)))
                        conflict();
                    const mode = readTeamAt(view, sessionId);
                    if (mode && (root || mode.summary.role !== 'unknown'))
                        denied('ordinary session required');
                };
                current();
                return { view, permission, coordinator, leadRef, actorRef, ownerCreatedAt, proof, current };
            };
            const before = await readAuthority();
            let open = true;
            let checkFacts, recheckDirectory;
            const current = () => {
                try {
                    before.current();
                    return checkFacts?.() ?? true;
                }
                catch {
                    return false;
                }
            };
            const verify = async () => {
                signal.throwIfAborted();
                if (!open || (await readAuthority()).proof !== before.proof)
                    conflict();
                if (recheckDirectory && !await recheckDirectory())
                    conflict();
                before.current();
                if (checkFacts && !checkFacts())
                    conflict();
            };
            try {
                const { view, coordinator, leadRef, actorRef, ownerCreatedAt, proof } = before;
                const maps = await deliveryBindings(view.instance, signal);
                const result = await effect({ instance: view.instance, coordinator, leadRef, actorRef, ownerCreatedAt, proof, verify, current,
                    modelInboxAllowed: view.policy.tools.record === true,
                    injectT: coordinator && view.policy.windows.injectT && !maps?.active,
                    async facts(purpose) {
                        await verify();
                        const records = await instruments.readCurrent(caller.principalId, sessionId, signal);
                        assertProjectionScope({ records, windows: null }, before.permission);
                        const leases = await windowsProgram.readTicketLeasesAtCut(view, signal);
                        const handles = deliveryHandles(maps?.active ? { ...records,
                            taskReferences: records.taskReferences.map(row => maps.includes(row.workflowId, row.localTicketId) ? withoutMarker(row) : row),
                        } : records, leases);
                        const executions = coordinator ? (await load(signal)).nativeExecutions : [];
                        const roster = await deliveryRoster({ ...before, instance: view.instance }, ports, sessionId, signal, executions, deliveryStarts);
                        // The FIFO holds local writers; externally observed identity, native status and
                        // provider health can still change. A delivery-table CAS is not an input here.
                        const { ownerSessionId, controlWorkspaceId, instrumentInstanceId } = view.instance;
                        const sources = () => ports.consumptionStorageProof?.(instrumentInstanceId, false, controlWorkspaceId) ?? [];
                        // Historical mail links depend on the creation-bound directory, handles and
                        // leases, not live S. In particular a cold owner may hydrate its counter
                        // while we read the original. Keep the independent directory recheck below.
                        const live = () => purpose === 'mail' ? undefined
                            : coordinator ? captureLiveCut(ownerSessionId).token([]) : ports.liveAgent(sessionId)?.status;
                        const token = live(), storage = sources(), epoch = modelEpoch.epoch(instrumentInstanceId);
                        // Unlike CAS-time checks, a staged publication no longer owns the FIFO.
                        checkFacts = () => (open || !stateWriting(instrumentInstanceId) && epoch === modelEpoch.epoch(instrumentInstanceId))
                            && token === live() && sameSources(storage, sources());
                        recheckDirectory = roster.recheck;
                        before.current();
                        return { context: { coordinator, leadRef, actorRef, scopeToken: proof, handles,
                                members: roster.rows, known: roster.known, running: roster.running, now: now() }, members: roster.members };
                    },
                    async commit(issue) {
                        if (!write)
                            denied('read-only delivery scope');
                        await verify();
                        before.current();
                        return committing(view.instance.instrumentInstanceId, issue);
                    },
                });
                await verify();
                return result;
            }
            finally {
                open = false;
            }
        };
        return write ? queue.run(execute) : modelReadOrder(signal, execute);
    };
    const facade = {
        // Declaration hint only. Policy publication may already own the FIFO; the
        // actual call still needs the full current lineage and grant check above.
        async deliveryAssigned(sessionId, ownerSessionId, signal) {
            const doc = await load(signal);
            return doc.assignments.some(row => row.sessionId === sessionId && row.parentSessionId === ownerSessionId && row.ticketIds.length > 0);
        },
        withDeliveryContext,
        async serializePolicyPermission(effect, options) {
            if (options?.explicitWrite === true) {
                // A queued permission command may write until its recheck proves otherwise.
                // Fence readers while pending without dirtying their verified epoch on a no-op.
                const release = holdState();
                return queue.run(async () => {
                    try {
                        return await effect(async (write) => {
                            // The full read exposes grants and their CAS revision; the automatic body
                            // depends on effective policy, and only on this store's healthy availability.
                            project.touch();
                            try {
                                return await writeSnapshotAuthority(new Set([undefined]), write);
                            }
                            finally {
                                project.touch();
                            }
                        });
                    }
                    finally {
                        release();
                    }
                });
            }
            const settle = stateWrite();
            return queue.run(async () => { try {
                return await effect();
            }
            finally {
                settle();
            } });
        },
        async readPolicy(caller, signal) { await check(caller, caller.kind === 'agent' ? caller.sessionId ?? undefined : undefined, signal); return controls.readPolicy(caller.principalId); },
        async savePolicy(caller, intent, expectedRevision, signal) {
            await check(caller, undefined, signal);
            return queue.run(async () => {
                signal.throwIfAborted();
                if (caller.kind === 'agent' && caller.sessionId !== null && ports.readSessionPolicy) {
                    const policy = await readSessionPolicy(caller.sessionId, signal);
                    if (!fullCollaboration(policy) || !policy.tools.controls)
                        denied('policy tools unavailable');
                }
                transitioning = intent;
                try {
                    const saved = await writeSnapshotAuthority(new Set([undefined]), () => controls.savePolicy(caller.principalId, intent, expectedRevision));
                    if (savedPolicy.revision !== saved.revision)
                        touchState();
                    savedPolicy = saved;
                    // Revocation does not require a live/cached owner or a workspace lookup. Only the
                    // negative result is used; actual reads still require verified workspace permission.
                    for (const [key, { workspaceId }] of observationReplays)
                        if (!fullCollaboration(resolvePolicy(saved, workspaceId, true)))
                            revokeObservationReplay(key);
                    for (const [sid, view] of cachedSessions) {
                        let verified = false;
                        try {
                            verified = await ports.authority.verifyWorkspace(view.instance.controlWorkspaceId);
                        }
                        catch { /* Preserve committed policy while reporting unverified workspace. */ }
                        const next = { ...view, policy: resolvePolicy(saved, view.instance.controlWorkspaceId, verified) };
                        cachedSessions.set(sid, next);
                        nativeWindows.set(sid, next.policy.extensionEnabled && next.policy.features.windows.requested);
                        if (ports.readSessionPolicy !== undefined && (!isCollaborating(next.policy) || view.policy.decisionOnly !== next.policy.decisionOnly)) {
                            discardSessionPresentation(sid);
                            revokeObservationReplay(view.instance.instrumentInstanceId);
                        }
                        else if (canonical(view.policy.tools) !== canonical(next.policy.tools))
                            discardSessionPresentation(sid);
                    }
                    let captureFailed = false;
                    for (const view of new Map([...cachedSessions.values()].map(view => [view.instance.instrumentInstanceId, view])).values()) {
                        if (!await managingView(view, view.instance.ownerSessionId))
                            continue;
                        const outcome = await captureSafely(view, async () => {
                            if (await captureCurrent(view, [{ kind: 'configuration', recordId: view.instance.controlWorkspaceId, version: saved.revision, snapshot: saved, domain: 'controls', author: caller }]))
                                marksFor(view.instance.instrumentInstanceId).configuration = saved.revision;
                        });
                        captureFailed ||= outcome.status === 'failed';
                    }
                    modelMutationOutcomes.set(saved, { historyCapture: { status: captureFailed ? 'failed' : 'recorded', diagnostic: captureFailed ? 'configuration history capture unavailable for one or more current instances' : null } });
                    return saved;
                }
                finally {
                    transitioning = null;
                }
            });
        },
        setDelegateRegistered(registered) { if (delegateRegistered === registered)
            return; delegateRegistered = registered; touchState(); },
        modelMutationOutcome(result) { return result !== null && typeof result === 'object' ? modelMutationOutcomes.get(result) ?? null : null; },
        async withModelRead(caller, sessionId, signal, effect) {
            return queue.read(signal, async () => {
                const permit = { open: true };
                try {
                    return await modelReadContext.run(permit, async () => {
                        const before = (await modelIdentity(caller, id(sessionId, 'sessionId'), signal)).identity;
                        signal.throwIfAborted();
                        const result = await effect();
                        signal.throwIfAborted();
                        const after = (await modelIdentity(caller, sessionId, signal)).identity;
                        if (canonical(before) !== canonical(after))
                            throw new ControlsError('revision-conflict', 'current-view-changed: current source identity or scope changed');
                        signal.throwIfAborted();
                        return result;
                    });
                }
                finally {
                    permit.open = false;
                }
            });
        },
        async readModelIdentity(caller, sessionId, signal) { return modelReadOrder(signal, async () => (await modelIdentity(caller, id(sessionId, 'sessionId'), signal)).identity); },
        async readModelCurrent(caller, sessionId, signal, kind) {
            signal.throwIfAborted();
            if (kind !== undefined && kind !== 'worktree-overview' && !isRecordQueryKind(kind))
                throw new RecordRequestError('query-kind');
            return modelCurrent(caller, id(sessionId, 'sessionId'), signal, kind);
        },
        async readModelSource(caller, sessionId, selector, signal) { return modelReadSource(caller, id(sessionId, 'sessionId'), selector, signal); },
        async readOwnerDecisionPolicy(caller, sessionId, signal) {
            return queue.run(async () => {
                const view = await requireOperator(caller, sessionId, signal), state = await ownerPolicies.read(view.instance);
                signal.throwIfAborted();
                return policySnapshot(view, state);
            });
        },
        async saveOwnerDecisionPolicy(caller, sessionId, input, signal) {
            const request = parseOwnerDecisionPolicySaveRequest(input), view = await requireOperator(caller, sessionId, signal);
            return track(view.instance.instrumentInstanceId, async () => {
                const current = await requireOperator(caller, sessionId, signal);
                if (canonical(current.instance) !== canonical(view.instance))
                    throw new ControlsError('association-conflict', 'owner policy route changed');
                const saved = await writeSnapshotAuthority(new Set([view.instance.instrumentInstanceId]), () => ownerPolicies.save(current.instance, request, { kind: 'user', principalId: caller.principalId, sessionId: null }));
                return freeze({ appliedRevision: saved.appliedRevision, replayed: saved.replayed, operation: saved.operation, snapshot: policySnapshot(current, saved.state) });
            });
        },
        async readSupervisionFacts(caller, sessionId, includeTicketModes, signal) {
            return queue.run(async () => {
                const { identity: who, view } = await modelIdentity(caller, id(sessionId, 'sessionId'), signal);
                requireManagement(view);
                const assignment = who.scope.kind === 'assigned' ? { workflowId: who.scope.workflowId, ticketIds: who.scope.ticketIds } : undefined;
                let ticketModes = [];
                if (includeTicketModes && assignment && assignment.ticketIds.length > 0) {
                    let records = null;
                    try {
                        records = await instruments.readCurrent(caller.principalId, sessionId, signal);
                    }
                    catch {
                        signal.throwIfAborted();
                    }
                    if (records === null)
                        ticketModes = null;
                    else {
                        assertProjectionScope({ records, windows: null }, who.scope);
                        const ids = new Set(assignment.ticketIds);
                        ticketModes = records.tickets.filter(ticket => ticket.workflowId === assignment.workflowId && ids.has(ticket.localTicketId))
                            .map(ticket => ({ workflowId: ticket.workflowId, localTicketId: ticket.localTicketId, ...(ticket.value.suspicionMode === undefined ? {} : { suspicionMode: ticket.value.suspicionMode }) }));
                    }
                }
                await validateModelIdentity(caller, sessionId, who, signal);
                signal.throwIfAborted();
                return { instance: view.instance, policy: view.policy, ...(assignment === undefined ? {} : { assignment }), ticketModes };
            });
        },
        async readSession(caller, sessionId, signal) { return snapshot(caller, id(sessionId, 'sessionId'), signal); },
        async readObservedSession(caller, sessionId, signal) { return snapshot(caller, id(sessionId, 'sessionId'), signal, 'observed'); },
        async readSummaries(caller, request, signal) { return summaries(caller, request, signal); },
        async readInputProgress(caller, sessionId, signal) { return inputProgress(caller, id(sessionId, 'sessionId'), signal); },
        async withSupervisionOwner(caller, sessionId, signal, read) {
            return queue.read(signal, async () => {
                if (caller.kind !== 'user' || caller.principalId !== ports.operatorPrincipal || caller.sessionId !== null)
                    denied('supervision history requires the authenticated operator');
                const resolve = async () => {
                    await check(caller, sessionId, signal, false);
                    const view = policyView(await controls.readSession(caller.principalId, sessionId, signal));
                    if (ports.readSessionPolicy !== undefined && (!fullCollaboration(view.policy) || !await allowsView(view, sessionId, signal)))
                        throw new ControlsError('feature-disabled', 'collaboration is unavailable for this session');
                    signal.throwIfAborted();
                    return view;
                };
                const before = await resolve(), result = await read(before.instance.ownerSessionId), after = await resolve();
                if (canonical([before.instance, before.association]) !== canonical([after.instance, after.association]))
                    throw new ControlsError('association-conflict', 'supervision owner changed during read');
                signal.throwIfAborted();
                return result;
            });
        },
        async deliveryMap(caller, sessionId, request, signal) {
            const view = await identity(caller, sessionId, signal);
            const authorize = async () => {
                await check(caller, sessionId, signal);
                const { identity: who, view: live } = await modelIdentity(caller, sessionId, signal);
                requireManagementTool(live, caller, 'window');
                if (!projectionOwner(live, sessionId, who.scope) || live.policy.tools.record !== true
                    || !live.policy.features.windows.requested || canonical(view.instance) !== canonical(live.instance))
                    denied('delivery mapping requires an authorized ordinary owner and active windows');
            };
            const run = async () => {
                await authorize();
                const store = await deliveryBindings(view.instance, signal);
                if (!store)
                    denied('delivery source unsupported');
                if (request.action === 'sync') {
                    const command = await store.sync(request);
                    const { workflowId, localTicketId } = command;
                    if (command.action === 'reserve') {
                        // As for direct reservations, the configured T reference is not an admission limit.
                        await requireRegisteredTicket(caller, sessionId, workflowId, localTicketId);
                    }
                    else {
                        const before = await windows.read(caller.principalId, sessionId, signal);
                        const lease = before.tickets.find(t => t.workflowId === workflowId && t.localTicketId === localTicketId);
                        if (lease?.generation !== command.generation)
                            throw new ControlsError('revision-conflict', 'mapped release generation changed');
                    }
                    await authorize();
                    const applied = await windows.apply(caller.principalId, sessionId, command);
                    const historyCapture = await captureSafely(view, () => captureOthers(view, caller));
                    const result = { ...applied, workflowId, localTicketId };
                    modelMutationOutcomes.set(result, { historyCapture });
                    return result;
                }
                if (request.action !== 'mapped')
                    return store.apply(request, authorize);
                const result = mappedPage(await store.view(policyView(view).policy.windows.ticketWindowSize), store.configuration, request);
                await authorize();
                return result;
            };
            return request.action === 'mapped' ? queue.run(run) : track(view.instance.instrumentInstanceId, run);
        },
        async applyInstrument(caller, sessionId, command, signal, decisionTool = false) {
            const view = await identity(caller, sessionId, signal);
            const instanceId = view.instance.instrumentInstanceId;
            const result = await queue.run(async () => {
                signal.throwIfAborted();
                await check(caller, sessionId, signal).catch(error => { signal.throwIfAborted(); throw error; });
                // Preparation, denial and a known replay have not issued a durable write.
                // Register synchronously before the adapter call, but keep the whole effect on this FIFO.
                const issueCommit = (write) => committing(instanceId, write);
                const current = policyView(view);
                if (caller.kind === 'agent') {
                    const expected = decisionTool ? 'decisions' : true;
                    if (recordTool(current.policy) !== expected || decisionTool && sessionId !== current.instance.ownerSessionId)
                        denied('tool no longer available in this workspace mode');
                }
                if (current.policy.decisionOnly || decisionTool) {
                    if (command.action !== 'put-decision' && command.action !== 'set-decision-view' && command.action !== 'adopt-decision-recommendation')
                        throw new ControlsError('feature-disabled', 'full collaboration is unavailable for this session');
                    if (command.action === 'put-decision' && (command.value.ticketIds !== undefined || command.value.awaitingImplementation !== undefined))
                        denied('unsupported decision fields');
                }
                if (command.action === 'set-task-progress' && (await deliveryBindings(current.instance, signal))?.includes(command.workflowId, command.localTicketId))
                    denied('mapped progress is read from the delivery document');
                const applied = await instruments.apply(caller.principalId, sessionId, command, signal, issueCommit);
                let notificationFailure = null;
                const canNotify = async () => await allowsView(view, sessionId) && await allowsView(view, view.instance.ownerSessionId);
                if (command.action !== 'set-decision-view' && (caller.kind === 'user' || sessionId !== view.instance.ownerSessionId) && await canNotify()) {
                    const notificationId = (recordTool(current.policy) === 'decisions' && command.action === 'put-decision' ? 'decision:' : '') + createHash('sha256').update(JSON.stringify([view.instance.instrumentInstanceId, command.operationId])).digest('hex');
                    try {
                        await update(old => old.notifications.some(n => n.notificationId === notificationId) ? old : { ...old, notifications: [...old.notifications, { notificationId, instrumentInstanceId: view.instance.instrumentInstanceId, ownerSessionId: view.instance.ownerSessionId, businessRevision: applied.snapshot.businessRevision, authorPrincipalId: caller.principalId, state: 'pending', messageId: null }] }, canNotify);
                    }
                    catch (error) {
                        notificationFailure = String(error).slice(0, 1024);
                    }
                }
                const historyCapture = await captureSafely(current, () => captureBusiness(current, applied.snapshot, undefined, issueCommit));
                const completed = notificationFailure === null ? applied : { ...applied, notificationRecording: 'failed', diagnostic: notificationFailure };
                modelMutationOutcomes.set(completed, { historyCapture });
                return completed;
            });
            if (command.action !== 'set-decision-view')
                scheduleNotification(view.instance.ownerSessionId);
            return result;
        },
        async notificationCommitted(ownerSessionId, notificationId, messageId) {
            const eligible = () => allowsCollaboration(ownerSessionId, cachedSessions.get(ownerSessionId)?.instance.controlWorkspaceId);
            const commit = queue.run(async () => {
                if (!await eligible())
                    return;
                const current = await load(), intent = current.notifications.find(n => n.notificationId === notificationId && n.ownerSessionId === ownerSessionId);
                if (!intent)
                    return;
                if (notificationAttempts.has(notificationId) && intent.messageId !== messageId) {
                    earlyNotificationCommits.set(notificationId, messageId);
                    return;
                }
                if (intent.messageId !== messageId || intent.state === 'consumed')
                    return;
                await update(old => ({ ...old, notifications: old.notifications.map(n => n.notificationId === notificationId && n.ownerSessionId === ownerSessionId && n.messageId === messageId ? { ...n, state: 'consumed', messageId } : n) }), eligible);
            });
            const owner = cachedSessions.get(ownerSessionId);
            if (owner)
                consumptionProgram.trackCommit(owner.instance.instrumentInstanceId, commit);
            await commit;
        },
        async applyTicketWindow(caller, sessionId, command, signal) { const view = await identity(caller, sessionId, signal); return track(view.instance.instrumentInstanceId, async () => { signal.throwIfAborted(); await check(caller, sessionId, signal); requireManagementTool(view, caller, 'window'); if (command.action !== 'release')
            await requireRegisteredTicket(caller, sessionId, command.workflowId, command.localTicketId); const result = await windows.apply(caller.principalId, sessionId, command); const historyCapture = await captureSafely(view, () => captureOthers(view, caller)); modelMutationOutcomes.set(result, { historyCapture }); return result; }); },
        teamAction, teamMemberContext,
        async admitTeamMember(caller, signal) { await teamActor(caller, signal, false, true); },
        async resourceAction(caller, sessionId, input, signal) {
            const request = parseResourceAction(input), view = await identity(caller, sessionId, signal);
            return queue.read(signal, async () => {
                const requireCurrentOwner = async () => {
                    const current = await identity(caller, sessionId, signal, false);
                    requireManagementTool(current, caller, 'resource');
                    if (canonical([current.instance, current.association]) !== canonical([view.instance, view.association]))
                        throw new ControlsError('association-conflict', 'legacy resource owner changed during read');
                    if ((await scope(caller.principalId, sessionId, current, signal)).kind !== 'coordinator')
                        denied('legacy resource access requires actual coordinator');
                    signal.throwIfAborted();
                };
                await requireCurrentOwner();
                if (request.action !== 'read')
                    throw new ResourceError('unsupported', 'legacy resource instrument is read-only; agents manage Git worktrees natively');
                const read = async (storage = ports.resourceStorage) => resourceModule(caller, view, signal, storage).resources.read(caller.principalId, request.resourceId, signal);
                const result = await readCaptureSource(ports.resourceStorage, ports.captureResourceStorage?.bind(ports), read, signal);
                await requireCurrentOwner();
                return result;
            });
        },
        async created(caller, signal, actualAgent) {
            if (caller.sessionId === null || !await allowsCollaboration(caller.sessionId, undefined, signal))
                return;
            try {
                const eligible = async (view) => await managingView(view, caller.sessionId, signal) && await managingView(view, String(actualAgent.id), signal);
                const dispatch = nativeDispatch.getStore();
                const header = actualAgent.session.header, sessionId = String(actualAgent.id);
                if (header.origin === 'subagent' && !await allowsCollaboration(sessionId, undefined, signal, true))
                    return;
                const matches = (execution) => header.id === sessionId && header.origin === 'subagent' && header.parentSession === execution.parentSessionId && ports.liveAgent(sessionId) === actualAgent && !disposedExecutions.has(actualAgent);
                const canAttach = async (execution) => matches(execution) && await allowsCollaboration(sessionId, execution.workspaceId, signal, true) && matches(execution);
                if (dispatch?.accepting && dispatch.childId === sessionId && matches(dispatch.execution)) {
                    const execution = dispatch.execution;
                    await track(execution.token.instrumentInstanceId, async () => {
                        if (!dispatch.accepting || dispatch.observed || !await canAttach(execution) || !dispatch.accepting)
                            return;
                        dispatch.observed = true;
                        attachExecution(actualAgent, execution);
                        // Native creation establishes an execution lease only. The business assignment is
                        // a separate effect of the delegate receipt path after confirming the header.
                        await update(old => ({ ...old, bindings: [...old.bindings, { ...execution.token, sessionId, parentSessionId: execution.parentSessionId, runtimeId, released: false }] }), () => canAttach(execution));
                        if (await canAttach(execution))
                            await sendReceipt(execution.token, 'accepted');
                    });
                }
                if (!dispatch?.accepting && header.origin === 'subagent') {
                    const managed = managedExecutions.get(sessionId);
                    if (managed) {
                        try {
                            await track(managed.token.instrumentInstanceId, async () => {
                                if (managedExecutions.get(sessionId) !== managed || !await canAttach(managed))
                                    return;
                                if (managed.released) {
                                    // The previous lease has a release receipt. Reserve the next generation for
                                    // the same lane; in-place metadata and the weak attachment retain no runtime objects.
                                    const reservation = await windowsProgram.reserveExecution(managed.principalId, managed.parentSessionId, { operationId: 'readmit:' + randomUUID(), executionId: managed.token.executionId, workflowId: managed.workflowId, localTicketId: managed.localTicketId });
                                    if (!reservation.dispatchable)
                                        return;
                                    managed.token = reservation.token;
                                    managed.released = false;
                                    if (!await canAttach(managed))
                                        return;
                                    attachExecution(actualAgent, managed);
                                    await update(old => ({ ...old, bindings: [...old.bindings.filter(b => b.sessionId !== sessionId), { ...managed.token, sessionId, parentSessionId: managed.parentSessionId, runtimeId, released: false }] }), () => canAttach(managed));
                                }
                                else if (exactExecutions.get(actualAgent)?.incarnation !== managed.incarnation) {
                                    attachExecution(actualAgent, managed);
                                }
                                if (await canAttach(managed))
                                    await sendReceipt(managed.token, 'running');
                            });
                        }
                        catch (error) {
                            signal.throwIfAborted(); /* Observation failure does not fail a wake. */
                        }
                    }
                    else {
                        const parent = actualAgent.session.header.parentSession, view = parent && cachedSessions.get(parent);
                        if (view && !knowledgeIsCurrent(view, false, 'unmanaged-or-late-native-creation'))
                            await track(view.instance.instrumentInstanceId, async () => { if (await eligible(view))
                                await markKnowledge(view, false, 'unmanaged-or-late-native-creation'); });
                    }
                }
                try {
                    const view = await identity(caller, caller.sessionId, signal);
                    const createdEvent = nativeExecutionEvent(actualAgent, view, 'created');
                    if (createdEvent !== null) {
                        void replayWorktreeObservations(view, actualAgent).catch(() => undefined);
                        await recordNativeExecution(view, createdEvent);
                    }
                    await track(view.instance.instrumentInstanceId, () => initialize(view));
                    if (view.instance.ownerSessionId === caller.sessionId)
                        scheduleNotification(caller.sessionId, true);
                }
                catch (error) {
                    signal.throwIfAborted();
                    if (!(error instanceof ControlsError) || !['unknown-session', 'unknown-workspace'].includes(error.code))
                        throw error;
                }
            }
            catch (error) {
                signal.throwIfAborted();
                // Optional instrument observation must never become a serial native creation veto.
                const owner = cachedSessions.get(actualAgent.session.header.parentSession ?? caller.sessionId ?? '');
                if (owner && await managingView(owner, String(actualAgent.id), signal)) {
                    nativeWindows.set(owner.instance.instrumentInstanceId, false);
                    historyFailures.set(owner.instance.instrumentInstanceId, 'native child created; instrument recording failed: ' + String(error).slice(0, 1024));
                }
            }
        },
        async observe(event) {
            // A terminal-outcome item reported by the native counter is actionable, not a log line:
            // it takes the existing owner-notification path before any ledger bookkeeping.
            if (event.kind === 'native-stop') {
                await reportNativeStop(event);
                return;
            }
            const actual = event.actualAgent;
            const alreadyDisposed = () => actual !== undefined && (event.kind === 'agent-disposed' || event.kind === 'agent-status') && disposedExecutions.has(actual);
            if (alreadyDisposed())
                return;
            const lifecycle = beginLifecycle(event);
            try {
                // C: native lifecycle edges update the same owner row. Only local actual agents are
                // accepted; a status edge has no document write (read-time activity covers it).
                const nativeAgent = event.actualAgent;
                const current = () => lifecycle?.current() !== false;
                const eligible = await allowsCollaboration(event.sessionId, undefined, undefined, true);
                if (eligible && event.kind === 'agent-disposed' && nativeAgent !== undefined && !current())
                    markNativeExecutionFailure(nativeAgent.id, new ControlsError('association-conflict', 'agent disposed event belongs to an earlier Agent; the current run remains live'));
                // A published local end survives Agent disposal; without a live Agent the durable row
                // identifies the same run, and anything less is reported instead of silently dropping the
                // outcome. Non-local ends were never this instrument's execution fact.
                if (event.kind === 'subagent-end' && event.local && nativeAgent === undefined) {
                    if (eligible && current())
                        await recordLateNativeExecutionEnd(event, current, lifecycle?.pairedStart);
                    return;
                }
                if (eligible && current() && nativeAgent !== undefined && nativeAgent.session.header.origin === 'subagent' && typeof nativeAgent.session.header.parentSession === 'string') {
                    if (event.kind === 'subagent-start' && event.local)
                        await recordNativeExecutionEdge(nativeAgent, 'start', current, { provider: event.provider, runId: event.runId });
                    else if (event.kind === 'subagent-end' && event.local)
                        await recordNativeExecutionEdge(nativeAgent, 'end', current, { runId: event.runId, stopReason: event.stopReason, pairedStart: lifecycle?.pairedStart });
                    else if (event.kind === 'agent-disposed')
                        await recordNativeExecutionEdge(nativeAgent, 'disposed', current);
                }
                // A disposed session never prepares again: drop its baseline so the retained Agent, its
                // Session log and the injected message are not kept alive for the process lifetime.
                if (event.kind === 'agent-disposed' && event.actualAgent && current()) {
                    // A disposed Session never prepares again: drop its cached view and per-session failure
                    // index so a long-lived runtime does not retain every child it ever observed.
                    const id = event.actualAgent.id;
                    discardSessionPresentation(id);
                    coverageAssociationChanged(id, cachedSessions.get(id)?.instance.instrumentInstanceId, undefined);
                    unattributedObservationFailures.delete(id);
                    if (!eligible) {
                        nativeExecutionOwners.delete(id);
                        clearNativeExecutionFailure(id);
                    }
                    cachedSessions.delete(id);
                    nativeWindows.delete(id);
                }
                if (alreadyDisposed())
                    return;
                const attached = actual === undefined ? undefined : exactExecutions.get(actual);
                if (actual !== undefined && attached !== undefined) {
                    const { execution, incarnation } = attached;
                    const exactCurrent = () => current() && execution.incarnation === incarnation && managedExecutions.get(actual.id) === execution
                        && (event.kind === 'agent-disposed' || ports.liveAgent(event.sessionId) === actual);
                    const canObserve = async () => exactCurrent() && await allowsCollaboration(event.sessionId, execution.workspaceId, undefined, true) && exactCurrent();
                    const forget = () => { exactExecutions.delete(actual); disposedExecutions.add(actual); };
                    if (!eligible) {
                        if (event.kind === 'agent-disposed') {
                            forget();
                            if (exactCurrent()) {
                                managedExecutions.delete(actual.id);
                                receiptStates.delete(execution.token.leaseId);
                            }
                        }
                        return;
                    }
                    await track(execution.token.instrumentInstanceId, async () => {
                        if (event.kind === 'agent-disposed' && disposedExecutions.has(actual))
                            return;
                        const permitted = await canObserve();
                        if (event.kind === 'agent-disposed') {
                            forget();
                            if (!exactCurrent())
                                return; // A stale dispose cannot release the replacement's lease.
                            const token = execution.token;
                            try {
                                if (!permitted) {
                                    managedExecutions.delete(actual.id);
                                    return;
                                }
                                await update(old => ({ ...old, bindings: old.bindings.map(b => b.sessionId === actual.id && b.leaseId === token.leaseId ? { ...b, released: true } : b) }), canObserve);
                                if (await canObserve()) {
                                    await sendReceipt(token, 'released');
                                    execution.released = true;
                                }
                            }
                            finally {
                                execution.incarnation = null;
                                receiptStates.delete(token.leaseId);
                            }
                        }
                        else if (permitted && event.kind === 'agent-status' && event.status === 'running' && !execution.released)
                            await sendReceipt(execution.token, 'running');
                        // Idle and subagent/end are not execution-release proofs.
                    });
                    return;
                }
                if (eligible && current() && actual?.session.header.origin === 'subagent') {
                    const parent = actual.session.header.parentSession, view = parent && cachedSessions.get(parent);
                    if (view && !knowledgeIsCurrent(view, false, 'unmanaged-native-execution-observed'))
                        await track(view.instance.instrumentInstanceId, async () => { if (current() && await managingView(view, event.sessionId) && current())
                            await markKnowledge(view, false, 'unmanaged-native-execution-observed'); });
                }
            }
            finally {
                lifecycle?.finish();
            }
        },
        async preStep(caller, signal, acceptedMessages, stepKey) { return prepare(caller, stepKey ?? ('serial:' + (++stepSerial)), signal, acceptedMessages); },
        coordinatorAdmissible(agent, stepKey, signal) {
            const step = snapshotSteps.get(agent), proof = step?.pointer;
            return !closing && !signal.aborted && step?.session === agent.session && step.key === stepKey && proof?.coordinator === true
                && proof.signal === signal && !authorityWriting(proof.instanceId) && proof.epoch === snapshotAuthority.epoch(proof.instanceId);
        },
        snapshotForHandoff(agent, stepKey, message) {
            const step = snapshotSteps.get(agent), approved = step?.approved;
            if (step?.session !== agent.session || step.key !== stepKey || !approved?.fallback || !sameSnapshot(message, approved.message)
                || !facade.snapshotAdmissible?.(agent, stepKey, message))
                return message;
            return approved.fallback.recheck();
        },
        snapshotAdmissible(agent, stepKey, message) {
            const step = snapshotSteps.get(agent), approved = step?.approved;
            if (closing || step?.session !== agent.session || step.key !== stepKey || ports.liveAgent(agent.id) !== agent
                || approved === undefined || authorityWriting(approved.instanceId) || approved.epoch !== snapshotAuthority.epoch(approved.instanceId)
                || (!sameSnapshot(message, approved.message) && message !== approved.fallback?.full))
                return false;
            // Outer native middleware can await after prepare. Re-prove only a body candidate
            // at the actual native iterator; short fact-free diagnostics need the authority fence only.
            const proof = approved.freshness;
            const view = cachedSessions.get(agent.id);
            if (view !== undefined && !teamModelAllowed(view, agent.id))
                return false;
            if (proof === undefined)
                return true;
            const { cut, instance, permission, ownerPolicy } = proof, key = instance.instrumentInstanceId;
            if (ownerPolicy.expiresAt !== null && (ownerPolicy.status === 'active' && now() >= ownerPolicy.expiresAt || ownerPolicy.status === 'expired' && now() < ownerPolicy.expiresAt))
                return false;
            try {
                return !stateWriting(key) && cut.epoch === modelEpoch.epoch(key) && (cut.decisionOnly || !cut.eventDriven || !historyFailures.has(key))
                    && (cut.decisionOnly || cut.teamToken === teamVersion(ports.teamState?.(agent.id, instance.ownerSessionId, 'compact')))
                    && (cut.eventDriven || performance.now() - cut.observedAt < reconciliationMs)
                    && sameSources(cut.sources, sourceProof(instance, permission, cut.decisionOnly))
                    && (typeof cut.history !== 'number' || cut.history === historyProof(key))
                    && cut.liveToken === captureModelLiveCut(instance.ownerSessionId, cut.decisionOnly).token(cut.dependencies);
            }
            catch {
                return false;
            }
        },
        async postExecute(caller, exec, result, stepKey) { await recordWorktreeObservation(caller, exec, result, stepKey); },
        context(caller) {
            const id = caller.sessionId;
            if (id === null || caller.kind !== 'agent' || caller.principalId !== 'agent:' + id)
                return '';
            const view = cachedSessions.get(id), agent = ports.liveAgent(id);
            if (view === undefined || agent === undefined || !fullCollaboration(view.policy) || recordTool(view.policy) !== true || !teamModelAllowed(view, id))
                return '';
            const instanceId = view.instance.instrumentInstanceId;
            if (authorityWriting(instanceId))
                return '';
            if (view.association.parentSessionId === null && view.instance.ownerSessionId === id
                && agent.session.header.parentSession === undefined && agent.session.header.origin !== 'subagent') {
                const { history, worktree } = view.policy.tools;
                const readers = ['workflows_record for records', ...(history ? ['workflows_history for scoped history'] : []), ...(worktree ? ['workflows_worktree for recorded bindings'] : [])];
                const last = readers.pop();
                const options = readers.length === 0 ? last : readers.join(', ') + (readers.length === 1 ? ' or ' : ', or ') + last;
                return 'Collaboration instruments are point-in-time observations. When an action requires current facts, use ' + options + '. Native validation still applies.';
            }
            const step = snapshotSteps.get(agent), proof = step?.pointer;
            return step?.session === agent.session && proof?.coordinator === false && proof.instanceId === instanceId
                && proof.epoch === snapshotAuthority.epoch(instanceId) && !proof.signal.aborted
                ? 'Assigned collaboration instruments are point-in-time observations. Use workflows_record for authorized task details only when the next action requires current facts. Native validation still applies.' : '';
        },
        async historyAction(caller, sessionId, input, signal, projectRead) {
            const r = record(input, 'history action'), view = await identity(caller, sessionId, signal);
            const reading = r.action === 'query' || r.action === 'detail';
            const requireCurrentOwner = async () => {
                const current = await identity(caller, sessionId, signal, false);
                requireManagementTool(current, caller, 'history');
                if (canonical([current.instance, current.association]) !== canonical([view.instance, view.association]))
                    throw new ControlsError('association-conflict', 'history owner changed during operation');
                if ((await scope(caller.principalId, sessionId, current, signal)).kind !== 'coordinator')
                    denied('session history requires actual owner coordinator');
                signal.throwIfAborted();
            };
            if ((await scope(caller.principalId, sessionId, view, signal)).kind !== 'coordinator')
                denied('session history requires actual owner coordinator');
            const effect = async () => {
                await requireCurrentOwner();
                if (r.action === 'query') {
                    record(input, 'history query action', ['action', 'query']);
                    if (record(r.query, 'history query').kind === 'viewer')
                        throw new ResourceError('unsupported', 'personal viewer history is not exposed by shared owner history; use the original instrument personal view read');
                }
                const issueCommit = reading ? async (write) => {
                    await requireCurrentOwner();
                    signal.throwIfAborted();
                    return committing(view.instance.instrumentInstanceId, write);
                } : undefined;
                const publishRead = async (result, sources) => {
                    if (!projectRead) {
                        await requireCurrentOwner();
                        return result;
                    }
                    const { identity: who } = await modelIdentity(caller, sessionId, signal);
                    if (who.scope.kind !== 'coordinator')
                        denied('session history requires actual owner coordinator');
                    if (canonical(who.instance) !== canonical(view.instance))
                        throw new ControlsError('revision-conflict', 'history authorization cut changed');
                    signal.throwIfAborted();
                    // Hold the same effects permit through publication. No per-row authority
                    // reads and no re-entry into the effect queue while building locators.
                    return projectRead(who, result, sources);
                };
                let records = null;
                const sourceRefreshFailures = [];
                const sourceFailure = (stage, error) => {
                    signal.throwIfAborted();
                    sourceRefreshFailures.push(stage + ': ' + (projectRead ? 'unavailable' : String(error)));
                };
                try {
                    records = await instruments.read(caller.principalId, sessionId, {}, signal);
                    signal.throwIfAborted();
                    await captureBusiness(view, records, signal, issueCommit);
                }
                catch (error) {
                    sourceFailure('records', error);
                }
                signal.throwIfAborted();
                try {
                    await captureOthers(view, caller, signal, issueCommit);
                    signal.throwIfAborted();
                }
                catch (error) {
                    sourceFailure('other-sources', error);
                }
                const history = await historyFor(view);
                signal.throwIfAborted();
                if (r.action === 'compact-source' || r.action === 'purge-source') {
                    record(input, 'source cleanup action', ['action', 'domain', 'request']);
                    if (sessionId !== view.instance.ownerSessionId)
                        denied('source cleanup requires the actual owner session');
                    if (r.domain !== 'records' && r.domain !== 'windows' && r.domain !== 'worktrees')
                        throw new ControlsError('invalid-input', 'unknown source cleanup domain');
                    const command = record(r.request, 'source cleanup request', r.action === 'compact-source' ? ['operationId', 'expectedRevision'] : ['operationId', 'expectedRevision', 'throughRevision', ...(r.domain === 'worktrees' ? ['bindingIds'] : ['targets'])]);
                    const operationId = id(command.operationId, 'operationId'), expectedRevision = revision(command.expectedRevision, 'expectedRevision');
                    const throughRevision = r.action === 'purge-source' ? revision(command.throughRevision, 'throughRevision') : 0;
                    const bindingIds = r.action === 'purge-source' && r.domain === 'worktrees' ? array(command.bindingIds, 'bindingIds').map(value => id(value, 'bindingId')) : [];
                    const targets = r.action === 'purge-source' && r.domain !== 'worktrees' ? array(command.targets, 'source targets').map(value => {
                        const t = record(value, 'source target');
                        if (r.domain === 'windows' && t.kind === 'knowledge') {
                            record(t, 'knowledge target', ['kind']);
                            return { kind: 'knowledge' };
                        }
                        if (r.domain === 'windows' && t.kind === 'execution') {
                            record(t, 'execution target', ['kind', 'executionId']);
                            return { kind: 'execution', executionId: id(t.executionId, 'executionId') };
                        }
                        const workflowId = id(t.workflowId, 'workflowId');
                        if (r.domain === 'records' && t.kind === 'workflow') {
                            record(t, 'workflow target', ['kind', 'workflowId']);
                            return { kind: 'workflow', workflowId };
                        }
                        if (r.domain === 'records' && t.kind === 'task-reference') {
                            record(t, 'task reference target', ['kind', 'workflowId', 'localTicketId']);
                            return { kind: 'task-reference', workflowId, localTicketId: id(t.localTicketId, 'localTicketId') };
                        }
                        if (t.kind === 'ticket') {
                            record(t, 'ticket target', ['kind', 'workflowId', 'localTicketId']);
                            return { kind: 'ticket', workflowId, localTicketId: id(t.localTicketId, 'localTicketId') };
                        }
                        if (r.domain === 'records' && t.kind === 'decision') {
                            record(t, 'decision target', ['kind', 'workflowId', 'decisionId']);
                            return { kind: 'decision', workflowId, decisionId: id(t.decisionId, 'decisionId') };
                        }
                        throw new ControlsError('invalid-input', 'unknown source target');
                    }) : [];
                    if (r.action === 'purge-source' && ((r.domain === 'worktrees' ? bindingIds.length : targets.length) < 1 || (r.domain === 'worktrees' ? bindingIds.length : targets.length) > 100 || new Set((r.domain === 'worktrees' ? bindingIds : targets).map(canonical)).size !== (r.domain === 'worktrees' ? bindingIds.length : targets.length)))
                        throw new ControlsError('invalid-input', 'explicit unique source targets required');
                    const sourceInput = r.action === 'compact-source' ? { operationId, expectedRevision } : { operationId, expectedRevision, throughRevision, ...(r.domain === 'worktrees' ? { bindingIds } : { targets }) };
                    const fingerprint = createHash('sha256').update(canonical([caller, input])).digest('hex');
                    const journal = await ports.openUnitStorage('cleanup_' + createHash('sha256').update(view.instance.instrumentInstanceId).digest('hex').slice(0, 48), parseSourceCleanupJournal);
                    const initialRaw = await journal.read(), initial = initialRaw === undefined ? { revision: 0, rows: [] } : parseSourceCleanupJournal(initialRaw);
                    let planned = initial.rows.find(row => row.operationId === operationId);
                    const resumed = planned !== undefined;
                    if (planned && planned.fingerprint !== fingerprint)
                        throw new ControlsError('operation-conflict', 'cleanup identity belongs to another request or caller');
                    if (planned?.result !== null && planned?.result !== undefined) {
                        const prior = record(planned.result, 'cleanup result');
                        // Old receipts reported planned work as deletion. Source acknowledgement still has
                        // the real count; a nonempty legacy derived plan is not proof of actual deletions.
                        if (Object.hasOwn(prior, 'derivedPurgedRows'))
                            return { ...prior, replayed: true };
                        const sourceRemovedVersions = sourceCleanupCount(r.action, r.domain, prior), derivedPurgedRows = planned.historyIds.length === 0 ? 0 : null;
                        return { ...prior, operationId, replayed: true, derivedOutcome: 'completed', derivedPurgedRows, acknowledgedSuppressionRows: 0, derivedHistoryDeleted: deletionEvidence(derivedPurgedRows),
                            sourceOutcome: 'completed', sourceRemovedVersions, sourceRecordsDeleted: deletionEvidence(sourceRemovedVersions), nativeConversationDeleted: false };
                    }
                    if (!planned) {
                        const selected = new Map(), selectedWindowOperations = new Set();
                        let sourceRevision = records?.revision ?? 0;
                        if (r.domain === 'records') {
                            if (records === null)
                                throw new ControlsError('storage-uncertain', 'records source unavailable; no new cleanup plan committed');
                            for (const target of targets) {
                                if (target.kind === 'knowledge' || target.kind === 'execution')
                                    throw new ControlsError('invalid-input', 'invalid records target');
                                const recordId = target.kind === 'workflow' ? target.workflowId : JSON.stringify([target.workflowId, target.kind === 'ticket' || target.kind === 'task-reference' ? target.localTicketId : target.decisionId]);
                                const row = target.kind === 'workflow' ? records.workflows.find(row => row.workflowId === target.workflowId) : target.kind === 'ticket' ? records.tickets.find(row => row.workflowId === target.workflowId && row.localTicketId === target.localTicketId) : target.kind === 'task-reference' ? records.taskReferences.find(row => row.workflowId === target.workflowId && row.localTicketId === target.localTicketId) : records.decisions.find(row => row.workflowId === target.workflowId && row.decisionId === target.decisionId);
                                if (!row)
                                    throw new ControlsError('invalid-input', 'unknown source target');
                                selected.set(JSON.stringify([target.kind, recordId]), row.revision);
                            }
                        }
                        else if (r.domain === 'worktrees') {
                            const data = await (await openWorktrees(view)).query(view.instance);
                            sourceRevision = data.revision;
                            for (const bindingId of bindingIds) {
                                const row = data.rows.find(row => row.bindingId === bindingId);
                                if (!row)
                                    throw new ControlsError('invalid-input', 'unknown binding target');
                                selected.set(JSON.stringify(['worktree', bindingId]), row.revision);
                            }
                        }
                        else {
                            const raw = await ports.windowStorage.read(view.instance.instrumentInstanceId);
                            signal.throwIfAborted();
                            if (raw === undefined)
                                throw new ControlsError('invalid-input', 'window source has no history');
                            const data = memoized(raw, parseWindowDocument);
                            sourceRevision = data.revision;
                            const ops = data.schemaVersion === 2 ? [...data.retainedOperations, ...data.operations] : data.operations;
                            for (const target of targets) {
                                const matching = ops.filter(op => { const payload = record(JSON.parse(op.fingerprint), 'window operation'); return target.kind === 'knowledge' ? op.kind === 'knowledge' : target.kind === 'execution' ? op.kind !== 'knowledge' && payload.executionId === target.executionId : target.kind === 'ticket' ? op.kind === 'ticket' && payload.workflowId === target.workflowId && payload.localTicketId === target.localTicketId : false; });
                                if (matching.length === 0)
                                    throw new ControlsError('invalid-input', 'unknown window source target');
                                const latest = Math.max(...matching.map(op => op.revision));
                                for (const op of matching)
                                    if (op.revision <= throughRevision && op.revision < latest)
                                        selectedWindowOperations.add(op.operationId);
                            }
                        }
                        if (expectedRevision !== sourceRevision)
                            throw new ControlsError('revision-conflict', 'source changed; reload before cleanup');
                        if (throughRevision > sourceRevision)
                            throw new ControlsError('invalid-input', 'cleanup cut exceeds source revision');
                        const ids = [];
                        let cursor;
                        do {
                            const page = await history.query({ ...cursor ? { cursor } : {}, limit: 100 });
                            for (const row of page.rows) {
                                const latest = selected.get(JSON.stringify([row.kind, row.recordId]));
                                const selectedBody = r.domain === 'windows' ? row.sourceDomain === 'windows' && selectedWindowOperations.has(row.recordKey) : row.sourceDomain === (r.domain === 'records' ? 'instruments' : 'worktree-bindings') && latest !== undefined && row.version <= throughRevision && row.version < latest;
                                if (selectedBody && !row.purged)
                                    ids.push(row.historyId);
                            }
                            cursor = page.nextCursor ?? undefined;
                        } while (cursor);
                        signal.throwIfAborted();
                        planned = { operationId, fingerprint, historyIds: ids, derivedDone: false, tracksDerived: true, result: null };
                        if (!await journal.compareAndSwap(initial.revision, { revision: increment(initial.revision), rows: [...initial.rows, planned] }))
                            throw new ControlsError('concurrent-update', 'cleanup plan changed');
                    }
                    const save = async (change) => { const old = parseSourceCleanupJournal(await journal.read()); signal.throwIfAborted(); if (!await journal.compareAndSwap(old.revision, { revision: increment(old.revision), rows: old.rows.map(row => row.operationId === operationId ? { ...row, ...change } : row) }))
                        throw new ControlsError('concurrent-update', 'cleanup acknowledgement changed'); };
                    let derivedComplete = planned.derivedDone, batchUncertain = false, acknowledgedSuppressionRows = planned.derivedCount ?? 0;
                    // A resumed plan may have issued writes before a lost acknowledgment. Do not
                    // clear that uncertainty before inspecting each scoped durable replay identity.
                    let uncheckedBatches = resumed && !planned.derivedDone ? Math.ceil(planned.historyIds.length / 100) : 0;
                    const derivedEvidence = () => {
                        const uncertain = batchUncertain || uncheckedBatches > 0 || (!planned.tracksDerived && planned.historyIds.length > 0);
                        const derivedPurgedRows = uncertain ? null : acknowledgedSuppressionRows;
                        return { derivedPurgedRows, acknowledgedSuppressionRows, derivedHistoryDeleted: deletionEvidence(derivedPurgedRows, acknowledgedSuppressionRows),
                            derivedOutcome: derivedComplete ? 'completed' : (uncertain || acknowledgedSuppressionRows > 0) ? 'partially-applied-or-uncertain' : 'not-started' };
                    };
                    let sourceUncertain = resumed && planned.derivedDone, checkpointUncertain = sourceUncertain && r.domain === 'windows' && r.action === 'purge-source';
                    let checkpointAppliedRevision = null;
                    const sourceProgress = (issued) => { sourceUncertain = issued; };
                    const checkpointProgress = (issued) => {
                        checkpointUncertain = issued;
                        if (!issued)
                            sourceUncertain = false; // No prior checkpoint means no prior purge on this plan.
                    };
                    const partial = (error) => {
                        const sourceRemovedVersions = r.action === 'purge-source' && sourceUncertain ? null : 0;
                        const sourceOutcome = checkpointUncertain || sourceUncertain ? 'failed-or-uncertain' : checkpointAppliedRevision !== null ? 'checkpoint-committed-purge-not-started' : 'not-started';
                        return { operationId, phase: 'partial', domain: r.domain, ...derivedEvidence(), sourceRecordsDeleted: deletionEvidence(sourceRemovedVersions), sourceRemovedVersions, sourceOutcome,
                            ...(checkpointAppliedRevision === null ? {} : { checkpointAppliedRevision }), nativeConversationDeleted: false, error: String(error) };
                    };
                    try {
                        if (!planned.derivedDone) {
                            for (let offset = 0; offset < planned.historyIds.length; offset += 100) {
                                signal.throwIfAborted();
                                let unchecked = uncheckedBatches > 0;
                                const batchProgress = (issued) => {
                                    if (unchecked) {
                                        unchecked = false;
                                        uncheckedBatches--;
                                    }
                                    batchUncertain = issued;
                                };
                                acknowledgedSuppressionRows += await history.suppressCleanupBatch(fingerprint + ':' + offset, planned.historyIds.slice(offset, offset + 100), { kind: 'authored', domain: 'source-cleanup', author: parseHostJson(caller), recordedAt: null, coverage: 'recorded-history' }, signal, batchProgress);
                                batchProgress(false);
                            }
                            derivedComplete = true;
                            signal.throwIfAborted();
                            await save({ derivedDone: true, derivedCount: acknowledgedSuppressionRows });
                        }
                        signal.throwIfAborted();
                    }
                    catch (error) {
                        return partial(error);
                    }
                    let result;
                    try {
                        signal.throwIfAborted();
                        if (r.domain === 'records') {
                            result = r.action === 'compact-source' ? await instruments.compact(caller.principalId, sessionId, sourceInput, signal, sourceProgress) : await instruments.purgeHistory(caller.principalId, sessionId, sourceInput, signal, sourceProgress);
                        }
                        else if (r.domain === 'worktrees') {
                            const registry = await openWorktrees(view);
                            signal.throwIfAborted();
                            result = r.action === 'compact-source' ? await registry.compact(view.instance, caller, sourceInput, signal, sourceProgress) : await registry.purgeHistory(view.instance, caller, sourceInput, signal, sourceProgress);
                        }
                        else if (r.action === 'compact-source') {
                            result = await windowsProgram.compactHistory(caller.principalId, sessionId, sourceInput, signal, sourceProgress);
                        }
                        else {
                            const checkpoint = await windowsProgram.compactHistory(caller.principalId, sessionId, { operationId: 'source-checkpoint:' + operationId, expectedRevision }, signal, checkpointProgress);
                            checkpointUncertain = false;
                            checkpointAppliedRevision = checkpoint.appliedRevision;
                            signal.throwIfAborted();
                            result = await windowsProgram.purgeHistory(caller.principalId, sessionId, { ...sourceInput, expectedRevision: checkpoint.appliedRevision }, signal, sourceProgress);
                        }
                    }
                    catch (error) {
                        return partial(error);
                    }
                    const { snapshot: _snapshot, ...acknowledgement } = record(result, 'source result');
                    const sourceRemovedVersions = sourceCleanupCount(r.action, r.domain, acknowledgement);
                    const receipt = parseHostJson({ ...acknowledgement, operationId, domain: r.domain, scope: 'selected-source-history-only', ...derivedEvidence(),
                        sourceOutcome: 'completed', sourceRemovedVersions, sourceRecordsDeleted: deletionEvidence(sourceRemovedVersions), nativeConversationDeleted: false });
                    try {
                        await save({ result: receipt });
                    }
                    catch (error) {
                        return { ...record(receipt, 'cleanup receipt'), receiptRecording: 'failed-or-uncertain', error: String(error) };
                    }
                    return receipt;
                }
                if (r.action === 'query') {
                    const { page, rows } = await waitForAbort(signal, () => history.queryWithSources(r.query));
                    let windowRevision = null, worktreeRevision = null;
                    try {
                        const raw = await readCaptureSource(ports.windowStorage, ports.captureWindowStorage?.bind(ports), store => store.read(view.instance.instrumentInstanceId), signal);
                        windowRevision = raw === undefined ? 0 : memoized(raw, parseWindowDocument).revision;
                    }
                    catch (error) {
                        sourceFailure('windows revision', error);
                    }
                    try {
                        const registry = await openWorktrees(view);
                        worktreeRevision = (await waitForAbort(signal, () => registry.query(view.instance, signal))).revision;
                    }
                    catch (error) {
                        sourceFailure('worktrees revision', error);
                    }
                    signal.throwIfAborted();
                    return publishRead({ ...page, sourceRevisions: { records: records?.revision ?? null, windows: windowRevision, worktrees: worktreeRevision }, sourceRefresh: { status: sourceRefreshFailures.length ? 'unknown' : 'current', failures: sourceRefreshFailures } }, rows);
                }
                if (r.action === 'detail') {
                    record(input, 'history detail action', ['action', 'historyIds']);
                    const detail = await waitForAbort(signal, () => history.detail(array(r.historyIds, 'historyIds').map(value => id(value, 'historyId'))));
                    signal.throwIfAborted();
                    return publishRead({ ...detail, sourceRefresh: { status: sourceRefreshFailures.length ? 'unknown' : 'current', failures: sourceRefreshFailures } }, detail.rows);
                }
                if (r.action === 'compact') {
                    record(input, 'history compact action', ['action']);
                    return history.compact();
                }
                if (r.action === 'set-context' || r.action === 'purge') {
                    const result = await history.apply(input, { kind: 'authored', domain: 'history-actions', author: parseHostJson(caller), recordedAt: null, coverage: 'recorded-history' }, signal);
                    return r.action === 'purge' ? { ...result, scope: 'derived-session-history', sourceRecordsDeleted: false, nativeConversationDeleted: false } : result;
                }
                throw new ControlsError('invalid-input', 'unknown history action; accepted actions: query, detail, set-context, purge, compact, compact-source, purge-source');
            };
            // Source opens stay ordered. Query/backfill only claims durability at a real
            // capture CAS; ordinary mutation commands keep their existing admission fence.
            return reading ? queue.run(effect) : track(view.instance.instrumentInstanceId, effect);
        },
        async worktreeAction(caller, sessionId, input, signal) {
            if (!await allowsCollaboration(sessionId, undefined, signal, true))
                throw new ControlsError('feature-disabled', 'worktree management disabled');
            const r = record(input, 'worktree action');
            if (r.action === 'read') {
                return waitForAbort(signal, async () => {
                    // Preserve legacy first-use association registration, including its ordered CAS.
                    const view = await (ports.readSessionPolicy === undefined
                        ? queue.run(() => identity(caller, sessionId, signal)) : identity(caller, sessionId, signal));
                    if ((await scope(caller.principalId, sessionId, view, signal)).kind !== 'coordinator')
                        denied('worktree registry requires actual owner coordinator');
                    signal.throwIfAborted();
                    // Opening may initialize storage. Keep it outside the permission FIFO as before,
                    // then recheck current authority before querying the now-open handle.
                    const registry = await openWorktrees(view);
                    signal.throwIfAborted();
                    return queue.run(async () => {
                        const requireCurrentOwner = async () => {
                            const current = await identity(caller, sessionId, signal, false);
                            requireManagementTool(current, caller, 'worktree');
                            if (canonical([current.instance, current.association]) !== canonical([view.instance, view.association]))
                                throw new ControlsError('association-conflict', 'worktree registry owner changed during read');
                            if ((await scope(caller.principalId, sessionId, current, signal)).kind !== 'coordinator')
                                denied('worktree registry requires actual owner coordinator');
                            signal.throwIfAborted();
                        };
                        await requireCurrentOwner();
                        record(input, 'worktree read', ['action']);
                        // Only this read from an already-open handle can release the permit on abort.
                        const snapshot = await waitForAbort(signal, () => registry.query(view.instance, signal));
                        // No ordered effect can advance this source revision before revalidation.
                        await requireCurrentOwner();
                        return snapshot;
                    });
                });
            }
            const view = await identity(caller, sessionId, signal);
            if ((await scope(caller.principalId, sessionId, view)).kind !== 'coordinator')
                denied('worktree registry requires actual owner coordinator');
            const registry = await openWorktrees(view);
            return track(view.instance.instrumentInstanceId, async () => {
                await check(caller, sessionId, signal);
                requireManagementTool(view, caller, 'worktree');
                if (r.action === 'update') {
                    record(input, 'worktree update', ['action', 'command']);
                    return registry.updateBusiness(view.instance, caller, r.command);
                }
                if (r.action === 'update-observation') {
                    record(input, 'worktree observation update', ['action', 'command']);
                    return (await openObservations(view)).updateBusiness(view.instance, caller, r.command);
                }
                if (r.action === 'reconcile') {
                    record(input, 'worktree reconcile', ['action', 'operationId']);
                    const operationId = id(r.operationId, 'operationId'), row = (await registry.query(view.instance)).rows.find(row => row.value.operationId === operationId);
                    if (!row)
                        throw new ControlsError('invalid-input', 'unknown binding operation');
                    if (row.value.requestedCwd !== null && ports.capabilities.nativeInitialChildCwd !== 'supported')
                        throw new ResourceError('unsupported', 'explicit binding cannot be re-confirmed from this host header; read the existing binding without redispatching');
                    let header = null;
                    try {
                        if (ports.liveAgent(row.value.plannedChildSessionId) && (!ports.flushSession || !await ports.flushSession(row.value.plannedChildSessionId, signal)))
                            throw new ControlsError('storage-uncertain', 'live child native checkpoint unavailable');
                        const facts = await ports.sessionFacts(row.value.plannedChildSessionId, signal);
                        if (facts.header.origin === 'subagent' && facts.header.parentSession && typeof facts.header.cwd === 'string')
                            header = { sessionId: facts.header.id, parentSessionId: facts.header.parentSession, cwd: facts.header.cwd };
                    }
                    catch (error) {
                        signal.throwIfAborted();
                        if (!(error instanceof ControlsError) || error.code !== 'unknown-session')
                            throw error;
                    }
                    return registry.reconcile(view.instance, operationId, header, caller);
                }
                throw new ControlsError('invalid-input', 'unknown worktree action; accepted actions: read, update, update-observation, reconcile');
            });
        },
        async delegate(caller, input, exec) {
            if (caller.kind !== 'agent' || caller.sessionId === null)
                denied('delegation requires actual native agent');
            const r = record(input, 'delegation', ['description', 'prompt', 'provider', 'worktree', 'operationId', 'workflowId', 'ticketIds']);
            if (typeof r.description !== 'string' || !r.description.trim() || typeof r.prompt !== 'string' || !r.prompt.trim())
                throw new ControlsError('invalid-input', 'description and prompt are required text');
            const provider = r.provider ?? 'spawn';
            if (provider !== 'spawn' && provider !== 'fork')
                throw new ControlsError('invalid-input', 'unsupported provider; accepted provider values: spawn, fork');
            const operationId = id(r.operationId ?? exec.callId, 'operationId'), view = await identity(caller, caller.sessionId, exec.signal);
            const requireDelegationPolicy = async () => { requireManagementTool(view, caller, 'delegate'); if (!await managingView(view, caller.sessionId))
                throw new ControlsError('feature-disabled', 'collaboration is unavailable for this session'); };
            const workflowId = r.workflowId === undefined ? null : id(r.workflowId, 'workflowId'), ticketIds = r.ticketIds === undefined ? [] : array(r.ticketIds, 'ticketIds').map(value => id(value, 'ticketId'));
            if (new Set(ticketIds).size !== ticketIds.length || workflowId === null && ticketIds.length > 0)
                throw new ControlsError('invalid-input', 'invalid assignment set: ticketIds must be unique and require an explicit workflowId');
            const checkGrant = async () => { await check(caller, caller.sessionId, exec.signal); requireManagementTool(view, caller, 'delegate'); const permission = await scope(caller.principalId, caller.sessionId, await controls.readSession(caller.principalId, caller.sessionId)); if (permission.kind === 'assigned' && ((workflowId !== null && permission.workflowId !== workflowId) || ticketIds.some(ticket => !permission.ticketIds.includes(ticket))))
                denied('delegation exceeds actual parent assignment scope'); if (workflowId !== null)
                for (const ticket of ticketIds)
                    await requireRegisteredTicket(caller, caller.sessionId, workflowId, ticket); };
            await checkGrant();
            if (workflowId !== null) {
                if (ticketIds.length === 0)
                    throw new ControlsError('invalid-input', 'delegation on workflow "' + workflowId + '" must name recorded ticketIds; record the ticket first, or omit workflowId for a ticketless research lane');
            }
            const cwd = r.worktree === undefined ? undefined : typeof r.worktree === 'string' && isAbsolute(r.worktree) && normalize(r.worktree) === r.worktree && !r.worktree.includes('\0') ? r.worktree : (() => { throw new ControlsError('invalid-input', 'worktree must be normalized absolute path'); })();
            if (cwd !== undefined && ports.capabilities.nativeInitialChildCwd === 'supported') {
                if (!ports.authorizeInitialChildCwd)
                    throw new ResourceError('unsupported', 'native initial cwd preflight unavailable; no creation intent was written');
                await ports.authorizeInitialChildCwd(exec, cwd);
                exec.signal.throwIfAborted();
                await checkGrant();
            }
            const fingerprint = createHash('sha256').update(JSON.stringify([caller.sessionId, r.description, r.prompt, provider, r.worktree ?? null, r.workflowId ?? null, r.ticketIds ?? []])).digest('hex');
            const journal = await ports.openUnitStorage('delegation_' + createHash('sha256').update(view.instance.instrumentInstanceId).digest('hex').slice(0, 48), parseDelegationJournal);
            const intent = await queue.run(async () => {
                await check(caller, caller.sessionId, exec.signal);
                const raw = await journal.read(), old = raw === undefined ? { revision: 0, rows: [] } : parseDelegationJournal(raw), prior = old.rows.find(row => row.operationId === operationId);
                if (prior) {
                    if (prior.fingerprint !== fingerprint)
                        throw new ControlsError('operation-conflict', 'delegation operationId changed request');
                    return { row: prior, replayed: true };
                }
                // Read existing receipts even if the current host no longer supports that
                // effect. A new explicit binding must fail before any durable intent.
                if (!ports.createContinuable)
                    throw new ResourceError('unsupported', 'native continuable creation is unavailable; no child was requested');
                if (cwd !== undefined && ports.capabilities.nativeInitialChildCwd !== 'supported')
                    throw new ResourceError('unsupported', 'nativeInitialChildCwd unsupported; no child was requested');
                const row = { operationId, parentSessionId: caller.sessionId, fingerprint, childId: randomUUID(), result: null };
                if (!await journal.compareAndSwap(old.revision, { revision: increment(old.revision), rows: [...old.rows, row] }))
                    throw new ControlsError('concurrent-update', 'delegation intent changed');
                return { row, replayed: false };
            });
            const saveResult = async (result) => queue.run(async () => { const old = parseDelegationJournal(await journal.read()); await requireDelegationPolicy(); if (!await journal.compareAndSwap(old.revision, { revision: increment(old.revision), rows: old.rows.map(row => row.operationId === operationId ? { ...row, result } : row) }))
                throw new ControlsError('concurrent-update', 'delegation outcome changed'); });
            // Current verifiable state is reported separately from the original result. Replay only reads;
            // it never creates, grants or rewrites history. An unreadable recovery is null, not a failure.
            const recoveryFor = async (childId) => {
                try {
                    const bindingRow = (await (await openWorktrees(view)).query(view.instance)).rows.find(row => row.value.operationId === operationId);
                    const assignmentRow = (await load()).assignments.find(row => row.sessionId === childId && row.parentSessionId === caller.sessionId);
                    await checkGrant();
                    return freeze({ binding: delegationBinding(bindingRow), assignment: delegationAssignment(assignmentRow, view.instance.instrumentInstanceId, workflowId, ticketIds) });
                }
                catch {
                    return null;
                }
            };
            if (intent.replayed) {
                if (intent.row.result !== null) {
                    // Legacy results lack the effect fields: only a recorded result proves the binding and
                    // grant; a failed/unknown recording is never upgraded by inference. Current readable
                    // state belongs in recovery, never in the original result.
                    const saved = record(intent.row.result, 'delegation result'), recorded = saved.recording === 'recorded';
                    const childId = typeof saved.childId === 'string' ? saved.childId : intent.row.childId;
                    return parseHostJson({ ...saved, ...(saved.creation === undefined && saved.accepted === true ? { creation: 'accepted' } : {}), ...(saved.binding === undefined ? { binding: recorded ? 'confirmed' : 'unknown' } : {}), ...(saved.assignment === undefined ? { assignment: recorded ? 'granted' : 'unknown' } : {}), replayed: true, recovery: await recoveryFor(childId) });
                }
                let accepted = null;
                try {
                    if ((await (await openWorktrees(view)).query(view.instance)).rows.some(row => row.value.operationId === operationId && row.value.acceptance === 'accepted'))
                        accepted = true;
                }
                catch { /* An unreadable binding leaves acceptance unknown; nothing is dispatched. */ }
                return parseHostJson({ accepted, childId: intent.row.childId, replayed: true, recording: 'unknown', ...(accepted === true ? { creation: 'accepted' } : {}), binding: 'unknown', assignment: 'unknown', recovery: await recoveryFor(intent.row.childId) });
            }
            await checkGrant();
            const registry = await openWorktrees(view);
            if (registry) {
                const registered = await queue.run(async () => { await requireDelegationPolicy(); return registry.registerIntent(view.instance, caller, { operationId, parentSessionId: caller.sessionId, plannedChildSessionId: intent.row.childId, requestedCwd: cwd ?? null, task: r.description, ...(ticketIds.length === 0 ? {} : { ticketIds }) }); });
                if (!registered.dispatch)
                    return parseHostJson({ accepted: registered.row.value.acceptance === 'accepted' ? true : null, childId: intent.row.childId, replayed: true, recording: 'unknown', ...(registered.row.value.acceptance === 'accepted' ? { creation: 'accepted' } : {}), binding: delegationBinding(registered.row), assignment: 'unknown', recovery: await recoveryFor(intent.row.childId) });
            }
            await checkGrant();
            let dispatch = null;
            if (view.policy.extensionEnabled && view.policy.features.windows.requested) {
                try {
                    const reservation = await track(view.instance.instrumentInstanceId, async () => { await requireDelegationPolicy(); return windowsProgram.reserveExecution(caller.principalId, caller.sessionId, { operationId: 'delegate-reserve:' + operationId, executionId: operationId, workflowId, localTicketId: ticketIds.length === 1 ? ticketIds[0] : null }); });
                    if (reservation.replayed || !reservation.dispatchable)
                        throw new ControlsError('operation-conflict', 'delegation reservation replay is not permission to redispatch');
                    dispatch = { childId: intent.row.childId, accepting: true, observed: false, execution: { principalId: caller.principalId, parentSessionId: caller.sessionId, workspaceId: view.instance.controlWorkspaceId, token: reservation.token, workflowId, localTicketId: ticketIds.length === 1 ? ticketIds[0] : null, dispatchedTicketIds: ticketIds, released: false, incarnation: null } };
                }
                catch (error) {
                    exec.signal.throwIfAborted();
                    if (error instanceof ControlsError && ['access-denied', 'invalid-input', 'operation-conflict', 'feature-disabled'].includes(error.code)) {
                        if (registry)
                            try {
                                await queue.run(async () => { if (await managingView(view, caller.sessionId))
                                    await registry.recordOutcome(view.instance, operationId, { acceptance: 'unknown', outcome: 'failed', diagnostic: String(error) }, caller); });
                            }
                            catch { /* A refused reservation still reports its failed intent. */ }
                        throw error;
                    }
                }
            }
            let receipt;
            try {
                exec.signal.throwIfAborted();
                await requireDelegationPolicy();
                const create = () => ports.createContinuable(exec, { provider, label: r.description, prompt: r.prompt, childId: intent.row.childId, ...(cwd === undefined ? {} : { cwd }) });
                receipt = await (dispatch ? nativeDispatch.run(dispatch, create) : create());
            }
            catch (error) {
                if (registry)
                    try {
                        await queue.run(async () => { if (await managingView(view, caller.sessionId))
                            await registry.recordOutcome(view.instance, operationId, { acceptance: 'unknown', outcome: exec.signal.aborted ? 'cancelled' : 'failed', diagnostic: String(error) }, caller); });
                    }
                    catch { /* Preserve native failure and no replay dispatch. */ }
                if (dispatch)
                    try {
                        await track(view.instance.instrumentInstanceId, async () => { if (await managingView(view, caller.sessionId))
                            await sendReceipt(dispatch.execution.token, 'unknown'); });
                    }
                    catch { }
                throw error;
            }
            finally {
                if (dispatch)
                    dispatch.accepting = false;
            }
            if (dispatch && !dispatch.observed)
                try {
                    await track(view.instance.instrumentInstanceId, async () => { if (await managingView(view, caller.sessionId))
                        await sendReceipt(dispatch.execution.token, 'unknown'); });
                }
                catch { }
            // The receipt already proved native acceptance: every later metadata failure keeps the
            // child identity and reports which effect actually happened. No post-acceptance path creates
            // again or grants implicitly.
            let binding = 'unknown', assignment = 'not-attempted';
            try {
                if (receipt.childId !== intent.row.childId) {
                    binding = 'unconfirmed';
                    throw new ControlsError('association-conflict', 'native child differs from planned identity');
                }
                try {
                    if (registry && (!ports.flushSession || !await ports.flushSession(receipt.childId, exec.signal)))
                        throw new ControlsError('storage-uncertain', 'accepted child native header checkpoint unavailable');
                }
                catch (error) {
                    binding = 'unknown';
                    throw error;
                }
                const facts = await (async () => { try {
                    return await ports.sessionFacts(receipt.childId, exec.signal);
                }
                catch (error) {
                    binding = error instanceof ControlsError && error.code === 'unknown-session' ? 'unconfirmed' : 'unknown';
                    throw error;
                } })();
                if (facts.header.id !== receipt.childId) {
                    binding = 'unconfirmed';
                    throw new ControlsError('association-conflict', 'native header differs from accepted child identity');
                }
                if (facts.header.origin !== 'subagent' || facts.header.parentSession !== caller.sessionId) {
                    binding = 'unconfirmed';
                    throw new ControlsError('association-conflict', 'native parent differs from actual caller');
                }
                if (registry && typeof facts.header.cwd !== 'string') {
                    binding = 'unconfirmed';
                    throw new ControlsError('association-conflict', 'native child cwd is unavailable');
                }
                if (registry) {
                    try {
                        await queue.run(async () => { await requireDelegationPolicy(); return delegationConfirmation.confirm(view.instance, operationId, { sessionId: facts.header.id, parentSessionId: facts.header.parentSession, cwd: facts.header.cwd }, caller); });
                    }
                    catch (error) {
                        binding = storageUncertain(error) ? 'unknown' : 'unconfirmed';
                        throw error;
                    }
                }
                binding = 'confirmed';
                // Assignment is a separate effect after a confirmed binding: a submission failure neither
                // rolls the binding back nor changes the accepted child identity.
                try {
                    await delegateAssignmentWrite.run(true, () => facade.assign(caller, { sessionId: receipt.childId, workflowId, ticketIds }, exec.signal));
                }
                catch (error) {
                    assignment = storageUncertain(error) ? 'unknown' : 'failed';
                    throw error;
                }
                assignment = 'granted';
            }
            catch (error) {
                if (registry && binding !== 'confirmed')
                    try {
                        await queue.run(async () => { if (await managingView(view, caller.sessionId))
                            await registry.recordOutcome(view.instance, operationId, { acceptance: 'accepted', outcome: 'accepted-unknown', diagnostic: String(error) }, caller); });
                    }
                    catch { /* Preserve the accepted child identity and the failed effect. */ }
                const failed = parseHostJson({ accepted: true, childId: receipt.childId, messageId: receipt.messageId, replayed: false, recording: 'failed', creation: 'accepted', binding, assignment, diagnostic: String(error) });
                try {
                    await saveResult(failed);
                }
                catch {
                    return parseHostJson({ ...record(failed, 'delegation result'), persistence: 'failed' });
                }
                return failed;
            }
            const result = parseHostJson({ accepted: true, childId: receipt.childId, messageId: receipt.messageId, replayed: false, recording: 'recorded', creation: 'accepted', binding: 'confirmed', assignment: 'granted' });
            try {
                await saveResult(result);
            }
            catch (error) {
                return parseHostJson({ ...record(result, 'delegation result'), recording: 'failed', persistence: 'failed', diagnostic: String(error) });
            }
            return result;
        },
        async assign(caller, input, signal) {
            const r = record(input, 'task delegation', ['sessionId', 'workflowId', 'ticketIds']), target = id(r.sessionId, 'child sessionId'), workflowId = optionalTicketId(r.workflowId, 'workflowId');
            const ticketIds = r.ticketIds === undefined ? [] : array(r.ticketIds, 'ticketIds').map(value => id(value, 'ticketId'));
            if (new Set(ticketIds).size !== ticketIds.length || workflowId === null && ticketIds.length > 0)
                throw new ControlsError('invalid-input', 'invalid assignment set: ticketIds must be unique and require an explicit workflowId');
            const parent = await identity(caller, caller.sessionId, signal), facts = await ports.sessionFacts(target, signal);
            if (facts.header.origin !== 'subagent' || facts.header.parentSession !== caller.sessionId)
                denied('task grant requires actual direct managed child');
            const child = await queue.run(async () => { requireManagementTool(parent, caller, 'assign'); await requireCollaboration(target, signal); return ensureSession(ports.operatorPrincipal, target, signal); });
            if (child.instance.instrumentInstanceId !== parent.instance.instrumentInstanceId)
                denied('cannot grant another owner instance');
            return track(parent.instance.instrumentInstanceId, async () => {
                await check(caller, caller.sessionId, signal);
                requireManagementTool(parent, caller, 'assign');
                signal.throwIfAborted();
                const currentParent = await controls.readSession(caller.principalId, caller.sessionId), currentChild = await controls.readSession(ports.operatorPrincipal, target);
                if (currentParent.instance.instrumentInstanceId !== currentChild.instance.instrumentInstanceId)
                    denied('task grant identity changed');
                return update(async (old) => {
                    const permission = await effectiveScope(old, caller.sessionId, currentParent);
                    const actual = await ports.sessionFacts(target, signal);
                    if (actual.header.origin !== 'subagent' || actual.header.parentSession !== caller.sessionId)
                        denied('task grant parent changed');
                    if (permission.kind === 'assigned' && ((workflowId !== null && permission.workflowId !== workflowId) || ticketIds.some(t => !permission.ticketIds.includes(t))))
                        denied('delegation exceeds current actual parent assignment');
                    if (workflowId !== null)
                        for (const ticket of ticketIds)
                            await requireRegisteredTicket(caller, caller.sessionId, workflowId, ticket);
                    return { ...old, assignments: [...old.assignments.filter(a => a.sessionId !== target), { sessionId: target, parentSessionId: caller.sessionId, instrumentInstanceId: currentParent.instance.instrumentInstanceId, workflowId, ticketIds }] };
                });
            });
        },
        async dispose() { closing = true; notificationLifetime.abort(); observationLifetime.abort(); guard(); await Promise.allSettled([...notificationFlights.values()]); await queue.drain(); nativeDispatch.disable(); cachedSessions.clear(); nativeWindows.clear(); baselines.clear(); managedExecutions.clear(); }
    };
    // Reconstruct only metadata/known host objects. Never resume a cold session for a dashboard.
    for (const agent of ports.liveAgents()) {
        const caller = { kind: 'agent', principalId: 'agent:' + agent.id, sessionId: agent.id };
        if (!await allowsCollaboration(agent.id, undefined, undefined, agent.session.header.origin === 'subagent'))
            continue;
        try {
            const view = await identity(caller, agent.id);
            await track(view.instance.instrumentInstanceId, () => initialize(view));
            if (!readmitted.has(view.instance.instrumentInstanceId) && await allowsView(view, agent.id)) {
                readmitted.add(view.instance.instrumentInstanceId);
                await readmitPersistedLanes(view);
            }
            if (view.instance.ownerSessionId === agent.id)
                scheduleNotification(agent.id, true);
        }
        catch (error) {
            if (!(error instanceof ControlsError) || !['unknown-session', 'unknown-workspace', 'feature-disabled'].includes(error.code))
                throw error;
        }
    }
    return facade;
}
