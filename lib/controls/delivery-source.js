import { symbols } from '@deepseek-ai/cordis';
import { SessionId, SessionLogOffset } from '@deepseek-ai/dsh-session';
import { currentCoordinates, rememberCurrent } from './delivery-current.js';
import { digest, InboxCache, readOriginal } from './delivery-inbox-source.js';
import { Session as NativeSession } from '@deepseek-ai/dsh-session-store';
function neverPublish() { return false; }
function unavailable() { throw new Error('delivery source unavailable'); }
function natural(n) { return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0; }
function provider(service) { return service && (Reflect.get(service, symbols.original) ?? service); }
function registered(ctx, id) {
    const agent = ctx.get('agents')?.get(id), session = ctx.get('sessions')?.get(id);
    if (agent && (agent.id !== id || session && agent.session !== session))
        unavailable();
    return session ?? agent?.session;
}
function direct(header, owner, member) {
    return header?.origin === 'subagent' && header.id === member.id && header.parentSession === owner && header.createdAt === member.createdAt;
}
// These predicates are made outside the observation scope: publication must not
// retain a disposed SessionObservation or a raw event reader through its closure.
function memberFence(ctx, id, owner, row, live) {
    const session = live && new WeakRef(live);
    return () => {
        const latest = registered(ctx, id);
        return latest ? (!session || session.deref() === latest) && direct(latest.header, owner, row) : !session;
    };
}
function allCurrent(checks) {
    return () => {
        try {
            return checks.every(check => check());
        }
        catch {
            return false;
        }
    };
}
/** The parent projection excludes inherited facts. Confirm local children with
 * headers only: reading the child conversation (or restoring it) is never necessary. */
function catalog(cut) {
    const raw = cut.projections?.values.subagentCatalog;
    if (!Array.isArray(raw))
        unavailable();
    // rc.4 resolveName checks the root catalog before falling back to a single-token
    // Session id. Count even non-replyable names: they can shadow an unnamed id.
    const names = new Map();
    const entries = new Map(), seen = new Set();
    let known = true;
    for (const row of raw) {
        if (!row || typeof row.id !== 'string' || !row.id || row.id === cut.header.id || !natural(row.createdAt)
            || 'name' in row && row.name !== undefined && (typeof row.name !== 'string' || !row.name))
            unavailable();
        if ('name' in row && row.name)
            names.set(row.name, names.has(row.name) ? null : row.id);
        if (seen.has(row.id)) {
            entries.delete(row.id);
            known = false;
            continue;
        }
        seen.add(row.id);
        if (row.mode === 'one-shot')
            continue;
        if (row.mode !== 'continuable' && row.mode !== 'external') {
            known = false;
            continue;
        }
        entries.set(row.id, { id: row.id, name: row.name ?? row.id, createdAt: row.createdAt, mode: row.mode });
    }
    const unambiguous = known && cut.projections && !('error' in cut.projections)
        && [...entries.values()].every(row => !names.has(row.name) || names.get(row.name) === row.id);
    const key = unambiguous ? digest(raw.map(row => [row.id, row.createdAt, row.mode, 'name' in row ? row.name ?? null : null])) : undefined;
    return { names, entries, known, key };
}
async function directory(ctx, cut, signal, roster = catalog(cut), stats, selected, checked = new Map()) {
    const { entries, names } = roster;
    let known = roster.known;
    const persistence = ctx.get('sessionPersistence');
    const rows = selected ? [...selected].map(id => entries.get(id) ?? unavailable()) : [...entries.values()];
    const checks = [];
    const members = [];
    for (let i = 0; i < rows.length; i += 8) {
        signal?.throwIfAborted();
        const batch = await Promise.all(rows.slice(i, i + 8).map(async (row) => {
            if (row.mode === 'external')
                return row;
            const cached = checked.get(row.id);
            if (cached === null)
                return;
            if (cached) {
                checks.push(cached);
                return row;
            }
            const id = SessionId(row.id);
            const live = registered(ctx, id);
            if (!live?.header && persistence && stats)
                stats.statCount++;
            const header = live?.header ?? (await persistence?.stat(id, signal ? { signal } : {}).catch(() => undefined))?.header;
            if (!direct(header, cut.header.id, row)) {
                checked.set(row.id, null);
                return;
            }
            const check = memberFence(ctx, id, cut.header.id, row, live);
            checked.set(row.id, check);
            checks.push(check);
            return row;
        }));
        for (const row of batch) {
            if (row)
                members.push(row);
            else
                known = false;
        }
    }
    signal?.throwIfAborted();
    const replyAgents = new Map();
    if (!selected && cut.projections && !('error' in cut.projections))
        for (const { id, name: agent, mode } of members) {
            if (mode !== 'continuable')
                continue;
            if (agent === 'lead' || agent.includes('/'))
                continue;
            if (agent !== id && !/^[a-z][a-z0-9-]{0,31}$/.test(agent))
                continue;
            const match = names.get(agent);
            if (match === id || match === undefined && agent === id)
                replyAgents.set(id, agent);
        }
    return { members, known, replyAgents, current: allCurrent(checks) };
}
export async function deliveryDirectory(ctx, owner, signal) {
    signal.throwIfAborted();
    const id = SessionId(owner), session = registered(ctx, id);
    const cut = await ctx.sessionQuery.observeSession(id, { signal });
    try {
        signal.throwIfAborted();
        if (cut.header.id !== owner || cut.header.origin === 'subagent' || !natural(cut.header.createdAt))
            unavailable();
        if (session ? cut.source !== 'live' || session.header !== cut.header : cut.source !== 'prepared' || !ordinary(cut.projections))
            unavailable();
        const { members, known, current } = await directory(ctx, cut, signal);
        if (!session && !await stored(ctx, cut, signal))
            unavailable();
        if (!current() || session !== registered(ctx, id))
            unavailable();
        const locals = members.filter(row => row.mode === 'continuable').map(({ id, name, createdAt }) => ({ id, name, createdAt }));
        return Object.assign(locals, { known });
    }
    finally {
        cut[Symbol.dispose]();
    }
}
function ordinary(projections) {
    const team = (projections && Reflect.get(projections.values, 'agentTeam'));
    return !!projections && !('error' in projections) && team?.enabled === false && team.failure === undefined;
}
async function stored(ctx, cut, signal) {
    const persistence = ctx.get('sessionPersistence');
    const { id, createdAt } = cut.header;
    if (cut.source !== 'prepared' || !persistence || registered(ctx, id) || !cut.revision)
        return false;
    const snapshot = await persistence.stat(id, signal ? { signal } : {});
    return !signal?.aborted && !registered(ctx, id) && ctx.get('sessionPersistence')?.identity === persistence.identity
        && snapshot?.header.id === id && snapshot.header.createdAt === createdAt && snapshot.header.origin === cut.header.origin
        && snapshot.revision === cut.revision && (snapshot.eventCount === undefined || snapshot.eventCount === cut.persistedEventCount);
}
/** A missing Team service or missing live root is not evidence of ordinary mode. */
export async function deliveryOrdinary(ctx, owner, signal, createdAt) {
    const id = SessionId(owner);
    try {
        if (signal.aborted || registered(ctx, id))
            return false;
        const cut = await ctx.sessionQuery.observeSession(id, { signal });
        try {
            return !signal.aborted && cut.header.id === id && cut.header.createdAt === createdAt && cut.header.origin !== 'subagent'
                && ordinary(cut.projections) && await stored(ctx, cut, signal);
        }
        finally {
            cut[Symbol.dispose]();
        }
    }
    catch {
        return false;
    }
}
// Cache only the derived, body-free index for the exact native append-only Session.
const indexes = new WeakMap();
function liveIndex(session) {
    let index = indexes.get(session);
    if (!index)
        indexes.set(session, index = new InboxCache());
    return index;
}
function receiverFence(ctx, id, live, createdAt, signal, authorized) {
    const query = ctx.get('sessionQuery') ?? unavailable();
    const persistence = ctx.get('sessionPersistence');
    const teams = ctx.get('agentTeams');
    const projections = ctx.get('sessionProjections');
    const session = live && new WeakRef(live), header = live?.header;
    const identity = persistence?.identity;
    return { query, persistence, teams, at(end, inherited) {
            return () => {
                try {
                    const latest = registered(ctx, id);
                    if (signal?.aborted || !authorized() || (session ? !latest || session.deref() !== latest : !!latest))
                        return false;
                    const storage = ctx.get('sessionPersistence');
                    if (provider(ctx.get('sessionQuery')) !== provider(query) || provider(storage) !== provider(persistence)
                        || storage?.identity !== identity || provider(ctx.get('agentTeams')) !== provider(teams)
                        || provider(ctx.get('sessionProjections')) !== provider(projections))
                        return false;
                    return !latest || latest.header === header && header.id === id && header.createdAt === createdAt
                        && header.origin !== 'subagent' && latest.seq >= end && latest.inheritedEventCount === inherited
                        && (!teams || !!projections && ordinary(projections.getProjections(latest, ['agentTeam'])));
                }
                catch {
                    return false;
                }
            };
        } };
}
/** Call only inside the authenticated receiver operation. Neither the lease nor
 * its raw read port may cross the private Host -> inbox boundary. */
export async function openDeliverySource(ctx, receiver) {
    const { signal, createdAt, sessionId, workspaceId } = receiver;
    if (signal?.aborted || !receiver.valid() || !natural(createdAt) || !workspaceId || !sessionId)
        unavailable();
    const id = SessionId(sessionId), live = registered(ctx, id);
    const owner = receiverFence(ctx, id, live, createdAt, signal, receiver.valid);
    const { query, persistence, teams } = owner;
    const cut = await query.observeSession(id, signal ? { signal } : {}).catch(unavailable);
    let closed = false;
    const close = () => {
        if (!closed) {
            closed = true;
            cut[Symbol.dispose]();
        }
    };
    try {
        if (signal?.aborted || !receiver.valid() || cut.header.id !== id || cut.header.createdAt !== createdAt
            || cut.header.origin === 'subagent')
            unavailable();
        if (live ? cut.source !== 'live' || live.header !== cut.header : !ordinary(cut.projections) || !await stored(ctx, cut, signal))
            unavailable();
        if (live && teams && !ordinary(cut.projections))
            unavailable();
        // Repair events on a prepared Session are not persisted native deliveries.
        const end = live ? cut.cursor + 1 : cut.persistedEventCount ?? unavailable();
        const inheritedEventCount = cut.inheritedEventCount;
        if (!natural(cut.cursor + 1) || !natural(end) || !natural(inheritedEventCount) || inheritedEventCount > end || end > cut.cursor + 1
            || live && live.inheritedEventCount !== inheritedEventCount)
            unavailable();
        const ownerCurrent = owner.at(end, inheritedEventCount);
        if (!ownerCurrent())
            unavailable();
        const { stats } = receiver;
        const identity = JSON.stringify([workspaceId, sessionId, createdAt]);
        const cache = live instanceof NativeSession ? liveIndex(live) : undefined;
        const checked = new Map();
        const start = performance.now();
        if (stats)
            stats.directoryCount++;
        const roster = catalog(cut);
        const catalogKey = roster.key && digest([roster.key, receiver.authorityKey ?? null]);
        if (stats) {
            stats.directorySize += roster.entries.size;
            stats.directoryMs += performance.now() - start;
        }
        let current = () => true;
        async function confirm(selected) {
            const at = performance.now();
            try {
                const result = await directory(ctx, cut, signal, roster, stats, selected, checked);
                current = result.current;
                if (!valid())
                    unavailable();
                return result;
            }
            finally {
                if (stats)
                    stats.directoryMs += performance.now() - at;
            }
        }
        const valid = () => !closed && ownerCurrent() && current();
        const publication = () => live ? allCurrent([ownerCurrent, current]) : neverPublish;
        if (!valid())
            unavailable();
        async function checkpoint() {
            try {
                if (!valid() || !persistence)
                    return false;
                if (!live)
                    return await stored(ctx, cut, signal) && valid();
                const store = ctx.get('sessions');
                if (store?.get(id) !== live || await store.flush(live) !== true || !valid())
                    return false;
                // SQLite exposes an exact event count. JSONL exposes a file size instead;
                // pending (not yet materialized) creations have neither in rc.4.
                const state = await persistence.stat(id, signal ? { signal } : {});
                if (!valid() || !state?.revision || state.header.id !== id || state.header.createdAt !== createdAt
                    || state.header.origin !== cut.header.origin || state.formatStatus === 'migration-required')
                    return false;
                if (state.eventCount !== undefined)
                    return natural(state.eventCount) && state.eventCount >= end;
                if (!natural(state.sizeBytes) || !state.sizeBytes)
                    return false;
                if (end === inheritedEventCount)
                    return true;
                // A file size alone cannot confirm an append. Check exactly one offset,
                // outside the event callback and only for a requested durable effect.
                const options = signal ? { signal } : {};
                const handle = await persistence.open(id, 'read', options);
                try {
                    if (!valid() || handle.header.id !== id || handle.header.createdAt !== createdAt
                        || handle.inheritedEventCount !== inheritedEventCount)
                        return false;
                    const { events } = await handle.read(end - 1, 1, options);
                    if (events.length !== 1 || events[0]?.seq !== end - 1)
                        return false;
                }
                finally {
                    await handle.close();
                }
                return valid();
            }
            catch {
                return false;
            }
        }
        async function readEvents(from, to) {
            if (!natural(from) || !natural(to) || from < inheritedEventCount || from > to || to > end || !valid())
                unavailable();
            if (stats)
                stats.readCount = (stats.readCount ?? 0) + 1;
            const events = await (live ?? cut.data).readEvents(SessionLogOffset(from), SessionLogOffset(to)).catch(unavailable);
            if (!(live ? valid() : await checkpoint()) || events.length !== to - from || events.some((e, i) => e.seq !== from + i))
                unavailable();
            if (stats)
                stats.events = (stats.events ?? 0) + events.length;
            return events;
        }
        if (receiver.current) {
            const plan = await currentCoordinates(cache, { identity, end, inheritedEventCount, readEvents }, receiver.current, catalogKey)
                .catch(() => 'delta');
            if (!valid())
                unavailable();
            if (typeof plan === 'string') {
                if (stats)
                    stats.fallback = plan;
            }
            else {
                const { selected } = plan;
                const { members, known } = await confirm(new Set(selected.map(row => row.sender)));
                if (known) {
                    const reader = { identity, readEvents, memberCreations: new Map(members.map(row => [row.id, row.createdAt])),
                        memberModes: new Map(members.map(row => [row.id, row.mode])) };
                    for (const row of selected) {
                        const { blocks } = await readOriginal(reader, row);
                        if (!valid())
                            unavailable();
                        if (!blocks)
                            break;
                        row.blocks = blocks;
                    }
                    // No partial roster, reply addressing, historical links or durable operations
                    // can escape via this single-purpose lease.
                    if (selected.every(row => row.blocks)) {
                        plan.advance();
                        return { current: selected, end, inheritedEventCount, members: [], valid, close,
                            publicationValid: publication(), flush: async () => false, source: unavailable };
                    }
                }
                if (stats)
                    stats.fallback = known ? 'original' : 'sender';
            }
        }
        const { members, known, replyAgents } = await confirm();
        return {
            end, inheritedEventCount, members, valid, close, publicationValid: publication(),
            flush: checkpoint,
            source(range) {
                if (!valid() || !natural(range.startSeq) || range.startSeq < inheritedEventCount || range.startSeq > end)
                    unavailable();
                return { ...range, identity, end, inheritedEventCount,
                    ...(!live && { verifyPrepared: checkpoint }),
                    ...(receiver.compute && { compute: receiver.compute }), ...(signal && { signal }),
                    readEvents, valid, members: new Set(members.map(row => row.id)), gap: !known,
                    memberCreations: new Map(members.map(row => [row.id, row.createdAt])),
                    memberModes: new Map(members.map(row => [row.id, row.mode])),
                    memberNames: new Map(members.map(row => [row.id, row.name])), replyAgents,
                    ...(cache && { cache }),
                    ...(cache && known && catalogKey && { catalogKey, onResolved: rememberCurrent }) };
            },
        };
    }
    catch {
        close();
        unavailable();
    }
}
