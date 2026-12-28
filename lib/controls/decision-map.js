import { ControlsError, boundedArray, freeze, id, increment, invalid, record, revision } from './validation.js';
import { immutableDocumentParser } from './versioned-storage.js';
import { digest } from './delivery-map-source.js';
import { extractDecisions, parseMapping } from './decision-map-source.js';
const barrierKey = (mapping) => digest(JSON.stringify([mapping.source, mapping.section]));
// parseMapping expands defaults and orders every field. Handoffs may rename the workflow,
// but changing how the same bytes are interpreted must not create another watermark.
const selectorHash = ({ rows, revision, fields }) => digest(JSON.stringify([rows, revision, fields]));
const conflict = () => { throw new ControlsError('revision-conflict', 'decision source or configuration changed; read mapped again'); };
const parse = immutableDocumentParser(value => {
    const raw = record(value, 'decision bindings', ['schemaVersion', 'key', 'revision', 'sessions', 'barriers']);
    if (raw.schemaVersion !== 1)
        invalid('unsupported decision bindings');
    const sessions = boundedArray(raw.sessions, 'sessions', 256).map(item => {
        const session = record(item, 'session', ['key', 'bindings', 'receipts']);
        const bindings = boundedArray(session.bindings, 'bindings', 8).map(parseMapping);
        const receipts = boundedArray(session.receipts, 'receipts', 4096).map(entry => {
            const r = record(entry, 'receipt', ['operationId', 'hash']);
            return { operationId: id(r.operationId, 'operationId'), hash: id(r.hash, 'hash') };
        });
        if (new Set(receipts.map(r => r.operationId)).size !== receipts.length || new Set(bindings.map(b => b.workflowId)).size !== bindings.length
            || new Set(bindings.map(b => JSON.stringify([b.source, b.section]))).size !== bindings.length)
            invalid('duplicate decision binding or receipt');
        return { key: id(session.key, 'session key'), bindings, receipts };
    });
    if (new Set(sessions.map(s => s.key)).size !== sessions.length)
        invalid('duplicate decision scope');
    const barriers = boundedArray(raw.barriers, 'barriers', 256).map(item => {
        const b = record(item, 'barrier', ['key', 'root', 'selectors', 'revision', 'hash', 'marks']);
        const marks = boundedArray(b.marks, 'marks', 256).map(entry => {
            const mark = record(entry, 'question mark', ['key', 'length', 'hash']);
            return { key: id(mark.key, 'key'), hash: id(mark.hash, 'hash'), length: revision(mark.length, 'length') };
        });
        if (new Set(marks.map(m => m.key)).size !== marks.length)
            invalid('duplicate question watermark');
        return { key: id(b.key, 'key'), root: id(b.root, 'root'), selectors: id(b.selectors, 'selectors'),
            hash: id(b.hash, 'hash'), revision: revision(b.revision, 'revision'), marks };
    });
    const selectors = new Map(barriers.map(b => [b.key, b.selectors]));
    if (selectors.size !== barriers.length || sessions.some(s => s.bindings.some(m => selectors.get(barrierKey(m)) !== selectorHash(m))))
        invalid('inconsistent source watermarks');
    return freeze({ schemaVersion: 1, revision: revision(raw.revision, 'revision'), key: id(raw.key, 'workspace key'), sessions, barriers });
});
export async function openDecisionMap(instance, open, read, signal) {
    const key = digest(instance.controlWorkspaceId), scope = digest(JSON.stringify([instance.instrumentInstanceId, instance.ownerSessionId]));
    const store = await open('decision_map_' + key.slice(0, 40), parse);
    const initial = await store.read();
    signal.throwIfAborted();
    let doc = initial === undefined ? { schemaVersion: 1, key, revision: 0, sessions: [], barriers: [] } : parse(initial);
    if (doc.key !== key)
        throw new ControlsError('invalid-state', 'wrong decision map scope');
    const session = () => doc.sessions.find(s => s.key === scope) ?? { key: scope, bindings: [], receipts: [] };
    async function verify(snapshot) {
        const latest = await store.read();
        signal.throwIfAborted();
        if (doc !== snapshot || (latest === undefined ? 0 : parse(latest).revision) !== snapshot.revision)
            conflict();
    }
    async function commit(snapshot, next) {
        signal.throwIfAborted();
        if (doc !== snapshot || !await store.compareAndSwap(snapshot.revision, next))
            conflict();
        doc = next;
    }
    // An explicit handoff binds independently, but cannot escape an observed source watermark.
    async function load(mapping, barriers) {
        const { root, text } = await read(instance, mapping.source, signal);
        signal.throwIfAborted();
        const key = barrierKey(mapping), old = barriers.find(b => b.key === key);
        const selectors = selectorHash(mapping);
        if (old && old.selectors !== selectors)
            conflict();
        const { revision, hash, marks, rows, diverged } = extractDecisions(text, mapping, old?.marks ?? []);
        const stale = diverged || !!old && (old.root !== digest(root) || old.revision > revision || old.revision === revision && old.hash !== hash);
        const next = !stale && old?.revision !== revision ? { key, root: digest(root), selectors, revision, hash, marks } : undefined;
        return { root, text, revision, hash, rows, stale, next };
    }
    function advance(barriers, next) {
        if (!next)
            return;
        const index = barriers.findIndex(b => b.key === next.key);
        if (index < 0)
            barriers.push(next);
        else
            barriers[index] = next;
    }
    async function apply(request, authorize) {
        const input = record(request, 'decision map request');
        const action = input.action;
        if (action !== 'map' && action !== 'unmap')
            invalid('expected map or unmap');
        record(input, 'decision map request', ['action', 'operationId', 'expectedRevision', action === 'map' ? 'mapping' : 'workflowId']);
        const operationId = id(input.operationId, 'operationId'), expected = revision(input.expectedRevision, 'expectedRevision');
        const mapping = action === 'map' ? parseMapping(input.mapping) : undefined;
        const workflowId = mapping?.workflowId ?? id(input.workflowId, 'workflowId');
        const hash = digest(JSON.stringify([action, expected, workflowId, mapping]));
        const snapshot = doc, { receipts, bindings } = session();
        const prior = receipts.findIndex(r => r.operationId === operationId);
        await authorize();
        await verify(snapshot);
        if (prior >= 0) {
            if (receipts[prior].hash !== hash)
                throw new ControlsError('operation-conflict', 'decision map operationId already used');
            return { action, operationId, appliedRevision: prior + 1, configuration: receipts.length, replayed: true };
        }
        if (expected !== receipts.length)
            conflict();
        const old = bindings.find(b => b.workflowId === workflowId);
        const updated = bindings.filter(b => b !== old), barriers = [...doc.barriers];
        if (mapping) {
            if (old && JSON.stringify(old) !== JSON.stringify(mapping))
                conflict();
            const current = await load(mapping, barriers);
            if (current.stale)
                conflict();
            advance(barriers, current.next);
            updated.push(mapping);
        }
        else if (!old)
            conflict();
        const next = { key: scope, bindings: updated, receipts: [...receipts, { operationId, hash }] };
        const candidate = parse({ ...doc, barriers, revision: increment(doc.revision), sessions: [...doc.sessions.filter(s => s.key !== scope), next] });
        await authorize();
        await commit(snapshot, candidate);
        return { action, operationId, appliedRevision: next.receipts.length, configuration: next.receipts.length, replayed: false };
    }
    async function view() {
        const snapshot = doc, { bindings, receipts } = session();
        await verify(snapshot);
        if (!bindings.length)
            return undefined;
        const sources = [], rows = [];
        const barriers = [...snapshot.barriers];
        const candidates = [];
        for (const mapping of bindings) {
            const { workflowId, source } = mapping;
            try {
                const current = await load(mapping, barriers);
                if (current.stale) {
                    sources.push({ workflowId, source, revision: current.revision, hash: null, status: 'stale', readAt: Date.now() });
                    continue;
                }
                candidates.push({ index: sources.length, current });
                sources.push({ workflowId, source, revision: current.revision, hash: current.hash, status: 'current', readAt: Date.now() });
            }
            catch {
                signal.throwIfAborted();
                sources.push({ workflowId, source, revision: null, hash: null, status: 'unavailable', readAt: null });
            }
        }
        // The host checks one file per read. Fence the entire first pass before exposing
        // rows or advancing any affected watermark, without a second YAML parse.
        for (const { index, current } of candidates) {
            if (bindings.length > 1) {
                const { workflowId, source } = sources[index];
                try {
                    const latest = await read(instance, source, signal);
                    signal.throwIfAborted();
                    if (latest.root !== current.root || latest.text !== current.text) {
                        sources[index] = { workflowId, source, revision: null, hash: null, status: 'stale', readAt: Date.now() };
                        continue;
                    }
                }
                catch {
                    signal.throwIfAborted();
                    sources[index] = { workflowId, source, revision: null, hash: null, status: 'unavailable', readAt: null };
                    continue;
                }
            }
            advance(barriers, current.next);
            rows.push(...current.rows);
        }
        if (barriers.some((b, i) => snapshot.barriers[i] !== b)) {
            await commit(snapshot, parse({ ...snapshot, revision: increment(snapshot.revision), barriers }));
        }
        else
            await verify(snapshot);
        signal.throwIfAborted();
        const pending = sources.every(s => s.status === 'current') ? rows.filter(row => row.value.pending).length : null;
        return freeze({ configuration: receipts.length, sources, rows, pending });
    }
    return { get active() { return !!session().bindings.length; }, get configuration() { return session().receipts.length; }, apply, view };
}
export function mappedDecisionsPage(view, configuration, request) {
    const raw = record(request, 'mapped', ['action', 'offset', 'version']);
    if (raw.action !== 'mapped')
        invalid('expected mapped');
    const offset = revision(raw.offset === undefined ? 0 : raw.offset, 'offset');
    const sources = view?.sources ?? [];
    const version = digest(JSON.stringify([configuration, sources.map(({ readAt: _, ...source }) => source)]));
    if (view && view.configuration !== configuration || offset > sources.length || (offset || raw.version !== undefined) && raw.version !== version)
        conflict();
    const page = sources.slice(offset, offset + 4).map(({ hash: _, ...source }) => source);
    const end = offset + page.length;
    return { configuration, sources: page, version, next: end < sources.length ? { action: 'mapped', kind: 'decisions', offset: end, version } : null };
}
