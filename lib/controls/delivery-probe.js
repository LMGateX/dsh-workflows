import { SessionLogOffset } from '@deepseek-ai/dsh-session';
import { natural, record } from './delivery-inbox-source.js';
import { reviewProof } from './delivery-handoff.js';
const tails = new WeakMap();
function candidate(source) {
    return record(source) && (source.kind === 'agent-message' || source.kind === 'subagent-settled');
}
async function visit(session, start, end, valid, meter, fold) {
    let seq = start;
    while (seq < end) {
        const to = Math.min(end, seq + 512);
        const batch = await session.readEvents(SessionLogOffset(seq), SessionLogOffset(to));
        meter.events += batch.length;
        if (!valid() || batch.length !== to - seq)
            throw new Error('incomplete log');
        for (const event of batch) {
            if (!record(event) || event.seq !== seq || typeof event.type !== 'string')
                throw new Error('missing event');
            fold(event, seq++);
        }
    }
}
// Only the service may publish this after its final authority and lease checks.
// The cursor remains tied to this receiver, route, authority stamp and exact cut.
export function confirmHandoff(session, route, plan) {
    if (!session)
        return;
    const cursor = tails.get(session), proof = reviewProof(plan);
    if (!proof || !cursor || cursor.route !== route.proof || cursor.end !== proof.end || session.seq !== proof.end
        || session.inheritedEventCount !== cursor.inherited || session.header.createdAt !== cursor.createdAt)
        return;
    tails.set(session, { ...cursor, proof });
}
function settled(proof, authority) {
    if (!proof || !authority || proof.stamp !== authority.stamp)
        return false;
    if (!proof.done.length)
        return true;
    const done = new Set(authority.entries.filter(e => e.state === 'done').map(e => e.itemId + '.' + e.version));
    return proof.done.every(key => done.has(key.itemId + '.' + key.version));
}
/** An append-only receiver's negative hint, never a grant or an inbox projection.
 * A fresh exception takes the full path once, even if we can exclude it next time. */
export async function probeHandoff(session, createdAt, route, claimed, valid, meter, authority) {
    if (claimed.some(m => candidate(m.source)))
        return 'candidate';
    if (!session || session.header.createdAt !== createdAt || !valid())
        return 'unknown';
    const { seq: end, inheritedEventCount: inherited } = session, first = route.ranges[0]?.from;
    if (!natural(first) || !natural(inherited) || !natural(end) || first < inherited || first > end)
        return 'unknown';
    const stable = () => valid() && session.seq === end && session.inheritedEventCount === inherited && session.header.createdAt === createdAt;
    const prior = tails.get(session);
    const next = prior && prior.createdAt === createdAt && prior.route === route.proof && prior.inherited === inherited && prior.end <= end
        ? { ...prior } : { createdAt, route: route.proof, inherited, end: first, exception: -1, through: -1, hasMail: false };
    try {
        const previousException = next.exception;
        await visit(session, next.end, end, stable, meter, ({ type, data, surfaceOp }, seq) => {
            if (!record(data))
                return;
            if (type === 'subagent/catalog')
                delete next.proof;
            // A first enqueue in a takeover interval is necessary for staging. A
            // reinsert after closing never erases an earlier possible enqueue.
            if (!next.hasMail && type === 'agent/inbox/spliced' && Array.isArray(data.inserted)
                && data.inserted.some(m => record(m) && candidate(m.source))
                && route.ranges.some(r => r.from <= seq && (r.end === null || seq < r.end)))
                next.hasMail = true;
            if (type === 'turn/end' && record(data.reason) && (data.reason.kind === 'interrupted' || data.reason.kind === 'error'))
                next.exception = seq;
            if (type !== 'user/message' || surfaceOp !== 'append' || !record(data.source))
                return;
            const s = data.source;
            if (s.kind === 'workflows-inbox' && s.form === 'review' && s.formatVersion === 1 && natural(s.through) && s.through < seq)
                next.through = Math.max(next.through, s.through);
        });
        next.end = end;
        const fresh = next.exception > Math.max(previousException, next.through);
        if (fresh)
            delete next.proof;
        if (!stable() || tails.get(session) !== prior)
            return 'unknown';
        tails.set(session, next);
        // Reuse the original complete queue replay instead of scanning the receiver
        // history a second time. Disposition never advances the review-through cursor.
        if (fresh || next.exception > next.through && next.hasMail && !settled(next.proof, authority))
            return 'exception';
        return 'skip';
    }
    catch {
        return 'unknown';
    }
}
