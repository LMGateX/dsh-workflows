import { createUserMessage } from '@deepseek-ai/dsh-llm';
import { handoffCandidates, partialReviewLimit } from './delivery-inbox-source.js';
function unique(messages) {
    const ids = new Map();
    for (const message of messages)
        ids.set(message.id, ids.has(message.id) ? null : message);
    return ids;
}
function notice(row) {
    const { messageId, seq, sender, kind } = row;
    const label = kind === 'agent-message' ? 'Message' : `Host settlement (${row.stopReason ?? 'unknown'})`;
    const name = row.agentName ? JSON.stringify(row.agentName) + ' / ' : '';
    const reply = row.replyTo ? ` Reply via send_message agent=${JSON.stringify(row.replyTo.agent)}.` : '';
    return createUserMessage({ source: { kind: 'workflows-inbox', form: 'notice', formatVersion: 1,
            messageId, seq, senderSessionId: sender }, content: [{ type: 'text',
                text: `Inbox #${row.arrivalSeq ?? seq}${row.arrivalIndex ? '.' + row.arrivalIndex : ''}: ${label} ${JSON.stringify(messageId)} from ${name}session ${JSON.stringify(sender)}.${reply} Use workflows_inbox list for originals.` }] });
}
// A complete negative result is not a committed review. Keep only exact keys,
// privately attached to the plan until its caller has rechecked the lease.
const proofs = new WeakMap();
export function reviewProof(plan) { return proofs.get(plan); }
export async function planHandoff(source, entries, claimed, flush) {
    const { candidates, uncertain, complete } = await handoffCandidates(source, claimed);
    const unresolved = uncertain.filter(row => !entries.some(entry => entry.itemId === row.itemId && entry.version === row.version && entry.state === 'done'));
    if (!(candidates.size || unresolved.length)) {
        const plan = { apply: messages => messages };
        if (complete)
            proofs.set(plan, { end: source.end, stamp: source.stamp,
                done: uncertain.map(({ itemId, version }) => ({ itemId, version })) });
        return plan;
    }
    if (!await flush())
        return { apply: messages => messages };
    // A partial observation cannot acknowledge a whole interruption. Keep these
    // coordinates bounded and omit sender names and bodies from the notification.
    const keys = complete ? undefined : unresolved.slice(0, partialReviewLimit).map(({ itemId, version }) => ({ itemId, version }));
    const review = unresolved.length ? createUserMessage({
        source: keys
            ? { kind: 'workflows-inbox', form: 'partial-review', formatVersion: 1, keys }
            : { kind: 'workflows-inbox', form: 'review', formatVersion: 1, through: source.end - 1 },
        content: [{ type: 'text', text: `Inbox: ${keys?.length ?? unresolved.length} interrupted handoff(s) need manual review. `
                    + (keys ? 'Coverage incomplete; more may need review. ' : '')
                    + 'Use workflows_inbox list to check delivery=uncertain. Do not resend automatically.' }],
    }) : undefined;
    const replacements = new Map();
    for (const message of unique(claimed).values()) {
        if (!message)
            continue;
        const row = candidates.get(message.id);
        if (row)
            replacements.set(message, notice(row));
    }
    return { apply(messages) {
            // Recheck identity, not just ID: another middleware can edit or reject a claim.
            const admitted = unique(messages);
            const result = messages.map(m => admitted.get(m.id) === m ? replacements.get(m) ?? m : m);
            if (review && result.length)
                result.push(review);
            return result;
        } };
}
