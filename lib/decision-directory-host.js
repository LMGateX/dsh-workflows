import { symbols } from '@deepseek-ai/cordis';
import { SessionId } from '@deepseek-ai/dsh-session';
import { WorkspaceId } from '@deepseek-ai/dsh-workspace';
import { randomUUID } from 'node:crypto';
import { lstat, opendir } from 'node:fs/promises';
import { dirname, isAbsolute, join, normalize, resolve } from 'node:path';
import { watch } from 'node:fs';
import { waitForAbort } from './controls/read-wait.js';
import { digest, MAX_SOURCE_BYTES } from './controls/delivery-map-source.js';
import { ControlsError } from './controls/validation.js';
function unavailable() { throw new ControlsError('access-denied', 'decision directory unavailable'); }
function provider(value) { return Reflect.get(value, symbols.original) ?? value; }
async function locate(ctx, instance, mapping, signal, authorize) {
    signal.throwIfAborted();
    const current = await authorize(instance, signal);
    signal.throwIfAborted();
    const owner = SessionId(instance.ownerSessionId), agent = ctx.agents.get(owner);
    const row = ctx.workspaceRegistry.get(WorkspaceId(instance.controlWorkspaceId));
    const fs = ctx.get('fs'), sandbox = ctx.get('sandboxPolicy');
    if (!agent || !row || !fs || !sandbox || !current() || !mapping.collection)
        return unavailable();
    const session = agent.session, permission = sandbox.resolve({ session });
    const root = ctx.workspaceRegistry.environments.mainDirectory(row.defaultEnvironmentId);
    if (!isAbsolute(root) || normalize(root) !== root || !['workspace-write', 'read-only', 'danger-full-access'].includes(permission.mode))
        return unavailable();
    const authority = () => {
        const live = ctx.get('fs'), policy = ctx.get('sandboxPolicy');
        if (!current() || ctx.workspaceRegistry.resolveBySession(owner) !== row || ctx.agents.get(owner) !== agent
            || agent.session !== session || !live || !policy
            || provider(live) !== provider(fs) || provider(policy) !== provider(sandbox))
            return unavailable();
        const latest = policy.resolve({ session });
        if (latest.mode !== permission.mode || latest.workspaceRoot !== permission.workspaceRoot)
            return unavailable();
    };
    const check = () => { signal.throwIfAborted(); authority(); };
    check();
    const base = await fs.resolve(root, { signal });
    check();
    if (fs.processPath(base) !== root || fs.processPathFromHostPath(root) !== root
        || permission.mode === 'workspace-write' && !fs.contains(await fs.resolve(permission.workspaceRoot, { signal }), base))
        return unavailable();
    const directory = async (path) => {
        check();
        if ((await fs.lstat(path, {}, signal))?.type !== 'directory')
            return unavailable();
        signal.throwIfAborted();
        const target = await fs.resolve(path, { signal });
        check();
        if (fs.processPath(target) !== path || fs.processPathFromHostPath(path) !== path || !fs.contains(base, target))
            return unavailable();
        const stat = await lstat(path, { bigint: true });
        if (!stat.isDirectory())
            return unavailable();
        return [stat.dev, stat.ino, stat.birthtimeNs].join(':');
    };
    const versions = [];
    const metadata = async (path) => {
        check();
        const entry = await fs.lstat(path, {}, signal);
        if (entry?.type !== 'file' || (entry.size ?? 0) > 4096)
            return unavailable();
        signal.throwIfAborted();
        const target = await fs.resolve(path, { signal });
        check();
        if (fs.processPath(target) !== path || fs.processPathFromHostPath(path) !== path || !fs.contains(base, target))
            return unavailable();
        versions.push(entry.version);
        const bytes = await fs.readBytes(target, signal, 4096);
        signal.throwIfAborted();
        if ((await fs.lstat(path, {}, signal))?.version !== entry.version)
            return unavailable();
        check();
        return new TextDecoder('utf8', { fatal: true }).decode(bytes).replace(/\r?\n$/u, '');
    };
    const names = mapping.source.split('/');
    const linked = names[0] === '.agents' && names[1] === 'worktrees' && names.length >= 4;
    if (names.length > 24 || names.slice(linked ? 2 : 0).some(part => !/^[\p{L}\p{N}_-][\p{L}\p{N}_.-]*$/u.test(part)))
        return unavailable();
    const ids = [await directory(root)];
    let path = root;
    for (const [index, name] of names.entries()) {
        path = join(path, name);
        ids.push(await directory(path));
        check();
        if (!(linked && index === 2) && await fs.lstat(join(path, '.git'), {}, signal))
            return unavailable();
    }
    const git = join(root, '.git');
    ids.push(await directory(git), await directory(join(git, 'objects')), await directory(join(git, 'refs')));
    const { prefix, extension, layout, branch } = mapping.collection;
    let admin = git;
    if (linked) {
        const tree = join(root, ...names.slice(0, 3)), pointer = join(tree, '.git');
        const ref = await metadata(pointer);
        if (!ref.startsWith('gitdir: '))
            return unavailable();
        admin = resolve(tree, ref.slice(8));
        // Never probe an arbitrary path from a gitfile: it must directly name this
        // workspace's registration, which in turn has to point to this checkout.
        const registrations = join(git, 'worktrees');
        if (dirname(admin) !== registrations)
            return unavailable();
        ids.push(await directory(registrations), await directory(admin));
        if (resolve(admin, await metadata(join(admin, 'gitdir'))) !== pointer
            || resolve(admin, await metadata(join(admin, 'commondir'))) !== git)
            return unavailable();
    }
    if (await metadata(join(admin, 'HEAD')) !== 'ref: refs/heads/' + branch)
        return unavailable();
    const member = (name, month) => {
        if (!name.startsWith(prefix + '-') || !name.endsWith('.' + extension))
            return false;
        const id = name.slice(prefix.length + 1, -extension.length - 1);
        if (!/^[0-9]{8}-[0-9]{4}$/u.test(id) || id.startsWith('0000') || id.endsWith('-0000'))
            return false;
        const date = id.slice(0, 4) + '-' + id.slice(4, 6) + '-' + id.slice(6, 8);
        const at = Date.parse(date);
        return (!month || month === date.slice(0, 7)) && Number.isFinite(at) && new Date(at).toISOString().startsWith(date);
    };
    const identity = digest(JSON.stringify([root, path, ids]));
    // FsPathInfo has no link count. Member bytes still go through the SDK reader.
    const regular = async (name) => {
        const file = join(path, name);
        if (fs.processPathFromHostPath(file) !== file)
            return unavailable();
        signal.throwIfAborted();
        const stat = await lstat(file);
        if (!stat.isFile() || stat.nlink !== 1 || stat.size > MAX_SOURCE_BYTES)
            return unavailable();
    };
    const validateChange = async (name) => {
        if (layout === 'monthly')
            await directory(join(path, dirname(name)));
        check();
        const item = await fs.lstat(join(path, name), {}, signal);
        if (!item)
            return false; // deletion; the caller cannot read it as current
        if (item.type !== 'file')
            return unavailable();
        check();
        await regular(name);
        return true;
    };
    return { root, path, identity, revision: JSON.stringify([identity, ...versions]), check, authority, directory, member,
        monthly: layout === 'monthly', signal, validateChange, regular };
}
// The SDK's listDir resolves even unrelated links. Stream no-follow dirents only
// after authorization. A paused model read owns at most one cursor, never a task.
class Census {
    files = [];
    #folders = ['']; // root, then each discovered month
    #next = 0;
    #checked = 0;
    #cursor;
    #disposed = false;
    dispose() {
        this.#disposed = true;
        if (this.#cursor) {
            void this.#cursor.dir.close().catch(() => { });
            this.#cursor = undefined;
        }
    }
    async scan(source, listen) {
        while (this.#next < this.#folders.length) {
            const month = this.#folders[this.#next], path = join(source.path, month);
            const identity = await source.directory(path);
            source.check();
            if (!this.#cursor) {
                listen(path, month);
                const dir = await opendir(path);
                if (this.#disposed) {
                    await dir.close();
                    return unavailable();
                }
                this.#cursor = { dir, identity, done: false };
            }
            const cursor = this.#cursor;
            if (cursor.identity !== identity)
                return unavailable();
            while (!cursor.done || this.#checked < this.files.length) {
                source.signal.throwIfAborted();
                if (cursor.done || this.files.length - this.#checked >= 32) {
                    source.check();
                    const issued = [];
                    for (let i = this.#checked; i < this.files.length && !source.signal.aborted; i++) {
                        issued.push(source.regular(this.files[i]));
                    }
                    await Promise.all(issued);
                    this.#checked += issued.length;
                    continue;
                }
                // Account for a returned entry even when cancellation raced this read.
                // The next iteration checks cancellation before dispatching any more IO.
                const item = await cursor.dir.read();
                if (!item) {
                    cursor.done = true;
                    continue;
                }
                if (source.monthly && !month) {
                    if (!/^[0-9]{4}-(?:0[1-9]|1[0-2])$/u.test(item.name) || item.name.startsWith('0000')
                        || !item.isDirectory() || this.#folders.length > MAX_MONTHS)
                        return unavailable();
                    this.#folders.push(item.name);
                }
                else {
                    if (this.files.length >= MAX_FILES || !item.isFile() || !source.member(item.name, month))
                        return unavailable();
                    this.files.push(month ? month + '/' + item.name : item.name);
                }
            }
            if (identity !== await source.directory(path))
                return unavailable();
            this.#cursor = undefined;
            await cursor.dir.close();
            this.#next++;
        }
        source.check();
        return this.files.sort();
    }
}
const MAX_FILES = 100_000, MAX_MONTHS = 512;
const RECONCILE_MS = 300_000, IDLE_MS = 120_000;
const MAX_SCOPES = 32, MAX_WATCHES = 1024, MAX_CHANGES = 4096;
// No member bodies, durable watermarks or permission decisions are cached here.
// Keep one previous transition so peers on the same cut can share the delta.
class Scope {
    instance;
    cancel = new AbortController();
    lifetime = new AbortController();
    watchers = [];
    dirty = new Set();
    names = new Set();
    census;
    token = randomUUID();
    prior;
    expires = 0;
    revision = '';
    authority;
    flight;
    timer;
    constructor(instance) {
        this.instance = instance;
    }
    closeWatches() {
        for (const watcher of this.watchers.splice(0))
            watcher.close();
        this.dirty.clear();
        this.names.clear();
        this.census?.dispose();
        delete this.census;
        delete this.prior;
    }
    valid(token) {
        return !this.lifetime.signal.aborted && this.token === token && !this.dirty.size && this.expires > 0;
    }
}
export class DecisionDirectoryHost {
    ctx;
    lifetime;
    authorize;
    #scopes = new Map();
    constructor(ctx, lifetime, authorize) {
        this.ctx = ctx;
        this.lifetime = lifetime;
        this.authorize = authorize;
        lifetime.addEventListener('abort', () => this.stop(), { once: true });
    }
    #drop(key, scope) {
        if (this.#scopes.get(key) !== scope)
            return;
        this.#scopes.delete(key);
        scope.cancel.abort();
        scope.lifetime.abort();
        clearTimeout(scope.timer);
        scope.closeWatches();
    }
    #policyRevision;
    policyChanged(revision) {
        if (revision !== this.#policyRevision)
            this.stop();
        this.#policyRevision = revision;
    }
    #touch(key, scope) {
        clearTimeout(scope.timer);
        scope.timer = setTimeout(() => this.#drop(key, scope), IDLE_MS).unref();
    }
    stop(owner, instance) {
        for (const [key, scope] of this.#scopes) {
            if (owner !== undefined && scope.instance.ownerSessionId !== owner)
                continue;
            if (instance !== undefined && scope.instance.instrumentInstanceId !== instance)
                continue;
            this.#drop(key, scope);
        }
    }
    #listen(key, scope, source, path, month) {
        let count = 0;
        for (const live of this.#scopes.values())
            count += live.watchers.length;
        if (count >= MAX_WATCHES)
            return unavailable();
        // SDK watch carries no filenames. Only use a non-recursive local watch after
        // directory() has proved the provider, path and same-world identity.
        const reset = () => { if (scope.watchers.includes(watcher))
            this.#drop(key, scope); };
        const watcher = watch(path, { persistent: false }, (_event, name) => {
            if (scope.census || !name || name.includes('/') || name.includes('\\'))
                return reset();
            if (source.monthly && !month || !source.member(name, month) || scope.dirty.size >= MAX_CHANGES)
                return reset();
            scope.dirty.add(month ? month + '/' + name : name);
        });
        watcher.on('error', reset).on('close', reset);
        scope.watchers.push(watcher);
    }
    async #cut(key, scope, mapping, signal, previous, resumable) {
        const open = (control) => locate(this.ctx, scope.instance, mapping, AbortSignal.any([scope.cancel.signal, control]), this.authorize);
        const source = await open(signal);
        source.check();
        const { root, identity, revision } = source;
        try {
            scope.authority?.();
        }
        catch {
            scope.expires = 0;
        }
        let manifest;
        const stale = scope.revision !== revision || performance.now() >= scope.expires;
        if (scope.census || !previous || stale
            || previous !== scope.token && (previous !== scope.prior?.token || scope.dirty.size)) {
            if (!resumable || !scope.census || stale) {
                scope.closeWatches();
                if (scope.revision !== revision || !scope.expires) {
                    scope.lifetime.abort();
                    scope.lifetime = new AbortController();
                }
                scope.token = randomUUID();
                scope.revision = revision;
                scope.authority = source.authority;
                scope.expires = performance.now() + RECONCILE_MS;
                scope.census = new Census();
            }
            const files = await scope.census.scan(source, (path, month) => this.#listen(key, scope, source, path, month));
            source.check();
            delete scope.census;
            scope.names = new Set(files);
            manifest = { files: Object.freeze(files) };
        }
        else if (scope.dirty.size) {
            const changed = Object.freeze([...scope.dirty].sort());
            scope.dirty.clear();
            scope.prior = { token: scope.token, changed };
            scope.token = randomUUID();
            for (const name of changed) {
                if (await source.validateChange(name))
                    scope.names.add(name);
                else
                    scope.names.delete(name);
            }
            if (scope.names.size > MAX_FILES)
                return unavailable();
            manifest = { changed };
        }
        else {
            manifest = { changed: previous === scope.token ? [] : scope.prior.changed };
        }
        const token = scope.token;
        source.check();
        if (!scope.valid(token))
            return unavailable();
        const verify = async (control) => {
            if (!scope.valid(token))
                return false;
            try {
                const latest = await open(control);
                source.authority();
                latest.check();
                if (!scope.valid(token))
                    return false;
                if (latest.revision !== revision) {
                    this.#drop(key, scope);
                    return false;
                }
                this.#touch(key, scope);
                return true;
            }
            catch {
                if (!control.aborted && scope.token === token)
                    this.#drop(key, scope);
                return false;
            }
        };
        return { root, identity, token, ...manifest, lifetime: scope.lifetime.signal, verify };
    }
    read = async (instance, mapping, signal, previous, resumable) => {
        this.lifetime.throwIfAborted();
        signal.throwIfAborted();
        const key = digest(JSON.stringify([instance, mapping]));
        let scope = this.#scopes.get(key);
        if (!scope) {
            if (this.#scopes.size >= MAX_SCOPES)
                return unavailable();
            scope = new Scope(instance);
            this.#scopes.set(key, scope);
        }
        const active = scope;
        if (active.flight) {
            const flight = active.flight;
            if (flight.followers >= 64)
                return unavailable();
            flight.followers++;
            try {
                const cut = await waitForAbort(signal, () => flight.result);
                active.lifetime.signal.throwIfAborted();
                if ((resumable || !flight.resumed) && (flight.previous === previous || cut.files))
                    return cut;
                // A delta cannot satisfy a different baseline or explicit verification.
                // Mismatched peers converge on a single full read after this flight.
                return this.read(instance, mapping, signal, undefined, resumable);
            }
            finally {
                flight.followers--;
            }
        }
        this.#touch(key, active);
        const result = this.#cut(key, active, mapping, signal, previous, resumable);
        active.flight = { previous, result, followers: 0, resumed: !!resumable && !!active.census };
        try {
            return await result;
        }
        catch (error) {
            // Only an interrupted model attempt can leave a checkpoint. Errors, events,
            // explicit requests and revoked lifetimes must never keep a partial manifest.
            const interrupted = signal.aborted && (signal.reason === error
                || error instanceof Error && 'code' in error && error.code === 'FS_ABORTED');
            if (!resumable || !active.census || !interrupted || !active.valid(active.token)) {
                this.#drop(key, active);
            }
            signal.throwIfAborted();
            throw error;
        }
        finally {
            delete active.flight;
        }
    };
}
