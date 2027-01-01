import { AsyncLocalStorage } from 'node:async_hooks';
import { isDeepStrictEqual } from 'node:util';
import { realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { createMattPocockSkillProvider, PROVIDER_NAME } from '../provider.js';
import { mappingOrigin, observeSkillRead } from './skill-results.js';
import { authoringOrigin } from './edit-access.js';
import { discoverReleases, publicationIdentity, usesWorkspaceRoot } from './loader.js';
import { previousStable, sameFamily, sessionBinding, stableBinding, switchBinding } from './session-policy.js';
import { applyCompanionPolicy, checkSubscriptionSave, normalizeNewSources, subscriptionRequest, syncSubscriptions } from './subscriptions.js';
import { editOwner, ownerToken, SourceCache, startEdit } from './cache.js';
import { AUTHORING, authoringConflicts, authoringSource, compose, describe, MAPPING, mappingSource, selection } from './settings.js';
import { eligibleSources } from './protection.js';
import { sourceBirth } from './host.js';
import { SUPERPOWERS_ID } from './types.js';
const maxPublicationScopes = 4096;
const message = (error) => error instanceof Error ? error.message : String(error);
function sourceToken(source, root) {
    const birth = sourceBirth(source);
    return ownerToken(JSON.stringify([source.id, publicationIdentity(source, root).key, ...(birth ? [birth] : [])]));
}
// Reconstruct legacy references from registration metadata only. Content revisions
// may be identical across releases; neither a revision nor a Skill name proves family.
function releaseIndex(sources, root) {
    const releases = new Map();
    for (const source of sources) {
        if (!source.versioned)
            continue;
        const token = sourceToken(source, root);
        releases.set(token, releases.has(token) ? undefined : source);
    }
    return releases;
}
function snapshotKey(workspaceId, root, binding, settings, running = false) {
    const { follow: _policy, sessionMode: _mode, ...concrete } = binding;
    const selected = selection(settings, binding);
    // A policy-only update changes the next snapshot (including last-good lookup),
    // not an in-flight resource directory. Revocation and retargeting still break pins.
    const sources = running ? selected.map(item => {
        if (item === 'matt')
            return item;
        const { hideCompanions: _filter, ...identity } = item;
        return identity;
    }) : selected;
    // Last-good snapshots remain root-specific. Running pins compare the source
    // grant, not the ordering of directories in the live environment.
    const generations = selected.map(item => item === 'matt' ? null : sourceBirth(item));
    return JSON.stringify([workspaceId, running ? null : root, concrete, sources, generations]);
}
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
    guides = new Map();
    catalogModes = new WeakMap();
    cache;
    matt;
    bundled;
    pinned = new Map();
    previous = new Map();
    loaded = new WeakMap();
    upgrades = new Map();
    bindings = new Map();
    nativeProbe = new AsyncLocalStorage();
    runningOwners = new Map();
    unbound = new Map();
    holds = new Map();
    generation = 0;
    origins = new WeakMap();
    registrations = new WeakMap();
    indexed;
    releases(host, scope, settings) {
        const { workspaceId, root } = scope, { revision } = settings;
        const cached = this.indexed;
        if (cached?.host === host && cached.workspaceId === workspaceId && cached.root === root && cached.revision === revision) {
            return cached.index;
        }
        const index = releaseIndex(settings.library.sources, root);
        this.indexed = { host, workspaceId, root, revision, index };
        return index;
    }
    canRefresh(definition, prior) {
        const proof = this.registrations.get(definition);
        const current = this.originOf(definition);
        if (!proof || proof.generation !== this.generation || !current || current.source === prior.source)
            return false;
        const from = proof.index.get(prior.source), to = proof.index.get(current.source);
        return !!from && !!to && !!sameFamily(from, to) && from.subdir !== to.subdir;
    }
    originOf(definition) { return this.origins.get(definition); }
    // A publication can be observed through several source IDs, scoped roots,
    // companion filters and pins. Remember all authorized consumers, including
    // pins surviving observer reset. Forgetting one must never imply exclusivity.
    observers = new Map();
    observeWorkspace(path, workspaceId) {
        const prior = this.observers.get(path);
        if (prior === undefined) {
            if (this.observers.size < maxPublicationScopes)
                this.observers.set(path, workspaceId);
        }
        else if (prior !== workspaceId)
            this.observers.set(path, null);
    }
    constructor(channel, changed, warn, nativeNames) {
        this.channel = channel;
        this.changed = changed;
        this.warn = warn;
        this.nativeNames = nativeNames;
        this.cache = new SourceCache(path => {
            const workspaceId = this.observers.get(path);
            if (workspaceId && path !== resolve(mappingSource.path))
                this.bindingChanged({ workspaceId });
            else
                this.changed();
        }, path => this.observers.has(path) || this.observers.size >= maxPublicationScopes);
        this.matt = createMattPocockSkillProvider(channel, { diagnostic: warn });
        this.bundled = this.matt.list({}).then(rows => 'candidates' in rows ? rows.candidates : rows);
    }
    async close() { await this.cache.close(); }
    // The native catalog cache key has no policy or Team mode component.
    permissionsChanged() { this.changed(); }
    // SkillRegistry invalidates all scopes synchronously. Mark only a proven
    // single-owner or workspace binding write, never a shared library change.
    invalidating;
    get bindingInvalidation() { return this.invalidating; }
    // A provider lookup can straddle a settings write. Only an authorized
    // built-in mapping read may survive, and only with positive evidence for
    // every intervening revision. Global or evicted revisions have no proof.
    scopedChanges = new Map();
    settingsChanged(change) {
        this.generation++;
        if (!change)
            return this.changed();
        if (this.scopedChanges.size >= 128)
            this.scopedChanges.delete(this.scopedChanges.keys().next().value);
        this.scopedChanges.set(this.generation, change);
        this.bindingChanged(change);
    }
    independentMappingRead(generation, who, candidate) {
        if (!who.mappingEnabled || !who.sessionId || who.agent?.id !== who.sessionId || who.authoringSession
            || !candidate || this.origins.get(candidate)?.source !== mappingOrigin)
            return false;
        for (let i = generation + 1; i <= this.generation; i++) {
            const change = this.scopedChanges.get(i);
            if (!change || ('sessionId' in change ? change.sessionId === who.sessionId : change.workspaceId === who.workspaceId))
                return false;
        }
        return true;
    }
    bindingChanged(scope) {
        const previous = this.invalidating;
        this.invalidating = scope;
        try {
            this.changed();
        }
        finally {
            this.invalidating = previous;
        }
    }
    pinnedRoot(owner, workspaceId) {
        const pin = this.pinned.get(owner);
        return pin?.workspaceId === workspaceId ? pin.root : undefined;
    }
    releasing;
    get idleInvalidation() { return this.releasing; }
    idle(id, runningFamily) {
        const owner = this.runningOwners.get(id) ?? this.holds.get(id) ?? id;
        this.runningOwners.delete(id);
        this.holds.delete(id);
        if (this.unbound.delete(id))
            this.bindingChanged({ sessionId: owner });
        const pin = this.pinned.get(owner);
        // Do not turn a denied or not-yet-started lookup into membership. Retain
        // only the owner ID so the last native idle/disposal can release the pin.
        if (pin && runningFamily) {
            for (const member of runningFamily(owner))
                if (member !== id)
                    this.holds.set(member, owner);
        }
        if ([...this.runningOwners.values(), ...this.holds.values()].includes(owner))
            return;
        this.pinned.delete(owner);
        if (pin?.snapshot.sources.some(row => row.id !== 'matt')) {
            // Mark only this synchronous notification. Reentrant invalidations
            // still count; no async context or other provider inherits a bypass.
            const outer = this.releasing;
            this.releasing = {};
            try {
                this.changed();
            }
            finally {
                this.releasing = outer;
            }
        }
    }
    // Only the pin shared with the live provider can attest to membership.
    membership(agentId, owner) {
        if (this.runningOwners.get(agentId) !== owner)
            return;
        return this.pinned.get(owner)?.snapshot;
    }
    // The registry key does not include owner mode. A late identity correction
    // must also retire any previously cached catalog and in-memory family pin.
    observeMode(agent, scope) {
        const authoring = !!scope.authoringSession;
        const previous = this.catalogModes.get(agent);
        this.catalogModes.set(agent, authoring);
        const owner = scope.sessionId;
        const retired = authoring && owner && this.pinned.delete(owner);
        if (authoring && owner && (retired || previous === false)) {
            for (const members of [this.runningOwners, this.holds]) {
                for (const [id, family] of members)
                    if (family === owner)
                        members.delete(id);
            }
        }
        if (retired || previous !== undefined && previous !== authoring) {
            if (owner)
                this.bindingChanged({ sessionId: owner });
            else
                this.changed();
        }
    }
    // The native registry can satisfy a list from cache without calling us. Pin before
    // the first step so a change between listing and tool execution cannot mix revisions.
    async begin(host, agent, signal) {
        try {
            const scope = await host.scope(agent, signal);
            if (!scope?.sessionId || !scope.running) {
                this.unbound.set(agent.id, agent);
                return;
            }
            if (this.unbound.delete(agent.id))
                this.bindingChanged({ sessionId: scope.sessionId });
            this.observeMode(agent, scope);
            if (scope.authoringSession || this.runningOwners.has(agent.id))
                return;
            this.runningOwners.set(agent.id, scope.sessionId);
            await this.current(host, scope, signal, true);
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
            const token = sourceToken(source, root);
            available.set(source.id, loaded.skills.map(skill => {
                const candidate = customCandidate(skill, loaded.revision);
                const origin = { source: token, version: loaded.revision };
                const { releaseVersion, releaseEvidence } = loaded;
                this.origins.set(candidate, releaseVersion && releaseEvidence
                    ? { ...origin, releaseVersion, releaseEvidence } : origin);
                bodies.set(candidate, skill.content);
                return candidate;
            }));
        }
        const { skills, conflicts, errors } = compose(sources, binding);
        const winners = new Map(skills.map(row => [row.name, row.source]));
        const candidates = [...available].flatMap(([id, rows]) => rows.filter(row => winners.get(row.name) === id));
        return { primary: binding.primary, sources, candidates, bodies, conflicts, skills, errors: failures.concat(errors) };
    }
    native(scope, signal) {
        // Registry.snapshot calls this provider too. The inner probe must neither
        // claim a session nor populate the registry cache with a partial catalog.
        if (scope.agent && this.nativeNames)
            return this.nativeProbe.run(true, () => this.nativeNames(scope, signal));
        return undefined;
    }
    async automatic(host, scope, settings, baseline, session, signal, warnings, preview = false) {
        const latest = stableBinding(settings.library, baseline);
        if (latest === baseline)
            return baseline;
        const key = JSON.stringify([scope.workspaceId, scope.root, baseline]);
        const names = await this.native(scope, signal);
        const validate = async (choice) => {
            const probe = await this.resolve(host, settings, choice, scope.root, false, false, preview);
            for (const skill of probe.skills)
                if (names?.has(skill.name))
                    probe.errors.push(`DSH owns ${skill.name}`);
            return probe.errors;
        };
        const errors = await validate(latest);
        if (!errors.length) {
            if (!this.upgrades.has(key) && this.upgrades.size >= 128)
                this.upgrades.delete(this.upgrades.keys().next().value);
            this.upgrades.set(key, sessionBinding(latest, 'follow'));
            return latest;
        }
        warnings.push(`Workflow upgrade blocked: ${errors.join('; ')}`);
        // Persisted concrete session bindings survive restart; other sessions can
        // share a recent good workspace choice only after validating it for this Agent.
        for (const previous of [session?.sessionMode === 'follow' ? session : undefined, this.upgrades.get(key)]) {
            const prior = previousStable(settings.library, baseline, previous);
            if (prior !== baseline && !isDeepStrictEqual(prior, latest) && !(await validate(prior)).length)
                return prior;
        }
        return baseline;
    }
    // Coalesce owner and child discovery. The expected session fences late automatic
    // updates against explicit pins and against workspace edits during validation.
    async binding(host, scope, signal, sync) {
        const { workspaceId, sessionId, root } = scope;
        const key = JSON.stringify([workspaceId, sessionId]);
        const pending = this.bindings.get(key);
        if (pending)
            return pending;
        const read = (async () => {
            for (let attempt = 0;; attempt++) {
                const pinned = scope.running && !!sessionId && this.pinned.has(sessionId);
                const settings = !pinned && sync && !attempt
                    ? (await syncSubscriptions(host, workspaceId, root, signal, this.cache)).stored
                    : await host.read(workspaceId);
                const existing = sessionId ? await host.session(sessionId, workspaceId) : undefined;
                if (existing && (pinned || existing.sessionMode !== 'follow'))
                    return { settings, binding: existing };
                const baseline = settings.binding ?? settings.library.fallback;
                const warnings = [];
                const effective = await this.automatic(host, scope, settings, baseline, existing, signal, warnings);
                for (const warning of warnings)
                    this.warn(warning);
                const binding = sessionBinding(effective, 'follow');
                if (sessionId && !isDeepStrictEqual(existing, binding)) {
                    signal.throwIfAborted();
                    try {
                        await host.bind(sessionId, binding, workspaceId, { session: existing, revision: settings.revision });
                    }
                    catch (error) {
                        if (attempt < 2 && error instanceof Error && 'code' in error && error.code === 'revision-conflict')
                            continue;
                        throw error;
                    }
                    if (existing)
                        this.bindingChanged({ sessionId });
                }
                return { settings, binding };
            }
        })();
        this.bindings.set(key, read);
        try {
            return await read;
        }
        finally {
            this.bindings.delete(key);
        }
    }
    async loadGuide(source, root) {
        const loaded = await this.cache.preview(source, root);
        const skill = loaded.skills.find(row => row.name === source.id);
        if (!skill)
            throw new Error('Missing built-in ' + source.id);
        const candidate = customCandidate(skill, loaded.revision);
        this.origins.set(candidate, { source: ownerToken(source.id), version: loaded.revision });
        return { candidate, content: skill.content };
    }
    async current(host, scope, signal, sync) {
        let snapshot;
        const guides = [];
        if (scope.authoringSession) {
            // Bypass even pending discovery, subscriptions, historical pins and last-good
            // fallbacks. There is no release registry or membership for an author.
            guides.push(authoringSource);
            snapshot = { primary: null, sources: [], skills: [], candidates: [], bodies: new Map(), errors: [], conflicts: {} };
        }
        else {
            const { settings, binding } = await this.binding(host, scope, signal, sync);
            // Pins can predate removal of another release. Pair them with current grants.
            const active = await this.boundSnapshot(host, scope, settings, binding);
            if (scope.agent && scope.agent.id === scope.sessionId && !active.errors.length) {
                this.loaded.set(scope.agent, { session: scope.agent.session, snapshot: new WeakRef(active) });
            }
            snapshot = { ...active, settings };
            if (settings.authoringEnabled && !authoringConflicts(snapshot.sources, binding).length)
                guides.push(authoringSource);
            if (scope.mappingEnabled && binding.winners[MAPPING] !== '@host'
                && !snapshot.sources.some(source => source.skills.some(skill => skill.name === MAPPING)))
                guides.push(mappingSource);
        }
        // Neither guide belongs to a pinned release or a workspace selection.
        for (const source of guides) {
            const pending = this.guides.get(source) ?? this.loadGuide(source, scope.root);
            this.guides.set(source, pending);
            try {
                const { candidate, content } = await pending;
                snapshot = { ...snapshot, candidates: [...snapshot.candidates, candidate],
                    bodies: new Map(snapshot.bodies).set(candidate, content) };
            }
            catch (error) {
                if (this.guides.get(source) === pending)
                    this.guides.delete(source);
                this.warn(message(error));
                if (scope.authoringSession)
                    snapshot.errors.push(message(error));
            }
        }
        return snapshot;
    }
    async boundSnapshot(host, scope, settings, binding) {
        const { workspaceId, root, sessionId } = scope;
        const key = snapshotKey(workspaceId, root, binding, settings);
        const pinKey = sessionId && scope.running ? snapshotKey(workspaceId, root, binding, settings, true) : key;
        const pin = sessionId && this.pinned.get(sessionId);
        if (pin && scope.running && pin.key === pinKey)
            return pin.snapshot;
        // Register consumers before resolving the selection, not from the last
        // publisher. Only the base directory is a path we can canonicalize: Git
        // subdirectories can be virtual and disk subdirectories disallow links.
        await Promise.all(selection(settings, binding).map(async (source) => {
            if (source === 'matt')
                return;
            const { path } = publicationIdentity(source, root);
            const base = publicationIdentity({ ...source, subdir: '.' }, root).path;
            const physical = await realpath(base).catch(() => undefined);
            this.observeWorkspace(path, physical === base ? workspaceId : null);
            if (physical && physical !== base)
                this.observeWorkspace(join(physical, relative(base, path)), null);
        }));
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
            if (concurrent?.key === pinKey)
                return concurrent.snapshot;
            const relative = selection(settings, binding).some(item => item !== 'matt' && usesWorkspaceRoot(item.path));
            this.pinned.set(sessionId, { key: pinKey, snapshot: result, workspaceId, ...(relative && { root }) });
        }
        return result;
    }
    provider(getHost) {
        const lookup = async (options, sync = false, name) => {
            const { scope, signal } = options;
            if (!scope)
                return;
            signal?.throwIfAborted();
            const generation = this.generation;
            try {
                const host = await getHost(signal);
                const who = await host?.scope(scope, signal);
                if (!host || !who)
                    return;
                const authoring = !!who.authoringSession;
                this.observeMode(scope, who);
                const value = await this.current(host, who, signal ?? new AbortController().signal, sync);
                const row = name ? value.candidates.find(item => item.name === name) : undefined;
                signal?.throwIfAborted();
                const current = await host.scope(scope, signal);
                if (current && !!current.authoringSession !== authoring) {
                    // Discovery may have completed after an earlier invalidation. Never
                    // leave its newly materialized pin for the membership pass.
                    this.observeMode(scope, current);
                    return;
                }
                if (current?.sessionId === who.sessionId && current?.workspaceId === who.workspaceId && current?.root === who.root
                    && current?.mappingEnabled === who.mappingEnabled && host === await getHost(signal)) {
                    if (generation !== this.generation && (name !== MAPPING || value.errors.length || who.agent !== scope
                        || current.agent !== who.agent || !this.independentMappingRead(generation, who, row)))
                        return;
                    return { ...value, host, scope: who, generation, row };
                }
            }
            catch (error) {
                signal?.throwIfAborted();
                this.warn(message(error));
            }
            return undefined;
        };
        return {
            name: PROVIDER_NAME,
            list: async (options) => {
                if (this.nativeProbe.getStore())
                    return { candidates: [], complete: false };
                const snapshot = await lookup(options, true);
                // Only unresolved errors survive boundSnapshot's last-good fallback.
                // An unavailable collection cannot prove that a saved method was removed.
                if (snapshot)
                    return snapshot.errors.length ? { candidates: snapshot.candidates, complete: false } : snapshot.candidates;
                // An empty contribution is authoritative for an unbound step, not for
                // an idle Agent awaiting attachment. Invalidate on attachment or idle.
                return !options.scope || ('id' in options.scope
                    && typeof options.scope.id === 'string' && this.unbound.get(options.scope.id) === options.scope)
                    ? [] : { candidates: [], complete: false };
            },
            get: async (candidate, options) => {
                const snapshot = await lookup(options, false, candidate.name);
                const row = snapshot?.row;
                if (!snapshot || !row)
                    return;
                if (row.source === 'bundled') {
                    if (candidate !== row)
                        return;
                    const definition = await this.matt.get(candidate, options);
                    if (!definition || !(await lookup(options))?.candidates.includes(candidate))
                        return;
                    const origin = { source: ownerToken(JSON.stringify(['matt', this.channel, candidate.path])),
                        version: ownerToken(definition.content) };
                    this.origins.set(definition, origin);
                    observeSkillRead(options.scope, definition, { ...origin, kind: 'workflow' });
                    return definition;
                }
                // Custom collections can materialize the exact same bytes and path as
                // the assistant. Only its own immutable candidate is valid in this mode.
                const origin = this.origins.get(row);
                if (candidate !== row && (snapshot.scope.authoringSession || origin?.source === authoringOrigin || origin?.source === mappingOrigin))
                    return;
                if (row.locator !== candidate.locator || row.path !== candidate.path || row.description !== candidate.description)
                    return;
                const body = snapshot.bodies.get(row);
                if (body === undefined)
                    return;
                const { rank: _rank, locator: _locator, ...summary } = row;
                const definition = { ...summary, content: body };
                if (origin && snapshot.settings) {
                    this.origins.set(definition, origin);
                    const { host, scope, settings, generation } = snapshot;
                    this.registrations.set(definition, { generation, index: this.releases(host, scope, settings) });
                    observeSkillRead(options.scope, definition, { ...origin, kind: 'workflow' });
                }
                return definition;
            },
        };
    }
    // A stored binding or another session's last-good composition isn't evidence of
    // a load. Recheck the live provider grant after the settings read, without
    // resolving a historical selection or retaining bodies beyond the normal cache.
    async sessionReleases(host, scope, stored, binding, native, signal) {
        const { agent, sessionId, workspaceId, root, running } = scope;
        if (!agent || !sessionId || agent.id !== sessionId || scope.authoringSession)
            return;
        const proof = this.loaded.get(agent);
        if (!proof)
            return;
        try {
            if ((await host.read(workspaceId)).revision !== stored.revision ||
                !isDeepStrictEqual(await host.session(sessionId, workspaceId), binding))
                return;
            const current = await host.scope(agent, signal);
            if (!current || current.agent !== agent || current.sessionId !== sessionId || current.workspaceId !== workspaceId ||
                current.root !== root || current.running !== running || current.authoringSession ||
                proof !== this.loaded.get(agent) || proof.session !== agent.session)
                return;
            const key = snapshotKey(workspaceId, root, binding, stored, running);
            const pin = this.pinned.get(sessionId);
            const active = running ? (pin?.key === key ? pin.snapshot : undefined) : this.previous.get(key);
            if (!active || active !== proof.snapshot.deref())
                return;
            const rows = active.sources.flatMap(({ skills: _all, ...source }) => {
                const skills = active.skills.filter(row => row.source === source.id && !native?.has(row.name)).map(row => row.name);
                return skills.length ? [{ ...source, skills }] : [];
            });
            return rows.length ? rows : undefined;
        }
        catch {
            signal.throwIfAborted();
            return;
        }
    }
    async request(host, scope, request, signal) {
        const { workspaceId, sessionId, root } = scope;
        const { action } = request;
        if (scope.authoringSession && scope.agent)
            this.observeMode(scope.agent, scope);
        if (scope.authoringSession && action === 'switch')
            throw new Error('Authoring sessions cannot switch workflows');
        if (action === 'companions') {
            await applyCompanionPolicy(host, scope, request, signal, this.cache);
            this.cache.resetObservers();
            this.settingsChanged();
            return this.request(host, scope, { workspaceId, action: 'read' }, signal);
        }
        if (action === 'authoring') {
            signal.throwIfAborted();
            await host.setAuthoring(workspaceId, request.enabled, request.revision);
            this.settingsChanged({ workspaceId });
            return this.request(host, scope, { workspaceId, action: 'read' }, signal);
        }
        if (action === 'inspect' || action === 'subscribe') {
            const response = await subscriptionRequest(host, scope, request, signal, this.cache);
            if (action === 'inspect' || response.errors.length)
                return response;
            this.settingsChanged();
            return this.request(host, scope, { workspaceId, action: 'read' }, signal);
        }
        // Settings metadata is still real. Do not synchronize or resolve the old
        // workspace selection merely to inspect an author or operate on one edit.
        const publication = scope.authoringSession && action === 'publication';
        const takeover = publication && request.operation === 'takeover';
        // Only operator settings for the verified owner may reveal transfer tokens.
        // A child inherits isolation, not the right to acquire an edit.
        const ownTarget = !!sessionId && (!scope.agent || scope.agent.id === sessionId) && request.sessionId === sessionId;
        if (publication && !ownTarget)
            throw new Error('Select the authoring owner for publication');
        const guardView = scope.authoringSession && !request.fromAgent && !!sessionId &&
            (!scope.agent || scope.agent.id === sessionId) && (!request.sessionId || request.sessionId === sessionId) &&
            (action === 'read' || action === 'refresh' || takeover);
        const isolated = scope.authoringSession && (action === 'read' || action === 'refresh' || publication || !!request.source);
        const state = !isolated && (action === 'read' || action === 'refresh')
            ? await syncSubscriptions(host, workspaceId, root, signal, this.cache)
            : { stored: await host.read(workspaceId), warnings: [] };
        let stored = state.stored;
        const previousLibrary = stored.library;
        const warnings = [...state.warnings];
        if (action === 'discover') {
            // Do not resolve the active workflow, observe sources, or write a session pin.
            if (!isAbsolute(request.source.path))
                throw new Error('Expected an absolute release directory');
            const releases = await discoverReleases(request.source.path, signal);
            signal.throwIfAborted();
            return { ...stored, releases, effective: stored.binding ?? stored.library.fallback,
                sources: [], skills: [], errors: [], conflicts: {}, refreshedAt: Date.now() };
        }
        let settings = (action === 'save' || action === 'preview') && request.settings ? request.settings : stored;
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
        if (action === 'save') {
            settings = normalizeNewSources(stored, settings, request.scope);
            await checkSubscriptionSave(stored, settings, signal, host, root);
        }
        if (action === 'switch') {
            if (request.revision !== undefined && request.revision !== stored.revision)
                throw new Error('Reload workflow settings before switching');
            if (!sessionId || scope.running)
                throw new Error('Switch requires an idle session');
        }
        const session = sessionId && !scope.authoringSession ? await host.session(sessionId, workspaceId) : undefined;
        const baseline = global ? settings.library.fallback : settings.binding ?? settings.library.fallback;
        const target = isolated ? { primary: null, extras: [], winners: {} }
            : action === 'preview' || (action === 'save' && request.scope !== 'library')
                ? stableBinding(settings.library, baseline)
                : await this.automatic(host, scope, settings, baseline, session, signal, warnings, action === 'save');
        const effective = action === 'switch' ? switchBinding(settings.library, target, session, request) : target;
        const eligible = publication || guardView ? eligibleSources(baseline, baseline, settings.library) : undefined;
        const editable = selection(settings, eligible ? baseline : effective).filter(source => source !== 'matt' && !source.git &&
            (!eligible || eligible.includes(source.id) && (!publication || source.id === request.sourceId)) &&
            (source.id === 'local' || settings.library.sources.some(item => item.id === source.id)));
        const owner = sessionId && editOwner(workspaceId, sessionId);
        let transferred;
        let preview;
        if (action === 'publication') {
            const source = editable.find(item => item !== 'matt' && item.id === request.sourceId);
            if (!source || source === 'matt' || !request.operation)
                throw new Error('Select a bound local workflow');
            if (request.fromAgent) {
                const binding = sessionId && (publication
                    ? scope.agent?.id === sessionId && baseline
                    : await host.session(sessionId, workspaceId));
                if (!binding || !['status', 'begin', 'finish', 'cancel', 'preview'].includes(request.operation) ||
                    !selection(stored, binding).some(item => isDeepStrictEqual(item, source)))
                    throw new Error('Workflow is not bound to this session');
            }
            else if (request.revision !== stored.revision)
                throw new Error('Reload workflow settings before publication');
            signal.throwIfAborted();
            if (takeover) {
                // Like prepare, commit the guard directly. Initializing the source cache
                // here would restore the previous consumer’s entire execution snapshot.
                if (!guardView || !owner || request.sessionId !== sessionId)
                    throw new Error('Select the authoring owner for takeover');
                const guard = await host.guard(publicationIdentity(source, root).key);
                const current = ownerToken(owner);
                if (!guard.edit || guard.edit.owner === current || ownerToken(guard.edit.id) !== request.takeoverToken)
                    throw new Error('Edit changed; confirm takeover again');
                signal.throwIfAborted();
                transferred = await host.protect(startEdit(guard, current), stored.revision);
            }
            else {
                const candidate = await this.cache.operate(source, root, host, stored.revision, request.operation, owner, request.editId, request.takeoverToken);
                if (candidate)
                    preview = describe(candidate);
            }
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
        let nativeWinners;
        if (this.nativeNames && scope.agent && !request.source && !(publication && request.fromAgent)) {
            const names = await this.native(scope, signal);
            nativeWinners = names;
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
        if (action === 'switch' && sessionId) {
            if (errors.length)
                throw new Error(errors.join('; '));
            await host.bind(sessionId, effective, workspaceId, { session, revision: stored.revision });
            this.pinned.delete(sessionId);
        }
        if (action === 'switch' || action === 'save') {
            if (action === 'switch' && sessionId)
                this.settingsChanged({ sessionId });
            else if (action === 'save' && isDeepStrictEqual(previousLibrary, stored.library))
                this.settingsChanged({ workspaceId });
            else
                this.settingsChanged();
            return this.request(host, scope, { workspaceId, action: 'read' }, signal);
        }
        let lastGood;
        if (errors.length && !preview && action !== 'preview') {
            const key = snapshotKey(workspaceId, root, effective, settings);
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
                    if (guardView) {
                        // These are ongoing edits only, not a claim about the current files.
                        signal.throwIfAborted();
                        const { edit, active, manual } = transferred ?? await host.guard(publicationIdentity(source, root).key);
                        if (!edit)
                            continue;
                        publications[source.id] = { mode: manual ? 'manual' : 'auto', state: 'editing', startedAt: edit.startedAt,
                            ...(active && { revision: active }), ...(edit.baseRevision && { baseRevision: edit.baseRevision }),
                            ...(owner && ownerToken(owner) === edit.owner ? { editId: edit.id } : { takeoverToken: ownerToken(edit.id) }) };
                    }
                    else
                        publications[source.id] = this.cache.status(source, root, owner, request.fromAgent);
                }
                catch (error) {
                    signal.throwIfAborted();
                    errors.push(message(error));
                }
            }
        const collisions = new Set(authoringConflicts(lastGood ?? sources, effective, nativeAuthoring));
        // Discovery can still be serving an earlier session binding. Inspect only its
        // already verified snapshot; never open an old source to populate a warning.
        if (session && sessionId && action !== 'preview') {
            const key = snapshotKey(workspaceId, root, session, stored);
            const pin = this.pinned.get(sessionId);
            const active = scope.running && pin?.key === snapshotKey(workspaceId, root, session, stored, true)
                ? pin.snapshot : this.previous.get(key);
            for (const id of authoringConflicts(active?.sources ?? [], session))
                collisions.add(id);
        }
        const impact = await host.impact();
        const sessionReleases = (action === 'read' || action === 'refresh') && !request.fromAgent && session && request.sessionId === sessionId &&
            request.workspaceId === workspaceId ? await this.sessionReleases(host, scope, stored, session, nativeWinners, signal) : undefined;
        return { ...stored, ...(warnings.length ? { warnings } : {}), authoringConflicts: [...collisions],
            publications, library: settings.library, binding: settings.binding, effective, sources, skills, errors, conflicts, refreshedAt: Date.now(),
            ...impact, ...(sessionReleases ? { sessionReleases } : {}), ...(lastGood ? { lastGood } : {}),
            ...(sessionId ? { canSwitch: !scope.running && !scope.authoringSession } : {}),
            ...(session ? { session } : {}), ...(preview ? { preview } : {}) };
    }
}
