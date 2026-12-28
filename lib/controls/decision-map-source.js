import { isAlias, isMap, isScalar, parseDocument, visit } from 'yaml';
import { digest, MAX_SOURCE_BYTES } from './delivery-map-source.js';
import { boundedArray, capacity, id, invalid, record } from './validation.js';
const names = ['id', 'questionRevision', 'addressee', 'question', 'context', 'impact', 'options', 'key', 'label',
    'recommendation', 'events', 'kind', 'ref', 'target', 'answer', 'remaining', 'sourceRef', 'selectedOptionKey', 'history',
    'challenge', 'personalConfirmation'];
function field(key) {
    const value = id(key, 'field');
    if (!/^[\p{L}_][\p{L}\p{N}_-]{0,63}$/u.test(value) || ['__proto__', 'constructor', 'prototype'].includes(value))
        invalid('invalid decision field');
    return value;
}
const memberKeys = ['schema', 'revision', 'createdAt', 'intake', 'topics', 'relatesTo', 'dependsOn', 'supersedes'];
function parseCollection(input) {
    const raw = record(input, 'decision collection', ['id', 'branch', 'layout', 'prefix', 'extension']);
    const { layout = 'monthly', prefix = 'DEC', extension = 'yaml' } = raw;
    const branch = id(raw.branch, 'collection branch');
    if (branch === 'HEAD' || branch === '@' || branch.startsWith('-') || branch.includes('..') || branch.includes('@{')
        || /[ ~^:?*\[\\]/u.test(branch) || branch.endsWith('.')
        || branch.split('/').some(part => !part || part.startsWith('.') || part.endsWith('.lock')))
        invalid('invalid collection branch');
    if (layout !== 'monthly' && layout !== 'flat' || extension !== 'yaml' && extension !== 'yml'
        || typeof prefix !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{0,31}$/u.test(prefix))
        invalid('invalid collection layout');
    return { id: id(raw.id, 'collection id'), branch, layout, prefix, extension };
}
export function parseMapping(input) {
    const raw = record(input, 'decision mapping', ['workflowId', 'source', 'section', 'rows', 'revision', 'fields', 'collection']);
    const collection = raw.collection === undefined ? undefined : parseCollection(raw.collection);
    const source = id(raw.source, 'source'), parts = source.split('/');
    const worktree = parts[0] === '.agents' && parts[1] === 'worktrees' && parts.length >= 4;
    const documentPath = /\.(?:md|ya?ml)$/u.test(source);
    if (parts.length > 24 || (collection ? documentPath : !documentPath)
        || parts.slice(worktree ? 2 : 0).some(p => !/^[\p{L}\p{N}_-][\p{L}\p{N}_.-]*$/u.test(p)))
        invalid('expected a workspace-relative decision source');
    const overrides = record(raw.fields === undefined ? {} : raw.fields, 'decision fields', names);
    const fields = Object.fromEntries(names.map(k => [k, field(overrides[k] === undefined ? k : overrides[k])]));
    const rows = field(raw.rows === undefined ? 'decisions' : raw.rows), revision = field(raw.revision === undefined ? 'revision' : raw.revision);
    if (rows === revision || new Set(Object.values(fields)).size !== names.length)
        invalid('ambiguous decision selectors');
    if (collection && (raw.section !== undefined || rows !== 'decisions' || revision !== 'revision'
        || Object.values(fields).some(name => memberKeys.includes(name) || name === 'at' || name === 'recommendationReason'))) {
        invalid('invalid collection selectors');
    }
    return { source, workflowId: id(raw.workflowId, 'workflowId'), rows, revision, fields,
        ...(collection ? { collection } : {}),
        ...(raw.section === undefined ? {} : { section: id(raw.section, 'section') }) };
}
function bodyOf(text, section) {
    if (Buffer.byteLength(text) > MAX_SOURCE_BYTES)
        invalid('decision source too large');
    const lines = text.replaceAll('\r\n', '\n').split('\n');
    if (section !== undefined) {
        const heading = '## ' + section;
        if (lines.filter(l => l.trimEnd() === heading).length !== 1)
            invalid('expected one decision section');
        lines.splice(0, lines.findIndex(l => l.trimEnd() === heading) + 1);
        const next = lines.findIndex(l => /^#{1,2}\s/u.test(l));
        if (next >= 0)
            lines.splice(next);
    }
    const body = lines.join('\n').trim();
    if (section === undefined && !body.includes('```'))
        return body;
    const match = /^```(?:yaml|yml|json)\n([\s\S]+)\n```$/u.exec(body);
    if (!match || match[1].includes('```'))
        invalid('expected a single fenced decision document');
    return match[1];
}
function parseBody(body, member = false) {
    try {
        if (member && /^\uFEFF?%/mu.test(body))
            invalid('YAML directives are not supported');
        const yaml = parseDocument(body, { schema: 'core', uniqueKeys: false, prettyErrors: false, logLevel: 'error', stringKeys: true });
        if (yaml.errors.length || yaml.warnings.length)
            invalid('invalid YAML');
        let budget = 30000;
        visit(yaml, (_, node, path) => {
            if (--budget < 0 || path.length > 24 || isAlias(node) || node && typeof node === 'object' && ('tag' in node && node.tag || 'anchor' in node && node.anchor))
                invalid('unsupported YAML structure');
            // Only schema and revision counters can be numeric in a member. Reject coercions such as 1.0 or 1e1.
            if (member && isScalar(node) && typeof node.value === 'number' && !/^[1-9]\d*$/u.test(node.source ?? ''))
                invalid('expected positive decimal integer');
            if (isMap(node)) {
                // Check once in linear time before toJS can collapse duplicate keys.
                const seen = new Set();
                for (const pair of node.items) {
                    if (!isScalar(pair.key))
                        invalid('expected a literal key');
                    const key = field(pair.key.value);
                    if (seen.has(key) || seen.size >= 64)
                        invalid('duplicate or excessive decision keys');
                    seen.add(key);
                }
            }
        });
        return record(yaml.toJS({ maxAliasCount: 0 }), 'decision document');
    }
    catch {
        return invalid('invalid or excessive decision YAML');
    }
}
function text(value) {
    if (typeof value !== 'string' || !value.trim() || value.length > 4096 || /[\u0000-\u0008\u000b-\u001f\u007f]/u.test(value))
        invalid('expected bounded decision text');
    return value;
}
function project(raw, mapping, evidence = new Set()) {
    const { fields: f, workflowId, source } = mapping;
    const decisionId = id(raw[f.id], 'decisionId'), revision = capacity(raw[f.questionRevision], 'questionRevision');
    if (raw[f.addressee] !== 'user')
        invalid('expected user question');
    const options = boundedArray(raw[f.options] === undefined ? [] : raw[f.options], 'options', 32).map(value => {
        const option = record(value, 'option', [f.key, f.label]);
        return { key: id(option[f.key], 'option key'), label: text(option[f.label]) };
    });
    const keys = new Set(options.map(x => x.key));
    const recommendation = raw[f.recommendation] === undefined ? undefined : id(raw[f.recommendation], 'recommendation');
    if (keys.size !== options.length || recommendation !== undefined && !keys.has(recommendation))
        invalid('invalid decision options');
    const reason = mapping.collection && raw.recommendationReason !== undefined ? text(raw.recommendationReason) : undefined;
    const context = [raw[f.context] === undefined ? undefined : text(raw[f.context]), reason].filter(Boolean).join('\n\n');
    const face = { question: text(raw[f.question]), addressee: { kind: 'user' }, options,
        ...(context ? { context } : {}),
        ...(raw[f.impact] === undefined ? {} : { impact: text(raw[f.impact]) }),
        ...(recommendation === undefined ? {} : { recommendation }) };
    const events = boundedArray(raw[f.events], 'decision events', 128);
    const timestamp = mapping.collection ? ['at'] : [];
    const first = record(events[0], 'proposal', [f.kind, f.ref, f.challenge, ...timestamp]);
    if (mapping.collection)
        utc(first.at);
    if (first[f.kind] !== 'proposed')
        invalid('missing proposal');
    let ref = id(first[f.ref], 'proposal ref');
    const challenge = first[f.challenge] === undefined ? undefined : id(first[f.challenge], 'challenge');
    const personalConfirmation = raw[f.personalConfirmation];
    if (challenge !== undefined && !/^[a-f0-9]{32}$/u.test(challenge) || personalConfirmation !== undefined && typeof personalConfirmation !== 'boolean')
        invalid('invalid proposal metadata');
    const refs = new Set([ref]);
    let value = { ...face, status: 'proposed', pending: true };
    for (const item of events.slice(1)) {
        const event = record(item, 'event'), kind = event[f.kind];
        if (mapping.collection)
            utc(event.at);
        const position = id(event[f.sourceRef], 'sourceRef');
        if (event[f.target] !== ref || evidence.has(position))
            invalid('duplicate or unrelated evidence');
        evidence.add(position);
        const common = [f.kind, f.target, f.sourceRef, ...timestamp];
        if (kind === 'reopened') {
            record(item, 'reopen', [...common, f.ref]);
            ref = id(event[f.ref], 'reopened ref');
            if (value.pending || refs.has(ref))
                invalid('expected a closed decision and fresh ref');
            refs.add(ref);
            value = { ...face, status: kind, pending: true };
            continue;
        }
        if (!value.pending)
            invalid('already closed decision');
        if (kind === 'withdrawn') {
            record(item, 'withdrawal', common);
            value = { ...face, status: kind, pending: false };
            continue;
        }
        if (kind !== 'resolved' && kind !== 'partial')
            invalid('unknown decision event');
        record(item, 'answer', [...common, f.answer, kind === 'resolved' ? f.selectedOptionKey : f.remaining]);
        const selected = event[f.selectedOptionKey] === undefined ? undefined : id(event[f.selectedOptionKey], 'selected option');
        if (selected !== undefined && !keys.has(selected))
            invalid('unknown selected option');
        value = { ...face, status: kind, pending: kind === 'partial', result: { answer: text(event[f.answer]), source: { kind: 'document', position },
                ...(selected === undefined ? {} : { selectedOptionKey: selected }), ...(kind === 'partial' ? { excluded: text(event[f.remaining]) } : {}) } };
    }
    const proposal = { ref, hash: digest(JSON.stringify([decisionId, revision, face, ref, challenge, personalConfirmation])) };
    return { workflowId, source, decisionId, revision, proposal, value,
        episode: digest(JSON.stringify(mapping.collection ? [mapping.collection.id, decisionId, revision, ref]
            : [source, mapping.section, decisionId, revision, ref])),
        ...(challenge === undefined ? {} : { challenge }), ...(personalConfirmation === undefined ? {} : { personalConfirmation }),
        recommendedEligible: revision === 1 && events.length === 1 && !!recommendation && !!challenge && !personalConfirmation };
}
function canonical(value) {
    if (Array.isArray(value))
        return value.map(canonical);
    if (!value || typeof value !== 'object')
        return value;
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a === b ? 0 : 1).map(([k, v]) => [k, canonical(v)]));
}
function projectHistory(raw, mapping, key, old, member) {
    const f = mapping.fields;
    const history = boundedArray(raw[f.history] === undefined ? [] : raw[f.history], 'history', 64);
    delete raw[f.history];
    const refs = new Set();
    const evidence = member ? new Set() : undefined;
    let version = 0, hash = key, length = 0;
    let diverged = old !== undefined;
    // The event stream and the intake list can grow independently. Check each at its old length.
    const proof = (size) => member ? digest(JSON.stringify([hash, member.createdAt, member.intake.slice(0, size)])) : hash;
    const chain = [...history, raw].map(entry => {
        const fields = record(entry, 'question version', [f.id, f.questionRevision, f.question, f.context, f.impact, f.options,
            f.recommendation, f.personalConfirmation, f.addressee, f.events, ...(member ? ['recommendationReason'] : [])]);
        const row = project(fields, mapping, evidence);
        if (row.decisionId !== raw[f.id] || (member ? row.revision !== version + 1 : row.revision <= version))
            invalid('inconsistent question history');
        version = row.revision;
        const events = fields[f.events];
        delete fields[f.events];
        for (const part of [fields, ...events]) {
            if (part[f.ref] !== undefined) {
                const ref = id(part[f.ref], 'reference');
                if (refs.has(ref))
                    invalid('reused proposal ref');
                refs.add(ref);
            }
            hash = digest(hash + JSON.stringify(canonical(part)));
            if (++length === old?.length && key === old.key && (!member || old.intakeLength !== undefined && old.intakeLength <= member.intake.length)
                && proof(old.intakeLength ?? 0) === old.hash)
                diverged = false;
        }
        return row;
    });
    const mark = member ? { key, length, hash: proof(member.intake.length), intakeLength: member.intake.length } : { key, hash, length };
    return { row: chain.at(-1), mark, diverged };
}
// Field aliases on a member are independent of the legacy selectors. Look for
// a dated member ID and a complete first proposal, not isolated metadata values.
function isMemberEnvelope(doc, rows, mapping, text) {
    // Only an unwrapped YAML member with a matching file identity can be mistaken for its
    // own history. Existing Markdown sections and unrelated list metadata are not members.
    if (mapping.section !== undefined || text.trimStart().startsWith('```'))
        return false;
    const name = mapping.source.split('/').at(-1);
    if (!/[.]ya?ml$/u.test(name))
        return false;
    const expected = name.slice(0, name.lastIndexOf('.'));
    const { revision, createdAt } = doc;
    if (doc.schema !== 1 || typeof revision !== 'number' || !Number.isSafeInteger(revision) || !isUtc(createdAt))
        return false;
    const hasProposal = (value) => Array.isArray(value) && isUtc(value[0]?.at)
        && Object.keys(value[0]).length >= 3 && Object.values(value[0]).includes('proposed');
    // Empty history and links have no row to inspect. Populated history always
    // has a timestamped proposal of its own; a legacy list need not.
    if (rows.length && !Object.values(record(rows[0], 'decision')).some(hasProposal))
        return false;
    const date = createdAt.slice(0, 10).replaceAll('-', '');
    const fields = Object.entries(doc).filter(([k]) => !memberKeys.includes(k) && k !== 'recommendationReason').map(([, v]) => v);
    const strings = fields.filter((v) => typeof v === 'string' && !!v.trim());
    // ID, question and addressee must occupy three distinct fields.
    return strings.length >= 3 && strings.includes('user') && fields.some(hasProposal)
        && strings.some(v => v === expected && /^[A-Za-z][A-Za-z0-9_-]{0,31}-(\d{8})-(?!0000)\d{4}$/u.exec(v)?.[1] === date)
        && fields.some(v => typeof v === 'number' && Number.isSafeInteger(v) && v > 0 && v <= revision);
}
export function extractDecisions(text, mapping, previous) {
    if (mapping.collection)
        invalid('expected single decision mapping');
    const body = bodyOf(text, mapping.section), doc = parseBody(body), f = mapping.fields;
    const revision = capacity(doc[mapping.revision], 'document revision');
    const entries = boundedArray(doc[mapping.rows], 'decisions', 256);
    if (isMemberEnvelope(doc, entries, mapping, text))
        invalid('expected a collection mapping for a decision member');
    const unseen = new Map(previous.map(m => [m.key, m])), marks = [];
    const rows = entries.map(item => {
        const raw = record(item, 'decision'), key = digest(id(raw[f.id], 'decision id'));
        const { row, mark, diverged } = projectHistory(raw, mapping, key, unseen.get(key));
        if (!diverged)
            unseen.delete(key);
        marks.push(mark);
        return row;
    });
    if (new Set(rows.map(row => row.decisionId)).size !== rows.length)
        invalid('duplicate decision id');
    return { revision, hash: digest(body), rows, marks, diverged: unseen.size !== 0 };
}
export function validateDecisionLinks(items) {
    const byId = new Map(items.map(item => [item.id, item]));
    if (byId.size !== items.length)
        invalid('duplicate decision id');
    const owners = new Set();
    for (const item of items)
        for (const ref of item.intake) {
            if (owners.has(ref))
                invalid('duplicate intake');
            owners.add(ref);
        }
    // Peel each graph independently without recursing down arbitrarily deep dependency chains.
    for (const kind of ['dependsOn', 'supersedes']) {
        const incoming = new Map();
        for (const item of items)
            for (const target of item[kind]) {
                if (!byId.has(target))
                    invalid('missing ' + kind + ' target');
                incoming.set(target, (incoming.get(target) ?? 0) + 1);
            }
        const queue = items.filter(item => !incoming.has(item.id));
        for (const item of queue)
            for (const target of item[kind]) {
                const count = incoming.get(target) - 1;
                incoming.set(target, count);
                if (!count)
                    queue.push(byId.get(target));
            }
        if (queue.length !== items.length)
            invalid('cycle in ' + kind);
    }
}
function isUtc(value) {
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/u.test(value) && !value.startsWith('0000')
        && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value.replace('Z', '.000Z');
}
function utc(value) {
    if (!isUtc(value))
        invalid('expected UTC second');
    return value;
}
function list(doc, name) {
    return boundedArray(doc[name] === undefined ? [] : doc[name], name, 256);
}
function identities(doc, name) {
    const values = list(doc, name).map(value => id(value, name));
    if (new Set(values).size !== values.length)
        invalid('duplicate decision link');
    return values;
}
export function extractDecisionMember(text, mapping, relativePath, previous) {
    const { collection, fields: f } = mapping;
    if (!collection || Buffer.byteLength(text) > MAX_SOURCE_BYTES)
        invalid('invalid decision member input');
    const doc = parseBody(text, true);
    if (doc.schema !== 1)
        invalid('expected decision schema 1');
    const documentRevision = capacity(doc.revision, 'document revision'), createdAt = utc(doc.createdAt);
    const decisionId = id(doc[f.id], 'decision id'), date = createdAt.slice(0, 10).replaceAll('-', '');
    const month = collection.layout === 'monthly' ? createdAt.slice(0, 7) + '/' : '';
    const serial = decisionId.slice(-4);
    if (!/^\d{4}$/u.test(serial) || serial === '0000' || decisionId !== `${collection.prefix}-${date}-${serial}`
        || relativePath !== `${month}${decisionId}.${collection.extension}`)
        invalid('decision member identity mismatch');
    const intake = list(doc, 'intake').map(value => {
        const entry = record(value, 'intake', [f.ref, f.sourceRef]);
        return { ref: id(entry[f.ref], 'intake ref'), sourceRef: id(entry[f.sourceRef], 'intake source') };
    });
    const links = { id: decisionId, intake: intake.map(i => i.ref), dependsOn: identities(doc, 'dependsOn'), supersedes: identities(doc, 'supersedes') };
    if (new Set(links.intake).size !== intake.length)
        invalid('duplicate intake');
    identities(doc, 'topics');
    identities(doc, 'relatesTo');
    for (const name of memberKeys)
        delete doc[name];
    const { row, mark, diverged } = projectHistory(doc, mapping, digest(decisionId), previous, { createdAt, intake });
    if (documentRevision < row.revision)
        invalid('question revision exceeds file revision');
    return { links, diverged, mark, row: { ...row, source: `${mapping.source}/${relativePath}`, documentRevision, documentHash: digest(text) } };
}
