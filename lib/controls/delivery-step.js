import { isDeepStrictEqual } from 'node:util';
import { directReturn } from '../workflows/role.js';
import { applyDeliverySurface, clearDeliverySurface, deliverySurfaceWitness, hasDeliverySurface, planDeliverySurface } from './delivery-surface.js';
/** Explicit allowlist: no source ids, paths, content, usage reasons or provider metadata. */
export function deliveryMetrics(proof) {
    const p = proof?.actual;
    const price = p?.mode === 'metered' ? { measuredTokens: p.measuredTokens, replacedTokens: p.replacedTokens,
        candidateTokens: p.candidateTokens, pendingTokens: p.pendingTokens, totalTokens: p.totalTokens, limitTokens: p.limitTokens,
        answerTokens: p.answerTokens, toolTokens: p.toolTokens, errorTokens: p.errorTokens, windowTokens: p.windowTokens,
        compressionTokens: p.compressionTokens ?? null } : null;
    return { price, uses: proof?.uses.length ?? null, unwitnessed: proof ? proof.uses.length - proof.provided.length : null,
        omitted: proof?.omitted?.length ?? null };
}
/** Compare the immutable rc.4 message objects, not their contents or provider cache
 * keys. Tokens are local ordinals: no prompt, native id or body is retained. */
export function requestMeter() {
    const ids = new WeakMap();
    let next = 0, attempts = 0, retries = 0, prior;
    return (messages, restored, retry) => {
        const order = messages.map(message => {
            let token = ids.get(message);
            if (token === undefined) {
                token = ++next;
                ids.set(message, token);
            }
            return token;
        });
        let firstChanged = null;
        if (prior) {
            let i = 0;
            while (i < prior.length && prior[i] === order[i])
                i++;
            if (i !== prior.length || i !== order.length)
                firstChanged = i;
        }
        const oldLength = prior?.length ?? null;
        prior = order;
        attempts++;
        if (retry)
            retries++;
        const candidates = new Map(restored.map(m => [m.id, m]));
        let recoveredBytes = 0, recovered = 0;
        if (candidates.size)
            for (const m of messages)
                if (m.role === 'user' && m.id) {
                    const original = candidates.get(m.id);
                    if (original && isDeepStrictEqual(original.source, m.source) && isDeepStrictEqual(original.content, m.content)) {
                        recoveredBytes += Buffer.byteLength(JSON.stringify(m));
                        recovered++;
                    }
                }
        // Comparing extra requests requires an independent baseline. No provider usage
        // collection is enabled; missing usage is never a zero-cost observation.
        return { firstChanged, oldLength, attempts, retries, recovered, recoveredBytes,
            uncachedInput: null, usageUnknown: attempts, extraRequests: null };
    };
}
/** No message is queued by this component. The plan is applied only after a real
 * step/start or the native loop’s explicit decision to retry that exact step. */
export function deliverySteps(roles, offer, optional, warn, roleEvents, report, estimate, factsOffered = () => true) {
    const previous = new WeakMap();
    const meters = new WeakMap();
    const active = new WeakMap();
    async function prepare(position, messages, claimed, retry = false) {
        const { agent, signal, turn, step } = position;
        const { session } = agent;
        const repeatedRetry = retry && active.get(agent)?.retry === true;
        active.delete(agent);
        const began = performance.now();
        let plan, proposal;
        try {
            // Only direct native returns make a step eligible for an unsolicited L1 fact.
            // User input and unrelated steps may still need explicitly selected originals.
            let hints = false;
            if (!retry && claimed.length && factsOffered(position) && !messages.some(m => m.source.kind === 'user')) {
                try {
                    hints = !!await directReturn(session, claimed, messages);
                }
                catch {
                    signal.throwIfAborted();
                    warn();
                } // No catalog evidence: keep the inbox path independent.
            }
            const quiet = !retry && step > 1 && !claimed.length && !messages.some(m => m.source.kind === 'user'
                || m.source.kind === 'agent-message' || m.source.kind === 'subagent-settled' || m.source.kind === 'workflows-inbox');
            proposal = await offer(position, hints, claimed, quiet);
            if (proposal || hasDeliverySurface(session)) {
                plan = await planDeliverySurface(session, proposal?.current ?? [], proposal?.reminder?.text ?? undefined, proposal?.missing, proposal?.reuse ? { turn, step, ...(estimate && { estimate }), ...(proposal.reload && { reload: proposal.reload }) } : undefined, repeatedRetry);
            }
        }
        catch {
            signal.throwIfAborted();
            warn();
            proposal = undefined;
            if (hasDeliverySurface(session)) {
                // Prime positions even on a failed cold read: withdrawal needs no grant.
                try {
                    plan = await planDeliverySurface(session, []);
                }
                catch {
                    warn();
                }
            }
        }
        const hint = plan?.append.find(m => m.source.kind === 'workflows-delivery' && m.source.form === 'reminder');
        const extras = { optional: messages.filter(optional), ...(plan && { remove: plan.remove,
                current: plan.append.filter(m => m !== hint), missing: !!proposal?.missing || !!plan.missing.length,
                ...(plan.gap && { gap: plan.gap }), ...(hint && { hint }) }) };
        const budget = retry ? await roles.retry(agent, signal, turn, step, extras)
            : await roles.prepare(agent, signal, messages, roleEvents ? claimed : [], extras);
        const publish = () => {
            if (signal.aborted || agent.session !== session)
                return;
            const witness = { agent, signal, turn, step, session, retry, reuse: !!proposal?.reuse, shed: budget.shed };
            let ok = true;
            try {
                if (plan && (!proposal || proposal.valid())) {
                    plan.append = [...budget.current, ...(budget.hint ? [budget.hint] : []), ...(budget.gap ? [budget.gap] : [])];
                    ok = applyDeliverySurface(session, plan, turn, step);
                    if (ok && proposal) {
                        witness.pending = proposal.pending;
                        witness.restored = budget.current;
                        if (budget.current.length)
                            witness.recoveryMs = Math.round(performance.now() - began);
                    }
                    if (ok && proposal?.current.length)
                        witness.originals = proposal.current;
                    if (ok && proposal?.reminder)
                        witness.reason = hint && !budget.hint ? budget.roleHint ? 'existing' : 'capacity' : proposal.reminder.reason;
                    if (ok && budget.hint && proposal)
                        witness.reminder = { message: budget.hint, seen: proposal.witnessed };
                }
                else if (hasDeliverySurface(session))
                    ok = clearDeliverySurface(session, turn, step);
                if (!ok)
                    clearDeliverySurface(session, turn, step);
            }
            catch {
                ok = false;
                try {
                    clearDeliverySurface(session, turn, step);
                }
                catch { /* reported below */ }
            }
            if (!ok)
                warn();
            roles.reconcile(agent, signal, turn, step, ok);
            active.set(agent, witness);
        };
        return { publish, shed: budget.shed, handoff: proposal?.handoff, valid: proposal?.valid };
    }
    return { prepare,
        async retry(position) {
            const w = active.get(position.agent);
            if (!w || w.signal !== position.signal || w.turn !== position.turn || w.step !== position.step || w.session !== position.agent.session)
                return;
            const plan = await prepare(position, [], [], true);
            plan.publish();
        },
        async witness(agent, signal, messages) {
            const w = active.get(agent);
            if (!w || w.signal !== signal || signal.aborted || w.session !== agent.session)
                return;
            roles.witness(agent, signal, w.turn, w.step, messages);
            const candidate = w.reminder;
            const shown = !!candidate && messages.some(m => m.role === 'user' && m.id === candidate.message.id
                && isDeepStrictEqual(m.source, candidate.message.source) && isDeepStrictEqual(m.content, candidate.message.content));
            const expected = w.originals;
            delete w.originals;
            try {
                const present = expected ? deliverySurfaceWitness(messages, expected, w.session, w.reuse).length : 0;
                const metrics = deliveryMetrics(roles.delivery(agent, w.turn, w.step));
                const selected = expected?.length ?? 0;
                const meter = meters.get(w.session) ?? requestMeter();
                if (!metrics.uses && !w.restored && !previous.has(agent) && !w.retry)
                    return;
                meters.set(w.session, meter);
                const counts = meter(messages, w.restored ?? [], w.retry);
                const reminder = candidate ? shown ? 'witnessed' : 'not-visible' : w.reason;
                const signature = JSON.stringify([metrics.uses, metrics.unwitnessed, metrics.omitted, !!metrics.price, selected, present, reminder, w.shed]);
                if (w.retry || shown || counts.recovered || counts.firstChanged !== null && counts.firstChanged < (counts.oldLength ?? 0) || signature !== previous.get(agent) && (selected || reminder || metrics.uses || previous.has(agent))) {
                    previous.set(agent, signature);
                    report({ ...metrics, ...counts, selected, present, reminder, shed: w.shed, retry: w.retry,
                        recoveryMs: w.recoveryMs ?? null, unexplained: w.pending ?? null });
                }
                if (present !== selected)
                    warn();
            }
            catch {
                warn();
            }
            if (!candidate || !shown)
                return;
            delete w.reminder;
            await candidate.seen();
        },
        end(agent) { active.delete(agent); },
    };
}
