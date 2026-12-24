import { ownerToken } from './cache.js';
import { methodBlock } from './use-budget.js';
import { endedAfter, project, sameOrigin } from './use-storage.js';
const shapes = new WeakMap();
// Only the live ledger can confer an active use. Re-authorize even inactive
// copies by their original reference; never trust names parsed from old text.
export async function useHistory(row, scope, pressure, previous, resolve) {
    const history = { scope, blocks: [] };
    const { opening, active, closed, refreshedAt } = project(row);
    const names = new Set([...active.values()].map(use => use.skill));
    const verified = new Map();
    const checkpoint = pressure.checkpoint ?? 0;
    const compacted = checkpoint > (previous?.checkpoint ?? 0);
    const events = new Map();
    let activeBodies = 0;
    const origins = new Map();
    const bodies = new Map();
    async function allowed(id) {
        const use = opening(id)?.use;
        if (!use || closed.get(id)?.state === 'invalidated')
            return;
        if (!verified.has(use.skill))
            verified.set(use.skill, await resolve(use));
        const method = verified.get(use.skill);
        if (method && sameOrigin(use, method)) {
            origins.set(use.skill, use);
            return method;
        }
    }
    const cached = pressure.prior && shapes.get(pressure.prior);
    if (previous && cached && previous.prior === pressure.prior && cached.row === row && cached.scope === scope
        && previous.state.revision === row.revision && cached.checkpoint === checkpoint && !compacted) {
        let valid = true;
        for (const [skill, use] of cached.origins) {
            const method = await allowed(use.useId);
            const body = cached.bodies.get(skill);
            if (!method || body && methodBlock(skill, method).text !== body.text) {
                valid = false;
                break;
            }
        }
        if (valid)
            return { scope, blocks: cached.blocks, state: previous.state };
    }
    for (const [key, prior] of pressure.prior ?? []) {
        const { source, text, id, seq } = prior;
        if (!id || !source || source.scope !== scope)
            continue;
        if (source.form === 'method') {
            const use = opening(source.useId)?.use;
            if (!use)
                continue;
            if (names.has(use.skill)) {
                activeBodies++;
                continue;
            }
            if (compacted && seq < checkpoint && !endedAfter(row, use.skill, checkpoint))
                continue;
            const method = await allowed(source.useId);
            const body = method && methodBlock(use.skill, method);
            if (!body || body.key !== key || body.text !== text)
                continue;
            bodies.set(use.skill, body);
        }
        else {
            // A stable use ID cannot carry a pre-refresh baseline into another release.
            if (source.revision < refreshedAt || source.revision > row.revision || compacted && seq < checkpoint || source.eventKey !== ownerToken(text))
                continue;
            let valid = true;
            for (const ref of source.useIds)
                if (!await allowed(ref)) {
                    valid = false;
                    break;
                }
            if (!valid)
                continue;
            events.set(key, id);
        }
        if (source.form === 'method' || source.useIds.length)
            history.needsBaseline = true;
        history.blocks.push({ key, text, priorId: id });
    }
    if (pressure.prior && history.blocks.length + activeBodies === pressure.prior.size)
        shapes.set(pressure.prior, { row, scope, checkpoint, blocks: history.blocks, origins, bodies });
    // A cold reopen or a lost delta requires a fresh, authoritative baseline.
    if (previous && !compacted && previous.state.revision >= refreshedAt && previous.state.revision <= row.revision && previous.events.size === events.size
        && [...events].every(([key, id]) => previous.events.get(key) === id))
        history.state = previous.state;
    return history;
}
