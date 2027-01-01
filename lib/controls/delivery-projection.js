import { boundedArray, id, invalid, record, revision } from './validation.js';
export const simple = (x, name) => {
    const key = id(x, name);
    if (!/^[A-Za-z_][A-Za-z0-9_-]{0,63}$/u.test(key) || ['__proto__', 'constructor', 'prototype'].includes(key))
        invalid('invalid delivery field name');
    return key;
};
export const segment = (x) => {
    const key = id(x, 'delivery identity');
    if (key.length > 96 || !/^[\p{L}\p{N}_][\p{L}\p{N}_.-]*$/u.test(key))
        invalid('invalid delivery identity');
    return key;
};
const required = ['batch', 'groups', 'items', 'publication', 'sequence', 'node', 'stage', 'id'];
const optional = ['target', 'title', 'owner', 'reason'];
const names = ['idle', 'inProgress', 'completed', 'transfer', 'hold', 'lift', 'label', 'ignore'];
function field(value) {
    const parts = id(value, 'projection selector').split('.');
    if (parts.length > 8)
        invalid('projection selector too deep');
    return parts.map(part => simple(part, 'projection field')).join('.');
}
export function parseProjection(value) {
    const raw = record(value, 'projection', [...required, ...optional, 'states']);
    const input = record(raw.states, 'projection.states', names);
    const termsFor = (key) => boundedArray(input[key] === undefined ? [] : input[key], key, 48).map(segment);
    const states = Object.fromEntries(names.map(key => [key, termsFor(key)]));
    const terms = Object.values(states).flat();
    if (!terms.length || new Set(terms).size !== terms.length)
        invalid('projection states must be nonempty and disjoint');
    if (states.lift.length && (!states.hold.length || !raw.target))
        invalid('projection lift requires hold and target');
    const keys = [...required, ...optional.filter(key => raw[key] !== undefined)];
    const fields = Object.fromEntries(keys.map(key => [key, field(raw[key])]));
    // Selectors share a namespace only within the same level of the document.
    distinct([fields.batch, fields.groups]);
    distinct([fields.publication, fields.items]);
    distinct([fields.sequence, fields.node, fields.stage, fields.id, ...optional.flatMap(key => fields[key] ?? [])]);
    return { ...fields, states };
}
function distinct(paths) {
    if (paths.some((path, i) => paths.some((other, j) => i !== j && (path === other || path.startsWith(other + '.')))))
        invalid('overlapping projection fields');
}
function get(row, path) {
    // Collection entries are already validated records with no inherited fields.
    const [first, ...nested] = path.split('.');
    let value = row[first];
    for (const key of nested) {
        if (value === undefined)
            return undefined;
        value = record(value, 'projection field')[key];
    }
    return value;
}
export function displayValue(value) {
    if (value === undefined || value === null)
        return null;
    if (typeof value !== 'string' || value.length > 512 || /[\u0000-\u001f\u007f]/u.test(value))
        invalid('invalid display value');
    return value;
}
function text(row, path) {
    return displayValue(path && get(row, path));
}
function ordered(value, path, wire) {
    const entries = boundedArray(value, 'projection stream', 4096).map(item => {
        const data = record(item, 'projection entry');
        return { data, order: revision(get(data, path), 'projection order') };
    });
    // Prescribed wire order must already be valid; sorting would hide violations.
    if (wire)
        return wire === 'descending' ? entries.reverse() : entries;
    return entries.sort((a, b) => a.order - b.order);
}
export function projectDelivery(doc, batch, rule, wire) {
    if (get(doc, rule.batch) !== batch)
        invalid('delivery batch mismatch');
    const groups = ordered(get(doc, rule.groups), rule.publication, wire && (wire.newestFirst ? 'descending' : 'ascending'));
    const nodes = new Map();
    const actions = new Map(names.flatMap(key => rule.states[key].map(term => [term, key])));
    const seen = new Set();
    for (const [index, { data, order: publication }] of groups.entries()) {
        if (publication !== index + 1)
            invalid(`expected publication ${index + 1}`);
        const items = ordered(get(data, rule.items), rule.sequence, wire && 'ascending');
        if (!items.length)
            invalid(`empty publication ${publication}`);
        for (const { data: item, order } of items) {
            if (order !== seen.size + 1)
                invalid(`expected sequence ${seen.size + 1} in publication ${publication}`);
            const node = segment(get(item, rule.node)), stage = segment(get(item, rule.stage));
            const action = actions.get(stage);
            const ref = id(get(item, rule.id), 'event reference');
            if (wire && ref !== wire.idPrefix + order)
                invalid(`invalid event reference at sequence ${order}`);
            if (seen.has(ref))
                invalid(`duplicate event reference at sequence ${order}`);
            seen.add(ref);
            const row = nodes.get(node) ?? { node, stage: null, last: stage, title: null, owner: null,
                status: 'reference', holds: new Map() };
            row.last = stage;
            if (action === 'label')
                row.title = text(item, rule.title);
            else if (action === 'hold')
                row.holds.set(ref, { stage, reason: text(item, rule.reason) || '—' });
            else if (action === 'lift') {
                const target = id(get(item, rule.target), 'pause reference');
                if (!row.holds.delete(target))
                    invalid(`unknown pause at sequence ${order}`);
            }
            else if (action === 'idle' || action === 'inProgress' || action === 'completed' || action === 'transfer') {
                if (action !== 'transfer') {
                    row.status = action;
                    row.stage = stage;
                }
                row.owner = text(item, rule.owner) ?? row.owner;
            }
            else if (action !== 'ignore')
                invalid(`unknown projection event at sequence ${order}`);
            if (row.status === 'completed' && row.holds.size)
                invalid(`completion conflicts with a pause at sequence ${order}`);
            nodes.set(node, row);
            if (nodes.size > 512)
                invalid('too many projection nodes');
        }
    }
    const progress = { completed: 0, inProgress: 0, blocked: 0 };
    const rows = Array.from(nodes.values(), ({ node, stage, last, title, owner, status: base, holds }) => {
        const status = holds.size ? 'blocked' : base;
        if (status !== 'reference' && status !== 'idle')
            progress[status]++;
        const reason = [...holds].map(([ref, hold]) => `[${ref}] ${hold.reason}`).join(' · ') || null;
        return { node, title, owner, stage: stage ?? holds.values().next().value?.stage ?? last, status, reason };
    });
    return { rows, progress: rows.some(row => row.status === 'reference') ? null : progress, revision: groups.length };
}
