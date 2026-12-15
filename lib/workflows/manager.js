import { isDeepStrictEqual } from 'node:util';
import { isAbsolute, join } from 'node:path';
import { createMattPocockSkillProvider, PROVIDER_NAME } from '../provider.js';
import { discoverReleases } from './loader.js';
import { editOwner, SourceCache } from './cache.js';
import { AUTHORING, authoringConflicts, authoringSource, compose, describe, selection } from './settings.js';
import { SUPERPOWERS_ID } from './types.js';
const message = (error) => error instanceof Error ? error.message : String(error);
function customCandidate(skill, revision) {
    return Object.freeze({
        name: skill.name, description: skill.description,
        invocation: Object.freeze({ modelInvocable: true, userInvocable: true }),
        provider: PROVIDER_NAME, source: 'custom', rank: Number.MAX_SAFE_INTEGER,
        resourceBase: Object.freeze({ kind: 'directory', path: skill.resourcePath }),
        path: join(skill.resourcePath, 'SKILL.md'), locator: revision,
    });
}
export class WorkflowManager {
    channel;
    changed;
    warn;
    nativeNames;
    authoring;
    cache;
    matt;
    bundled;
    pinned = new Map();
    previous = new Map();
    bindings = new Map();
    runningOwners = new Map();
    generation = 0;
    constructor(channel, changed, warn, nativeNames) {
        this.channel = channel;
        this.changed = changed;
        this.warn = warn;
        this.nativeNames = nativeNames;
        this.cache = new SourceCache(changed);
        this.matt = createMattPocockSkillProvider(channel, { diagnostic: warn });
        this.bundled = this.matt.list({}).then(rows => 'candidates' in rows ? rows.candidates : rows);
    }
    async close() { await this.cache.close(); }
    idle(id) {
        const owner = this.runningOwners.get(id) ?? id;
        this.runningOwners.delete(id);
        if ([...this.runningOwners.values()].includes(owner))
            return;
        const pin = this.pinned.get(owner);
        this.pinned.delete(owner);
        if (pin?.snapshot.sources.some(row => row.id !== 'matt'))
            this.changed();
    }
    // Only the pin shared with the live provider can attest to membership.
    membership(agentId, owner) {
        if (this.runningOwners.get(agentId) !== owner)
            return;
        return this.pinned.get(owner)?.snapshot;
    }
    // The native registry can satisfy a list from cache without calling us. Pin before
    // the first step so a change between listing and tool execution cannot mix revisions.
    async begin(host, agent, signal) {
        if (this.runningOwners.has(agent.id))
            return;
        try {
            const scope = await host.scope(agent, signal);
            if (!scope?.sessionId || !scope.running)
                return;
            this.runningOwners.set(agent.id, scope.sessionId);
            await this.current(host, scope);
        }
        catch (error) {
            this.runningOwners.delete(agent.id);
            signal.throwIfAborted();
            this.warn(message(error));
        }
    }
    async resolve(host, settings, binding, root, observe, force = false, preview = false, defer = false) {
        const sources = [];
        const bodies = new Map();
        const available = new Map();
        const failures = [];
        for (const source of selection(settings, binding)) {
            if (source === 'matt') {
                const skills = await this.bundled;
                sources.push({ id: source, name: 'Matt Pocock', revision: this.channel, skills: skills.map(({ name, description }) => ({ name, description })) });
                available.set(source, skills);
                continue;
            }
            let loaded;
            const builtin = source.id === SUPERPOWERS_ID && !settings.library.sources.some(item => item.id === source.id);
            try {
                loaded = preview ? await this.cache.preview(source, root) : await this.cache.read(source, root, observe, force, builtin ? undefined : host, defer);
            }
            catch (error) {
                failures.push(`${source.name}: ${message(error)}`);
                continue;
            }
            sources.push(describe(loaded));
            available.set(source.id, loaded.skills.map(skill => {
                const candidate = customCandidate(skill, loaded.revision);
                bodies.set(candidate, skill.content);
                return candidate;
            }));
        }
        const { skills, conflicts, errors } = compose(sources, binding);
        const winners = new Map(skills.map(row => [row.name, row.source]));
        const candidates = [...available].flatMap(([id, rows]) => rows.filter(row => winners.get(row.name) === id));
        return { primary: binding.primary, sources, candidates, bodies, conflicts, skills, errors: failures.concat(errors) };
    }
    // Coalesce first lookup so concurrent parent and child discovery commit the same binding.
    async binding(host, id, effective, workspaceId) {
        const key = JSON.stringify([workspaceId, id]);
        const pending = this.bindings.get(key);
        if (pending)
            return pending;
        const read = host.session(id, workspaceId).then(async (existing) => {
            if (existing)
                return existing;
            await host.bind(id, effective, workspaceId);
            return effective;
        });
        this.bindings.set(key, read);
        try {
            return await read;
        }
        finally {
            this.bindings.delete(key);
        }
    }
    async current(host, scope) {
        const { workspaceId, root, sessionId } = scope;
        const settings = await host.read(workspaceId);
        const effective = settings.binding ?? settings.library.fallback;
        const binding = sessionId ? await this.binding(host, sessionId, effective, workspaceId) : effective;
        const snapshot = await this.boundSnapshot(host, scope, settings, binding);
        // Keep guidance outside session pins and last-good snapshots. Turning it off must
        // revoke even a cached candidate, without replacing an in-flight workflow.
        if (!settings.authoringEnabled || authoringConflicts(snapshot.sources, binding).length)
            return snapshot;
        try {
            this.authoring ??= this.cache.preview(authoringSource, root);
            const loaded = await this.authoring;
            const skill = loaded.skills.find(row => row.name === AUTHORING);
            if (!skill)
                throw new Error('Missing built-in ' + AUTHORING);
            const candidate = customCandidate(skill, loaded.revision);
            return { ...snapshot, candidates: [...snapshot.candidates, candidate],
                bodies: new Map(snapshot.bodies).set(candidate, skill.content) };
        }
        catch (error) {
            delete this.authoring;
            this.warn(message(error));
            return snapshot;
        }
    }
    async boundSnapshot(host, scope, settings, binding) {
        const { workspaceId, root, sessionId } = scope;
        const key = JSON.stringify([workspaceId, root, binding, selection(settings, binding)]);
        const pin = sessionId && this.pinned.get(sessionId);
        if (pin && scope.running && pin.key === key)
            return pin.snapshot;
        const next = await this.resolve(host, settings, binding, root, true);
        let result;
        if (next.errors.length) {
            this.warn(next.errors.join('; '));
            const fallback = this.previous.get(key);
            if (!fallback)
                return { ...next, candidates: [] };
            result = fallback;
        }
        else {
            result = next;
            if (!this.previous.has(key) && this.previous.size >= 128)
                this.previous.delete(this.previous.keys().next().value);
            this.previous.set(key, next);
        }
        if (sessionId && scope.running) {
            const concurrent = this.pinned.get(sessionId);
            if (concurrent?.key === key)
                return concurrent.snapshot;
            this.pinned.set(sessionId, { key, snapshot: result });
        }
        return result;
    }
    provider(getHost) {
        const lookup = async ({ scope, signal }) => {
            if (!scope)
                return;
            signal?.throwIfAborted();
            const generation = this.generation;
            try {
                const host = await getHost(signal);
                const who = await host?.scope(scope, signal);
                if (!host || !who)
                    return;
                const value = await this.current(host, who);
                signal?.throwIfAborted();
                const current = await host.scope(scope, signal);
                if (current?.sessionId === who.sessionId && current?.workspaceId === who.workspaceId && host === await getHost(signal) && generation === this.generation)
                    return value;
            }
            catch (error) {
                signal?.throwIfAborted();
                this.warn(message(error));
            }
            return undefined;
        };
        return {
            name: PROVIDER_NAME,
            list: async (options) => (await lookup(options))?.candidates ?? [],
            get: async (candidate, options) => {
                const snapshot = await lookup(options);
                const row = snapshot?.candidates.find(item => item.name === candidate.name);
                if (!snapshot || !row)
                    return;
                if (row.source === 'bundled') {
                    if (candidate !== row)
                        return;
                    const definition = await this.matt.get(candidate, options);
                    return (await lookup(options))?.candidates.includes(candidate) ? definition : undefined;
                }
                if (row.locator !== candidate.locator || row.path !== candidate.path || row.description !== candidate.description)
                    return;
                const content = snapshot.bodies.get(row);
                if (content === undefined)
                    return;
                const { rank: _rank, locator: _locator, ...summary } = row;
                return { ...summary, content };
            },
        };
    }
    async request(host, scope, request, signal) {
        const { workspaceId, sessionId, root } = scope;
        const { action } = request;
        if (action === 'authoring') {
            signal.throwIfAborted();
            await host.setAuthoring(workspaceId, request.enabled, request.revision);
            this.generation++;
            this.changed();
            return this.request(host, scope, { workspaceId, action: 'read' }, signal);
        }
        let stored = await host.read(workspaceId);
        if (action === 'discover') {
            // Do not resolve the active workflow, observe sources, or write a session pin.
            if (!isAbsolute(request.source.path))
                throw new Error('Expected an absolute release directory');
            const releases = await discoverReleases(request.source.path, signal);
            signal.throwIfAborted();
            return { ...stored, releases, effective: stored.binding ?? stored.library.fallback,
                sources: [], skills: [], errors: [], conflicts: {}, refreshedAt: Date.now() };
        }
        const settings = (action === 'save' || action === 'preview') && request.settings ? request.settings : stored;
        if (action === 'save' && request.scope) {
            if (request.revision !== stored.revision)
                throw new Error('Workflow settings changed; reload before saving');
            // Never let a stale editor submit sibling drafts. Legacy unscoped clients
            // retain their atomic combined save and the same CAS revision check.
            if ((request.scope !== 'library' && !isDeepStrictEqual(settings.library.sources, stored.library.sources)) ||
                (request.scope !== 'global' && !isDeepStrictEqual(settings.library.fallback, stored.library.fallback)) ||
                (request.scope !== 'workspace' && !isDeepStrictEqual(settings.binding, stored.binding))) {
                throw new Error('Changes outside the selected workflow scope; save each scope separately');
            }
        }
        const global = request.scope === 'global' && (action === 'preview' || action === 'save');
        const effective = global ? settings.library.fallback : settings.binding ?? settings.library.fallback;
        const editable = selection(settings, effective).filter(source => source !== 'matt' &&
            (source.id === 'local' || settings.library.sources.some(item => item.id === source.id)));
        const owner = sessionId && editOwner(workspaceId, sessionId);
        let preview;
        if (action === 'publication') {
            const source = editable.find(item => item !== 'matt' && item.id === request.sourceId);
            if (!source || source === 'matt' || !request.operation)
                throw new Error('Select a bound local workflow');
            if (request.fromAgent) {
                const binding = sessionId && await host.session(sessionId, workspaceId);
                if (!binding || !['status', 'begin', 'finish', 'cancel', 'preview'].includes(request.operation) ||
                    !selection(stored, binding).some(item => isDeepStrictEqual(item, source)))
                    throw new Error('Workflow is not bound to this session');
            }
            else if (request.revision !== stored.revision)
                throw new Error('Reload workflow settings before publication');
            signal.throwIfAborted();
            const candidate = await this.cache.operate(source, root, host, stored.revision, request.operation, owner, request.editId, request.takeoverToken);
            if (candidate)
                preview = describe(candidate);
        }
        const result = await this.resolve(host, settings, effective, root, false, action === 'refresh', action === 'preview' || action === 'save', request.operation === 'preview');
        const { skills, sources, conflicts, errors } = result;
        const failedLoad = errors.length > 0;
        if (action === 'preview' && request.source) {
            try {
                preview = describe(await this.cache.preview(request.source, root));
            }
            catch (error) {
                errors.unshift(message(error));
            }
        }
        let nativeAuthoring = false;
        if (this.nativeNames && scope.agent && !request.source) {
            const names = await this.nativeNames(scope, signal);
            nativeAuthoring = names.has(AUTHORING);
            for (const skill of skills) {
                if (!names.has(skill.name))
                    continue;
                conflicts[skill.name] = [...(conflicts[skill.name] ?? [skill.source]), '@host'];
                errors.push(`DSH owns ${skill.name}; exclude the plugin copy (@host)`);
            }
        }
        signal.throwIfAborted();
        if (action === 'save') {
            if (settings.library.sources.some(source => !isAbsolute(source.path)) || settings.library.fallback.local) {
                throw new Error('Global sources require absolute paths. Use a workspace binding for relative paths.');
            }
            if (request.scope === 'library' || settings.library.sources.some(item => item.versioned)) {
                const original = new Map(stored.library.sources.map(source => [source.id, source]));
                for (const source of settings.library.sources) {
                    if (!isDeepStrictEqual(original.get(source.id), source))
                        await this.cache.preview(source, root);
                }
            }
            if (!global && settings.binding && !isDeepStrictEqual(stored.library, settings.library)) {
                errors.push(...(await this.resolve(host, settings, settings.library.fallback, root, false, false, true)).errors);
            }
            if (errors.length)
                throw new Error(errors.join('; '));
            stored = await host.save(workspaceId, settings, request.revision);
            this.cache.resetObservers();
        }
        if (action === 'switch') {
            if (request.revision !== undefined && request.revision !== stored.revision)
                throw new Error('Reload workflow settings before switching');
            if (!sessionId || scope.running)
                throw new Error('Switch requires an idle session');
            if (errors.length)
                throw new Error(errors.join('; '));
            await host.bind(sessionId, effective, workspaceId);
            this.pinned.delete(sessionId);
        }
        if (action === 'switch' || action === 'save') {
            this.generation++;
            this.changed();
        }
        if (action === 'save') {
            return this.request(host, scope, { workspaceId, action: 'read' }, signal);
        }
        const session = sessionId && await host.session(sessionId, workspaceId);
        let lastGood;
        if (errors.length && !preview && action !== 'preview') {
            const key = JSON.stringify([workspaceId, root, effective, selection(settings, effective)]);
            const last = this.previous.get(key);
            if (failedLoad && last)
                lastGood = last.sources;
            if (last)
                errors.push(`Last valid snapshot: ${last.sources.map(row => row.revision).join(', ')}`);
        }
        const publications = Object.create(null);
        if (action !== 'preview')
            for (const source of editable) {
                if (source === 'matt')
                    continue;
                try {
                    publications[source.id] = this.cache.status(source, root, owner, request.fromAgent);
                }
                catch (error) {
                    errors.push(message(error));
                }
            }
        const collisions = new Set(authoringConflicts(lastGood ?? sources, effective, nativeAuthoring));
        // Discovery can still be serving an earlier session binding. Inspect only its
        // already verified snapshot; never open an old source to populate a warning.
        if (session && sessionId && action !== 'preview') {
            const key = JSON.stringify([workspaceId, root, session, selection(stored, session)]);
            const pin = this.pinned.get(sessionId);
            const active = scope.running && pin?.key === key ? pin.snapshot : this.previous.get(key);
            for (const id of authoringConflicts(active?.sources ?? [], session))
                collisions.add(id);
        }
        return { ...stored, authoringConflicts: [...collisions],
            publications, library: settings.library, binding: settings.binding, effective, sources, skills, errors, conflicts, refreshedAt: Date.now(),
            ...await host.impact(), ...(lastGood ? { lastGood } : {}),
            ...(sessionId ? { canSwitch: !scope.running } : {}),
            ...(session ? { session } : {}), ...(preview ? { preview } : {}) };
    }
}
