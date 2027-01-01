import { AsyncLocalStorage } from 'node:async_hooks';
import { isAbsolute } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { renderSkillContent } from '@deepseek-ai/dsh-skill';
import { skillUseSnapshot } from '../silent-replay.js';
import { ownerToken } from './cache.js';
import { authoringOrigin } from './edit-access.js';
import { invokedSkillNames } from '../loader-catalog.js';
import { AUTHORING, MAPPING } from './settings.js';
import { methodBlock } from './use-budget.js';
// The stock reader drops the provider's version. Observe the exact provider
// return within this dispatch, not a new lookup of a possibly different winner.
export const mappingOrigin = ownerToken(MAPPING);
const lookup = new AsyncLocalStorage();
const keyOf = (block) => ownerToken(JSON.stringify([block.key, block.text]));
export function filesystemOrigin(def) {
    const base = def.resourceBase;
    if (def.provider !== 'filesystem' || !def.path || !isAbsolute(def.path) || base?.kind !== 'directory'
        || base.host !== undefined || !isAbsolute(base.path))
        return;
    return { kind: 'ordinary', source: ownerToken(JSON.stringify([def.provider, def.source, def.path, base.path])),
        version: ownerToken(JSON.stringify([def.description, def.whenToUse, def.content, def.invocation])) };
}
export function observeSkillRead(scope, def, origin) {
    const pending = lookup.getStore();
    if (!pending || pending.agent !== scope || !origin || !def.content.trim())
        return;
    if (pending.direct) {
        if (!pending.direct.has(def.name))
            return;
        if (pending.direct.get(def.name)) {
            pending.direct.delete(def.name);
            return;
        }
    }
    else if (pending.read) {
        pending.ambiguous = true;
        return;
    }
    const resources = `\nResource base: ${JSON.stringify(def.resourceBase)}`;
    const key = keyOf(methodBlock(def.name, { ...origin, content: def.content, resources }));
    const guide = origin.kind === 'workflow' && (def.name === AUTHORING && origin.source === authoringOrigin
        || def.name === MAPPING && origin.source === mappingOrigin);
    const base = guide && pending.localAlias && def.resourceBase?.kind === 'directory'
        ? { ...def.resourceBase, host: pending.localAlias } : def.resourceBase;
    const shown = guide ? pending.guide?.(def.name) : undefined;
    const read = { key, name: def.name, rendered: renderSkillContent(base ? { ...def, resourceBase: base } : def), body: def.content,
        ...(shown && { shown }) };
    if (pending.direct)
        pending.direct.set(def.name, read);
    else
        pending.read = read;
}
const indexes = new WeakMap();
// A line inside a displayed Skill example is not an independent Inbox
// inspection, even if it is byte-identical to a dispatched page.
export function overlapsSkillResult(session, message, block, start, end) {
    return indexes.get(session)?.evidence.get(message)?.spans.some(span => span.block === block && span.start < end && start < span.end) ?? false;
}
// Only the Inbox publisher may carry evidence across its own concurrent
// projection. An arbitrary replacement with the same id proves nothing.
export function rebaseSkillResult(session, before, after, edits) {
    const index = indexes.get(session);
    const prior = index?.evidence.get(before);
    const { message } = after.data;
    if (!index || !prior || after.surfaceOp === 'append' || after.surfaceOp.startSeq !== prior.seq
        || after.surfaceOp.endSeq !== prior.seq || before.id !== message.id || message.isError
        || message.toolCallId !== before.toolCallId || !isDeepStrictEqual(before.source, message.source))
        return;
    const spans = [];
    for (const span of prior.spans) {
        const original = before.content[span.block], current = message.content[span.block];
        if (original?.type !== 'text' || current?.type !== 'text')
            continue;
        let delta = 0, overlap = false;
        for (const edit of edits) {
            if (edit.block !== span.block)
                continue;
            if (edit.end <= span.start)
                delta += edit.length - (edit.end - edit.start);
            else if (edit.start < span.end)
                overlap = true;
        }
        const start = span.start + delta, end = span.end + delta;
        if (!overlap && start >= 0 && end <= current.text.length
            && original.text.slice(span.start, span.end) === current.text.slice(start, end))
            spans.push({ ...span, start, end });
    }
    if (spans.length) {
        index.evidence.set(message, { seq: after.seq, data: after.data, spans });
        if (index.fresh?.has(before))
            index.fresh.add(message);
    }
}
function spanOf(read, block, offset, text) {
    const prefix = text === read.rendered ? text.lastIndexOf('\n</skill_instructions>') - read.body.length : 0;
    if (prefix < 0 || !text.startsWith(read.body, prefix))
        throw new Error('Unknown Skill framing');
    const start = offset + prefix;
    return { key: read.key, name: read.name, block, start, end: start + read.body.length };
}
// rc.4 logs one entry for each inspect(string) or inspected result. Never
// split on arbitrary newlines, match substrings, or count hidden dispatches.
function inspections(logs, content, reads) {
    if (!Array.isArray(logs) || !logs.every(log => typeof log === 'string'))
        return [];
    const matches = new Map();
    for (const read of reads)
        for (const text of [read.body, read.rendered]) {
            const log = text + '\n';
            matches.set(log, matches.has(log) && matches.get(log)?.key !== read.key ? null : read);
        }
    const spans = [];
    let index = 0;
    for (const [block, part] of content.entries()) {
        if (part.type !== 'text' || index >= logs.length)
            continue;
        let start = 0;
        while (start < part.text.length && index < logs.length) {
            const log = logs[index++];
            if (!part.text.startsWith(log, start))
                return [];
            const read = matches.get(log);
            if (read)
                spans.push(spanOf(read, block, start, log.slice(0, -1)));
            start += log.length;
        }
        if (start !== part.text.length)
            return [];
    }
    return index === logs.length ? spans : [];
}
// Remove only redundant instruction bytes. Keep every resource wrapper,
// call and unrelated output. This historical notice is not a live pointer.
function shorten(message, spans, seen) {
    const content = message.content.slice();
    const kept = [];
    for (let i = spans.length - 1; i >= 0; i--) {
        const span = spans[i];
        if (!seen.has(span.key)) {
            seen.add(span.key);
            kept.unshift({ ...span });
            continue;
        }
        const { block, start, end, name } = span;
        const part = content[block];
        if (part?.type !== 'text')
            throw new Error('Skill output changed');
        const note = `[Skill ${name}: duplicate omitted.]`;
        content[block] = { ...part, text: part.text.slice(0, start) + note + part.text.slice(end) };
        for (const other of kept)
            if (other.block === block) {
                other.start += note.length - (end - start);
                other.end += note.length - (end - start);
            }
    }
    if (kept.length !== spans.length)
        return { message: { ...message, content }, kept };
}
export function mountSkillResults(ctx, disposers, eligible, idleInvalidation, authoring, mapping) {
    const calls = new WeakMap();
    // Evidence is scoped to the exact immutable surface message object. A
    // fork, reload, prune, partial projection or summary must not inherit it.
    const mount = {};
    let generation = 0;
    // A native result does not expose the private winning definition. Separate
    // even byte-identical runtime shadows at each registry change. Ignore only
    // one Workflows pin release per synchronous call (including reentrancy).
    const released = new WeakSet();
    disposers.push(ctx.on('skills/change', () => {
        const release = idleInvalidation?.();
        if (release && !released.has(release))
            released.add(release);
        else
            generation++;
    }));
    function observeGuide(agent, initial, wantsMapping) {
        // A pending mapping read is revocable but not callable. Capture its own
        // scope before provider lookup; a sibling can invalidate global discovery
        // during that await without changing this reader or granting it anything.
        const reserved = wantsMapping ? mapping?.(agent) : undefined;
        const { session } = agent;
        const observation = { agent };
        if (!authoring && !mapping)
            return observation;
        const policy = ctx.get('execHostPolicy');
        if (policy?.canSwitchHosts(session))
            observation.localAlias = policy.localAlias;
        // Only the actual provider result can attach a pending callback.
        observation.guide = name => {
            if (session !== agent.session)
                return;
            if (name === MAPPING && reserved)
                return reserved;
            // A first slash step can acquire its workspace only at provider return.
            if (initial !== generation)
                return;
            const show = (name === AUTHORING ? authoring : mapping)?.(agent);
            if (show)
                return () => { if ((name === MAPPING || initial === generation) && session === agent.session)
                    show(); };
        };
        return observation;
    }
    // Direct /name invocations never dispatch the skill tool. Pair the real
    // provider read inside this waterfall with its exact new, committed message.
    const direct = new WeakMap();
    const invocation = (m, read) => {
        const source = m.source;
        return source.kind === 'skill-invocation' && source.name === read.name && source.form === 'instructions'
            && m.content.length === 1 && m.content[0]?.type === 'text' && m.content[0].text === read.rendered;
    };
    if (authoring || mapping)
        disposers.push(ctx.on('agent/pre-step', async ({ agent, messages, signal }, next) => {
            direct.delete(agent.session);
            const names = invokedSkillNames(messages ?? []).filter(name => name === AUTHORING || name === MAPPING);
            if (!names.length)
                return next();
            const { session } = agent;
            const observation = observeGuide(agent, generation, names.includes(MAPPING));
            observation.direct = new Map(names.map(name => [name, undefined]));
            const decision = await lookup.run(observation, next);
            if (decision.kind === 'enter' && !signal.aborted) {
                const proofs = new Map();
                for (const read of observation.direct.values()) {
                    if (!read?.shown)
                        continue;
                    const message = decision.messages.find(m => invocation(m, read) && !messages.includes(m));
                    if (message)
                        proofs.set(message.id, { read, signal });
                }
                if (proofs.size)
                    direct.set(session, proofs);
            }
            return decision;
        }, { prepend: true }));
    disposers.push(ctx.on('tools/execute', async (exec, next) => {
        const { agent, signal, callId, rootCallId } = exec;
        if (!agent || exec.name !== 'skill' || exec.toolStep?.agent !== agent)
            return next();
        const call = calls.get(agent.session)?.get(rootCallId);
        if (!call || call.ptc !== !!exec.parent)
            return next();
        const initial = generation;
        const name = exec.arguments?.name;
        const observation = name === AUTHORING || name === MAPPING ? observeGuide(agent, initial, name === MAPPING) : { agent };
        const outcome = await lookup.run(observation, next);
        if (outcome.isError || signal.aborted || observation.ambiguous)
            return outcome;
        try {
            if (!eligible(exec))
                return outcome;
            // The native filesystem reader is not ours. Its local directory and
            // canonical result must agree with the registry's complete catalog.
            const value = outcome.value;
            if (!observation.read && value?.provider === 'filesystem' && typeof value.content === 'string') {
                const directory = ctx.get('workingDirectory');
                if (!directory || directory.host(agent.session))
                    return outcome;
                const cwd = await directory.ensure(agent, signal);
                const catalog = await ctx.skills.snapshot({ scope: agent, cwd, signal });
                const summary = catalog.skills.find(s => s.name === value.name);
                if (!catalog.complete || !summary?.invocation.modelInvocable || summary.provider !== value.provider
                    || !isDeepStrictEqual(summary.resourceBase, value.resourceBase))
                    return outcome;
                if (initial !== generation)
                    return outcome;
                const def = { ...summary, content: value.content };
                lookup.run(observation, () => observeSkillRead(agent, def, filesystemOrigin(def)));
            }
            const read = observation.read;
            if (read && read.name === exec.arguments?.name
                && read.name === value?.name && read.body === value.content && !signal.aborted) {
                if (value.provider === 'filesystem') {
                    if (initial !== generation)
                        return outcome;
                    read.key += ':' + generation;
                }
                call.reads.set(callId, read);
            }
        }
        catch { /* Optional evidence cannot change a tool outcome. */ }
        return outcome;
    }));
    disposers.push(ctx.on('tools/result', (exec, result) => {
        if (!exec.agent || result.isError)
            return;
        const call = calls.get(exec.agent.session)?.get(exec.rootCallId);
        if (!call)
            return;
        const { content } = result;
        if (exec.name === 'skill') {
            const read = call.reads.get(exec.callId);
            if (!read)
                return;
            const value = result.value;
            if (value?.name !== read.name || value.content !== read.body
                || content.length !== 1 || content[0]?.type !== 'text' || content[0].text !== read.rendered) {
                call.reads.delete(exec.callId);
                return;
            }
            if (!call.ptc)
                call.output = { content, spans: [spanOf(read, 0, 0, read.rendered)] };
        }
        else if (exec.name === 'run_code' && !exec.parent && call.ptc && call.confirmed.length) {
            const value = result.value;
            if (!value?.outputTruncated)
                call.output = { content, spans: inspections(value?.logs, content, call.confirmed) };
        }
    }));
    function remember(session, event, spans) {
        if (!spans.length)
            return;
        let index = indexes.get(session);
        if (index?.mount !== mount) {
            index = { mount, evidence: new WeakMap() };
            indexes.set(session, index);
        }
        if (event.surfaceOp === 'append')
            (index.fresh ??= new WeakSet()).add(event.data.message);
        index.evidence.set(event.data.message, { seq: event.seq, data: event.data, spans });
    }
    disposers.push(ctx.on('session/event', (session, event) => {
        if (event.type === 'step/end' || event.type === 'turn/end') {
            calls.delete(session);
            direct.delete(session);
            return;
        }
        if (event.type === 'user/message' && event.surfaceOp === 'append') {
            // Session.append snapshots its input. The issued id, source and exact
            // rendering must all survive on this Session before the next step.
            const proofs = direct.get(session), proof = proofs?.get(event.data.id);
            if (proof) {
                proofs.delete(event.data.id);
                if (!proof.signal.aborted && invocation(event.data, proof.read))
                    proof.read.shown?.();
            }
        }
        // Even when reconciliation was skipped, a request freezes the prior tail.
        if (event.type === 'request/header' || event.type === 'assistant/message') {
            const index = indexes.get(session);
            if (index)
                delete index.fresh;
        }
        else if (event.type === 'tool/call') {
            const { name, callId } = event.data;
            if (name !== 'skill' && name !== 'run_code')
                return;
            const open = calls.get(session) ?? new Map();
            open.set(callId, { ptc: name === 'run_code', reads: new Map(), confirmed: [] });
            calls.set(session, open);
        }
        else if (event.type === 'tool/ptc-dispatch') {
            const { rootCallId, parentCallId, subCallId, name, content, isError } = event.data;
            const call = calls.get(session)?.get(rootCallId);
            const read = call?.reads.get(subCallId);
            if (call?.ptc && read && !isError && name === 'skill' && rootCallId === parentCallId
                && content.length === 1 && content[0]?.type === 'text' && content[0].text === read.rendered)
                call.confirmed.push(read);
        }
        else if (event.type === 'tool/result' && event.surfaceOp === 'append') {
            const message = event.data.message;
            const call = calls.get(session)?.get(message.toolCallId);
            const output = call?.output;
            calls.get(session)?.delete(message.toolCallId);
            if (output && !message.isError && message.source.callId === message.toolCallId
                && isDeepStrictEqual(message.content, output.content)) {
                remember(session, event, output.spans);
                // A successful nested call alone is not a read by the model. Only the
                // committed root output with a verified, complete body can enable edits.
                for (const read of call.reads.values()) {
                    if (read.shown && output.spans.some(span => span.key === read.key))
                        read.shown();
                }
            }
        }
    }));
    return (session, blocks = []) => {
        const index = indexes.get(session);
        if (!index?.fresh || index.mount !== mount)
            return;
        const { evidence, fresh } = index;
        delete index.fresh;
        const messages = session.deriveMessages();
        const expected = new Map(blocks.filter(b => b.skill).map(b => [b.key, b]));
        const seen = new Set();
        // A prior full result can justify a new omission, never the reverse.
        // Ordinary reads do not replace the managed block or its use witness.
        for (const message of messages) {
            if (message.role === 'tool' && !fresh.has(message)) {
                for (const span of evidence.get(message)?.spans ?? [])
                    seen.add(span.key);
            }
            if (!expected.size)
                continue;
            const snapshot = message.role === 'user' && skillUseSnapshot(message);
            if (snapshot && expected.get(snapshot.key)?.text === snapshot.text) {
                const key = keyOf(snapshot);
                seen.add(key);
                seen.add(key + ':' + generation);
            }
        }
        const writes = [];
        const retained = new Map();
        for (let i = messages.length - 1; i >= 0; i--) {
            const message = messages[i];
            if (message.role !== 'tool' || !fresh.has(message))
                continue;
            const item = evidence.get(message);
            if (!item)
                continue;
            const change = shorten(message, item.spans, seen);
            if (!change)
                continue;
            const { seq, data } = item;
            const price = ctx.get('tokenMeter')?.estimateMessage(message);
            if (price !== undefined)
                writes.push(['compaction/prune', { shadowedRange: { start: seq, end: seq },
                        shadowedSeqs: [seq], shadowedTokenCount: price }]);
            writes.push(['tool/result', { ...data, message: change.message },
                { surfaceOp: { op: 'replace', startSeq: seq, endSeq: seq }, sourceEventSeqs: [seq] }]);
            retained.set(message.id, change.kept);
        }
        if (writes.length)
            for (const event of session.append(writes)) {
                if (event.type === 'tool/result')
                    remember(session, event, retained.get(event.data.message.id) ?? []);
            }
    };
}
