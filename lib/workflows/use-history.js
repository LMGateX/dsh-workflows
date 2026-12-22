import { ownerToken } from './cache.js';
import { methodBlock } from './use-budget.js';
import { endedAfter, project, sameOrigin } from './use-storage.js';
// Only the live ledger can confer an active use. Re-authorize even inactive
// copies by their original reference; never trust names parsed from old text.
export async function useHistory(row, scope, pressure, previous, resolve) {
    const history = { scope, blocks: [] };
    const { opening, active, closed } = project(row);
    const names = new Set([...active.values()].map(use => use.skill));
    const verified = new Map();
    const checkpoint = pressure.checkpoint ?? 0;
    const compacted = checkpoint > (previous?.checkpoint ?? 0);
    const events = new Map();
    async function allowed(id) {
        const use = opening(id)?.use;
        if (!use || closed.get(id)?.state === 'invalidated')
            return;
        if (!verified.has(use.skill))
            verified.set(use.skill, await resolve(use));
        const method = verified.get(use.skill);
        if (method && sameOrigin(use, method))
            return method;
    }
    for (const [key, prior] of pressure.prior ?? []) {
        const { source, text, id, seq } = prior;
        if (!id || !source || source.scope !== scope)
            continue;
        if (source.form === 'method') {
            const use = opening(source.useId)?.use;
            if (!use || names.has(use.skill))
                continue;
            if (compacted && seq < checkpoint && !endedAfter(row, use.skill, checkpoint))
                continue;
            const method = await allowed(source.useId);
            const body = method && methodBlock(use.skill, method);
            if (!body || body.key !== key || body.text !== text)
                continue;
        }
        else {
            if (source.revision > row.revision || compacted && seq < checkpoint || source.eventKey !== ownerToken(text))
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
    // A cold reopen or a lost delta requires a fresh, authoritative baseline.
    if (previous && !compacted && previous.state.revision <= row.revision && previous.events.size === events.size
        && [...events].every(([key, id]) => previous.events.get(key) === id))
        history.state = previous.state;
    return history;
}
