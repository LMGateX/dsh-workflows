import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodeSnapshot, loadSource, publicationIdentity, recheckGitManifest, restoreSnapshot, sourceStamp } from './loader.js';
import { releaseDetails } from './release-evidence.js';
const quiet = 15_000;
const token = (value) => createHash('sha256').update(value).digest('hex');
export const editOwner = (workspaceId, sessionId) => JSON.stringify([workspaceId, sessionId]);
export const ownerToken = token;
export function startEdit(guard, owner) {
    return { ...guard, held: true, edit: { owner, id: randomUUID(), startedAt: Date.now(), baseRevision: guard.active } };
}
const message = (error) => error instanceof Error ? error.message : String(error);
function identify({ releaseVersion, releaseEvidence, ...value }, source) {
    // A physical publication can serve ordinary and versioned registrations.
    return { ...value, id: source.id, name: source.name,
        ...releaseDetails(source, value.revision, value.sourceCommit, releaseVersion === source.subdir ? releaseEvidence?.manifestSha256 : undefined) };
}
// Publication is serialized per physical selection. Readers never see a candidate
// before the final stamp check and, for explicit changes, the durable guard CAS.
export class SourceCache {
    invalidate;
    previouslyBound;
    entries = new Map();
    directory;
    controller = new AbortController();
    timer;
    checking = false;
    constructor(invalidate, previouslyBound) {
        this.invalidate = invalidate;
        this.previouslyBound = previouslyBound;
        this.timer = setInterval(() => { void this.check(); }, 2000);
        this.timer.unref();
    }
    async close() {
        clearInterval(this.timer);
        this.controller.abort();
        await Promise.allSettled([...this.entries.values()].map(row => row.tail));
        if (this.directory)
            await rm(await this.directory, { recursive: true, force: true });
    }
    resetObservers() {
        for (const row of this.entries.values())
            row.observed = false;
    }
    entry(source, root) {
        const { key, path } = publicationIdentity(source, root);
        let row = this.entries.get(key);
        if (!row) {
            row = { key, path, source, root, observed: false, usedAt: Date.now(), generation: 0 };
            this.entries.set(key, row);
        }
        row.usedAt = Date.now();
        return row;
    }
    async run(row, task) {
        const previous = row.tail;
        let done;
        const tail = row.tail = new Promise(resolve => { done = resolve; });
        try {
            await previous;
            this.controller.signal.throwIfAborted();
            return await task();
        }
        finally {
            done();
            if (row.tail === tail)
                delete row.tail;
        }
    }
    async check() {
        if (this.checking)
            return;
        this.checking = true;
        try {
            for (const [key, row] of this.entries) {
                if (this.controller.signal.aborted)
                    break;
                if (row.tail)
                    continue;
                if (!row.observed && Date.now() - row.usedAt > 60_000) {
                    this.entries.delete(key);
                    continue;
                }
                if (row.observed) {
                    try {
                        await this.run(row, async () => {
                            await this.init(row, row.observer);
                            await this.observe(row, false, row.observer);
                        });
                    }
                    catch { /* reported on read */ }
                }
            }
        }
        finally {
            this.checking = false;
        }
    }
    stamp(row) { return sourceStamp(row.source, row.root, this.controller.signal); }
    async candidate(row, stamp, checkRelease = true) {
        const generation = row.generation;
        const signal = this.controller.signal;
        this.directory ??= mkdtemp(join(tmpdir(), 'dsh-workflows-'));
        const next = await loadSource(row.source, row.root, await this.directory, signal, checkRelease);
        const after = await this.stamp(row);
        if (generation !== row.generation || stamp !== after || (row.source.branch && (next.sourceCommit ?? next.revision) !== stamp)) {
            throw new Error('Workflow changed during validation; retry');
        }
        signal.throwIfAborted();
        return next;
    }
    changed(row, previous, revision) {
        // Stopping background observation is not a release of every pinned reader.
        // An explicit later publication still replaces the previously bound bytes.
        if (previous !== revision && (row.observed || previous !== undefined && this.previouslyBound?.(row.path)))
            this.invalidate(row.path);
    }
    publish(row, next, stamp) {
        const previous = row.value?.revision;
        row.value = next;
        row.stamp = stamp;
        delete row.failure;
        delete row.dirtyAt;
        this.changed(row, previous, next.revision);
    }
    async commit(row, next, stamp, host, expected) {
        const guard = row.guard;
        if (host && (guard.edit || guard.held || guard.stamp !== stamp || guard.active !== next.revision || !guard.payload)) {
            const payload = await encodeSnapshot(next, this.controller.signal);
            if (stamp !== await this.stamp(row))
                throw new Error('Workflow changed while saving snapshot; retry');
            row.guard = await host.protect({ key: row.key, revision: guard.revision, manual: guard.manual,
                held: false, active: next.revision, stamp, payload }, expected);
        }
        this.publish(row, next, stamp);
    }
    async observe(row, force, host, defer = false) {
        // Re-discovery belongs to the subscription, not the immutable snapshot.
        // Even an explicit refresh must work after branch deletion or local GC.
        if (row.source.git && row.value)
            return row.value;
        const protectedSource = row.guard?.held || row.guard?.manual;
        try {
            const stamp = await this.stamp(row).catch(error => { delete row.stamp; throw error; });
            if (row.stamp !== stamp) {
                row.stamp = stamp;
                row.dirtyAt = Date.now();
                row.generation++;
                delete row.failure;
            }
            if (row.value && (defer || protectedSource || (!force && (row.failure || row.dirtyAt === undefined || Date.now() - row.dirtyAt < quiet))))
                return row.value;
            if (!row.value && row.failure && !force)
                throw new Error(row.failure);
            // A matching execution digest cannot identify the original unfiltered package.
            const next = await this.candidate(row, stamp, !protectedSource);
            if (protectedSource && next.revision !== row.guard?.active)
                throw new Error('Saved snapshot unavailable; review and apply this workflow');
            if (protectedSource) {
                // A 0.5 guard has only a digest. Upgrade it only from identical bytes.
                if (host && !row.guard?.payload)
                    row.guard = await host.protect({ ...row.guard, stamp, payload: await encodeSnapshot(next, this.controller.signal) });
                this.publish(row, next, stamp);
            }
            else
                await this.commit(row, next, stamp, host);
            return next;
        }
        catch (error) {
            row.failure = message(error);
            // Keep an invalid candidate quarantined until another stamp or explicit retry.
            if ((!force || protectedSource) && row.value)
                return row.value;
            throw error;
        }
    }
    async read(source, root, observe, force = false, host, defer = false) {
        const row = this.entry(source, root);
        return this.run(row, async () => {
            row.source = source;
            row.root = root;
            await this.init(row, host);
            // Only an authorized foreground read can reopen the pinned tree. A failed
            // check is sticky until refresh; observers and hot lookups stay offline.
            if (host && source.git && row.value && (row.pendingGitProof || force)) {
                const manifest = await recheckGitManifest(source, row.value, this.controller.signal);
                row.value = { ...row.value, ...releaseDetails(source, row.value.revision, row.value.sourceCommit, manifest) };
                delete row.pendingGitProof;
            }
            if (observe && host)
                row.observer = host;
            try {
                return identify(await this.observe(row, force, host, defer), source);
            }
            finally {
                row.observed ||= observe;
            }
        });
    }
    async init(row, host) {
        if (!host) {
            row.guard ??= { key: row.key, revision: 0, manual: false, held: false, active: null };
            return;
        }
        const guard = await host.guard(row.key);
        if (row.guard?.revision === guard.revision && row.guard?.active === guard.active)
            return;
        const previous = row.value?.revision;
        row.guard = guard;
        row.generation++;
        delete row.dirtyAt;
        delete row.failure;
        delete row.stamp;
        delete row.value;
        delete row.pendingGitProof;
        if (!guard.payload || !guard.active)
            return;
        this.directory ??= mkdtemp(join(tmpdir(), 'dsh-workflows-'));
        try {
            row.value = await restoreSnapshot(row.source, guard.active, guard.payload, await this.directory, this.controller.signal);
            if (row.source.git)
                row.pendingGitProof = true;
            row.stamp = guard.stamp;
            this.changed(row, previous, guard.active);
        }
        catch (error) {
            row.failure = message(error);
            // A damaged protected snapshot cannot promote an unreviewed working tree.
            this.controller.signal.throwIfAborted();
        }
    }
    async preview(source, root) {
        const row = this.entry(source, root);
        return this.run(row, async () => {
            const draft = { ...row, source, root };
            return this.candidate(draft, await this.stamp(draft));
        });
    }
    status(source, root, owner, fromAgent = false) {
        const { guard, value, failure, dirtyAt } = this.entry(source, root);
        const edit = guard?.edit;
        return { mode: guard?.manual ? 'manual' : 'auto',
            state: edit ? 'editing' : guard?.held ? 'held' : failure ? 'failed' : dirtyAt !== undefined ? 'pending' : 'active',
            ...(value ? { revision: value.revision } : {}), ...(failure ? { error: failure } : {}),
            ...(edit ? { startedAt: edit.startedAt, ...(edit.baseRevision ? { baseRevision: edit.baseRevision } : {}),
                ...(owner && token(owner) === edit.owner ? { editId: edit.id } : fromAgent ? {} : { takeoverToken: token(edit.id) }) } : {}) };
    }
    async operate(source, root, host, revision, operation, owner, editId, takeoverToken) {
        if (source.git && operation !== 'status' && operation !== 'preview') {
            throw new Error('Git workflow releases are immutable; publish a new version instead');
        }
        const row = this.entry(source, root);
        return this.run(row, async () => {
            row.source = source;
            row.root = root;
            await this.init(row, host);
            const edit = row.guard.edit;
            const current = owner && token(owner);
            const save = async (next) => {
                row.guard = await host.protect(next, revision);
                row.generation++;
            };
            if (operation === 'status')
                return;
            if (operation === 'preview')
                return identify(await this.candidate(row, await this.stamp(row)), source);
            if (operation === 'begin' || operation === 'takeover') {
                if (!current)
                    throw new Error('An owner session is required for editing');
                if (operation === 'takeover') {
                    if (!edit || current === edit.owner || token(edit.id) !== takeoverToken)
                        throw new Error('Edit changed; confirm takeover again');
                }
                else if (edit) {
                    if (edit.owner !== current)
                        throw new Error('Another session owns this edit');
                    return; // resuming an edit never rotates its ID or start time
                }
                if (!row.value && !row.guard.held && !row.guard.manual)
                    await this.observe(row, false, host);
                await save(startEdit(row.guard, current));
                return;
            }
            const owns = edit && edit.owner === current && edit.id === editId;
            if (operation === 'finish' || operation === 'cancel') {
                if (!owns)
                    throw new Error('Missing, foreign or superseded edit transaction');
            }
            else if (operation === 'hold') {
                if (edit ? !owns && token(edit.id) !== takeoverToken : takeoverToken || editId)
                    throw new Error('Edit changed; confirm interruption again');
            }
            else if (edit)
                throw new Error('Finish or interrupt editing first');
            if (operation === 'hold' || operation === 'cancel') {
                const { edit: _edit, ...guard } = row.guard;
                await save({ ...guard, held: true });
                return;
            }
            if (operation === 'auto' || operation === 'manual') {
                if (!row.value && !row.guard.held && !row.guard.manual)
                    await this.observe(row, false, host);
                await save({ ...row.guard, manual: operation === 'manual', held: row.guard.held || !row.value });
                return;
            }
            if (operation !== 'apply' && operation !== 'finish')
                throw new Error('Unknown publication operation');
            try {
                const stamp = await this.stamp(row);
                const next = await this.candidate(row, stamp);
                await this.commit(row, next, stamp, host, revision);
            }
            catch (error) {
                row.failure = message(error);
                throw error;
            }
        });
    }
}
