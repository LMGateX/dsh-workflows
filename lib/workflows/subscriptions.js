import { isDeepStrictEqual } from 'node:util';
import { ControlsError } from '../controls/validation.js';
import { decodeSnapshot, filteredPublication, publicationIdentity } from './loader.js';
import { inspectReleases, updates } from './git-releases.js';
function family(source) {
    return JSON.stringify([source.path, source.git?.branch]);
}
// Default only when creating a selection. Missing fields on disk mean retain, not inherit.
function withDefault(item, hide = true) {
    return item.hideCompanions === undefined ? { ...item, hideCompanions: hide } : item;
}
function familyPolicy(known) {
    const hide = !!known[0]?.hideCompanions;
    if (known.some(item => !!item.hideCompanions !== hide)) {
        throw new Error('Mixed Chinese companion policies; unify this workflow before adding releases');
    }
    return hide;
}
export function normalizeNewSources(stored, settings, scope) {
    let { library, binding } = settings;
    if (!scope || scope === 'library') {
        const previous = new Map(stored.library.sources.map(item => [item.id, item]));
        const sources = library.sources.map(item => {
            const saved = previous.get(item.id);
            if (saved)
                return saved.hideCompanions === undefined ? item : withDefault(item, saved.hideCompanions);
            const known = item.versioned ? stored.library.sources.filter(old => old.versioned && family(old) === family(item)) : [];
            return withDefault(item, known.length ? familyPolicy(known) : true);
        });
        library = { ...library, sources };
    }
    if ((!scope || scope === 'workspace') && binding?.local) {
        const saved = stored.binding?.local;
        if (!saved || saved.hideCompanions !== undefined)
            binding = { ...binding, local: withDefault(binding.local, saved?.hideCompanions) };
    }
    return { library, binding };
}
// Policy is part of the publication key. Never step around an edit, manual
// checkpoint or hold by moving a source onto its other execution snapshot.
async function unprotected(host, root, item) {
    const guard = await host.guard(publicationIdentity(item, root).key);
    if (guard.edit || guard.held || guard.manual) {
        throw new Error(`${item.name} ${item.subdir ?? ''}: resolve active edits, holds or manual publication before changing companion policy`);
    }
    return guard;
}
function blocked(reason, item) {
    throw new Error(`CompanionPolicy:${reason}:${item?.subdir ?? ''}`);
}
async function checkGuard(host, root, item) {
    const guard = await host.guard(publicationIdentity(item, root).key);
    if (guard.edit)
        blocked('edit', item);
    if (guard.held)
        blocked('hold', item);
    return guard;
}
// Manual mode is a publication preference, not a hold. Disk can disprove
// freshness, but must never supply bytes to a manual publication.
async function manualTarget(item, replacement, current, target, desired, signal) {
    if (!current.active || !current.payload || !current.stamp || item.git)
        blocked('manual', item);
    if (target.active && !target.manual)
        blocked('conflict', item);
    if (!replacement.hideCompanions) {
        // Removing the filter cannot reconstruct unpublished translations. Require
        // the complete, previously published variant and prove both directions.
        if (!target.manual || !target.payload || target.active !== desired)
            blocked('restore', item);
        await decodeSnapshot(item, current.active, current.payload, signal);
        const proof = await filteredPublication(replacement, target.active, target.payload, signal);
        if (proof.revision !== current.active)
            blocked('restore', item);
        return;
    }
    const filtered = await filteredPublication(item, current.active, current.payload, signal);
    if (filtered.revision !== desired)
        blocked('pending', item);
    if (target.active) {
        if (target.active !== desired || !target.payload)
            blocked('conflict', item);
        await decodeSnapshot(replacement, target.active, target.payload, signal);
        return;
    }
    return { ...target, manual: true, active: filtered.revision, stamp: current.stamp, payload: filtered.payload };
}
export async function applyCompanionPolicy(host, scope, request, signal, cache) {
    const { workspaceId, root } = scope;
    const stored = await host.read(workspaceId);
    if (stored.revision !== request.revision)
        blocked('stale');
    const parent = stored.library.sources.find(item => item.id === request.sourceId);
    const { hideCompanions } = request;
    if (!parent?.versioned || typeof hideCompanions !== 'boolean')
        blocked('invalid');
    // Missing in historical settings means retain. Do not normalize a no-op,
    // touch its guard, or require an unrelated historical checkout to exist.
    const changes = stored.library.sources.filter(item => item.versioned && family(item) === family(parent) &&
        !!item.hideCompanions !== hideCompanions);
    if (!changes.length)
        return stored;
    const next = new Map(changes.map(item => [item.id, { ...item, hideCompanions }]));
    const guards = new Map();
    const prepared = new Map();
    for (const item of changes) {
        signal.throwIfAborted();
        const replacement = next.get(item.id);
        const current = await checkGuard(host, root, item);
        const target = await checkGuard(host, root, replacement);
        guards.set(item, current.revision);
        guards.set(replacement, target.revision);
        if (!current.manual && target.manual)
            blocked('manual', item);
        try {
            if (item.git) {
                if (current.manual)
                    blocked('manual', item);
                await cache.read(replacement, root, false, true, host);
                const saved = await checkGuard(host, root, replacement);
                if (saved.manual)
                    blocked('conflict', item);
                guards.set(replacement, saved.revision);
                continue;
            }
            if (current.active && (await cache.preview(item, root)).revision !== current.active)
                blocked('pending', item);
            const desired = await cache.preview(replacement, root);
            if (current.manual) {
                const result = await manualTarget(item, replacement, current, target, desired.revision, signal);
                if (result)
                    prepared.set(replacement, result);
            }
        }
        catch (error) {
            signal.throwIfAborted();
            if (error instanceof Error && error.message.startsWith('CompanionPolicy:'))
                throw error;
            blocked('invalid', item);
        }
    }
    const recheck = async () => {
        for (const [item, revision] of guards) {
            signal.throwIfAborted();
            if ((await checkGuard(host, root, item)).revision !== revision)
                blocked('conflict', item);
        }
    };
    await recheck();
    // Stage only derived snapshots under unused destination keys. The family
    // remains on its old keys until the single settings CAS below succeeds.
    for (const [item, guard] of prepared) {
        signal.throwIfAborted();
        try {
            guards.set(item, (await host.protect(guard, stored.revision)).revision);
        }
        catch (error) {
            if (error instanceof ControlsError && error.code === 'revision-conflict')
                blocked('conflict', item);
            throw error;
        }
    }
    if (prepared.size)
        await recheck();
    signal.throwIfAborted();
    const sources = stored.library.sources.map(item => next.get(item.id) ?? item);
    try {
        return await host.save(workspaceId, { library: { ...stored.library, sources }, binding: stored.binding }, stored.revision, { sourceId: parent.id, hideCompanions });
    }
    catch (error) {
        if (error instanceof ControlsError && error.code === 'revision-conflict')
            blocked('stale');
        throw error;
    }
}
// A generic library edit may remove a subscription, but must not bypass
// the explicit initial inspection or manufacture a release from an arbitrary commit.
export async function checkSubscriptionSave(stored, settings, signal, host, root) {
    signal.throwIfAborted();
    const check = async (previous, item) => {
        if (previous && item && !!previous.hideCompanions !== !!item.hideCompanions) {
            await unprotected(host, root, previous);
            await unprotected(host, root, item);
        }
    };
    await check(stored.binding?.local, settings.binding?.local);
    const before = new Map(stored.library.sources.map(item => [item.id, item]));
    for (const item of settings.library.sources) {
        if (!item.versioned)
            await check(before.get(item.id), item);
        if (item.git && !isDeepStrictEqual(item, before.get(item.id))) {
            throw new Error('Inspect and confirm Git workflow releases before adding them');
        }
    }
}
function policy(source, parent) {
    return { ...source, name: parent.name, hideCompanions: !!parent.hideCompanions };
}
async function inspect(parent, stored, signal) {
    const result = await inspectReleases(parent, signal);
    const first = result.releases[0];
    const known = first ? stored.library.sources.filter(item => item.versioned && family(item) === family(first)) : [];
    const hideCompanions = known.length ? familyPolicy(known) : parent.hideCompanions ?? true;
    return { ...result, releases: result.releases.map(item => ({ ...item, hideCompanions })) };
}
async function append(host, workspaceId, stored, additions, signal) {
    if (!additions.length)
        return stored;
    signal.throwIfAborted();
    const library = { ...stored.library, sources: [...stored.library.sources, ...additions] };
    return host.save(workspaceId, { library, binding: stored.binding }, stored.revision);
}
export async function subscriptionRequest(host, scope, request, signal, cache) {
    const { workspaceId, root } = scope;
    let stored = await host.read(workspaceId);
    if (request.action === 'subscribe' && request.revision !== stored.revision)
        throw new Error('Settings changed; inspect again');
    const inspection = await inspect(request.source, stored, signal);
    if (request.action === 'subscribe') {
        // Never trust a previously rendered list, a moving branch, or client-supplied object IDs.
        if (!isDeepStrictEqual(inspection, request.inspection))
            throw new Error('Release candidates changed; inspect again');
        if (!inspection.releases.length)
            throw new Error('No workflow releases found');
        const known = stored.library.sources.filter(item => item.versioned && family(item) === family(inspection.releases[0]));
        const candidates = new Map(inspection.releases.map(item => [item.subdir, item]));
        for (const item of known) {
            if (item.git && item.git.tree !== candidates.get(item.subdir)?.git?.tree) {
                throw new Error('Published release changed or missing: ' + item.subdir);
            }
            candidates.delete(item.subdir);
        }
        const additions = [];
        for (const candidate of candidates.values()) {
            signal.throwIfAborted();
            const source = policy(candidate, known[0] ?? candidate);
            if (source.git)
                await cache.read(source, root, false, true, host);
            else
                await cache.preview(source, root);
            additions.push(source);
        }
        stored = await append(host, workspaceId, stored, additions, signal);
    }
    return { ...stored, inspection, effective: stored.binding ?? stored.library.fallback,
        sources: [], skills: [], errors: [], conflicts: {}, refreshedAt: Date.now() };
}
// The first confirmed commit remains the historical trust boundary, including
// when an intervening candidate failed validation. Never substitute the working tree.
export async function syncSubscriptions(host, workspaceId, root, signal, cache) {
    let stored = await host.read(workspaceId);
    const groups = new Map();
    for (const source of stored.library.sources) {
        if (!source.git)
            continue;
        const key = family(source);
        const group = groups.get(key) ?? [];
        group.push(source);
        groups.set(key, group);
    }
    const additions = [], warnings = [];
    for (const known of groups.values()) {
        const parent = known[0];
        try {
            familyPolicy(known);
            const result = await updates(parent, known, signal);
            warnings.push(...result.warnings);
            for (const item of result.releases) {
                signal.throwIfAborted();
                const source = policy(item, parent);
                try {
                    await cache.read(source, root, false, true, host);
                    additions.push(source);
                }
                catch (error) {
                    signal.throwIfAborted();
                    warnings.push(`${source.name} ${source.subdir}: ${String(error)}`);
                }
            }
        }
        catch (error) {
            signal.throwIfAborted();
            warnings.push(`${parent.name}: ${String(error)}`);
        }
    }
    try {
        stored = await append(host, workspaceId, stored, additions, signal);
    }
    catch (error) {
        signal.throwIfAborted();
        // An explicit settings save always wins. Do not overwrite it with our stale copy.
        stored = await host.read(workspaceId);
        warnings.push(String(error));
    }
    return { stored, warnings };
}
