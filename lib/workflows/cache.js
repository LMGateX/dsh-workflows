import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadSource, sourceChanged } from './loader.js';
// One private resource tree per provider lifetime. Poll only sources selected by live agents,
// not user-typed preview paths. Git ref changes need not touch the checked-out directory.
export class SourceCache {
    invalidate;
    entries = new Map();
    directory;
    controller = new AbortController();
    timer;
    checking = false;
    constructor(invalidate) {
        this.invalidate = invalidate;
        this.timer = setInterval(() => { void this.check(); }, 2000);
        this.timer.unref();
    }
    async close() {
        clearInterval(this.timer);
        this.controller.abort();
        await Promise.allSettled([...this.entries.values()].map(row => row.pending));
        if (this.directory)
            await rm(await this.directory, { recursive: true, force: true });
    }
    resetObservers() {
        for (const row of this.entries.values())
            row.observed = false;
    }
    async check() {
        if (this.checking)
            return;
        this.checking = true;
        try {
            for (const [key, row] of this.entries) {
                if (!row.pending && !row.observed && Date.now() - row.usedAt > 60_000) {
                    this.entries.delete(key);
                    continue;
                }
                if (this.controller.signal.aborted)
                    break;
                if (!row.observed || row.pending)
                    continue;
                try {
                    await this.load(row, false);
                }
                catch { /* stored in row and reported on read */ }
            }
        }
        finally {
            this.checking = false;
        }
    }
    async load(row, force) {
        if (row.pending)
            return row.pending;
        const signal = this.controller.signal;
        signal.throwIfAborted();
        const previous = row.value;
        const priorFailure = row.failure;
        row.pending = (async () => {
            if (!force && !priorFailure && previous && !await sourceChanged(row.source, row.root, previous, signal))
                return previous;
            this.directory ??= mkdtemp(join(tmpdir(), 'dsh-workflows-'));
            return loadSource(row.source, row.root, await this.directory, signal);
        })();
        try {
            const next = await row.pending;
            signal.throwIfAborted();
            row.value = next;
            delete row.failure;
            if (row.observed && (priorFailure || (previous && previous.revision !== next.revision)))
                this.invalidate();
            return next;
        }
        catch (error) {
            row.failure = error instanceof Error ? error.message : String(error);
            throw error;
        }
        finally {
            delete row.pending;
        }
    }
    async read(source, root, observe, force = false) {
        const key = JSON.stringify([root, source.id, source.name, source.path, source.subdir, source.branch, source.hideCompanions === true]);
        let row = this.entries.get(key);
        if (!row) {
            row = { source, root, observed: false, usedAt: Date.now() };
            this.entries.set(key, row);
        }
        row.usedAt = Date.now();
        row.observed ||= observe;
        return this.load(row, force);
    }
}
