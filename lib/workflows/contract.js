import { boolean, boundedArray, id, invalid, record, revision } from '../controls/validation.js';
import { isVersion } from './versions.js';
import { operations } from './types.js';
// Shared with the browser codec; the host rechecks paths for its own platform.
function absolute(path) { return /^(?:\/|[A-Za-z]:[\\/]|\\\\)/.test(path); }
function path(value, field) {
    if (typeof value !== 'string' || !value.trim() || value.length > 4096 || value.includes('\0'))
        invalid('invalid ' + field);
    return value;
}
function source(value) {
    const row = record(value, 'source', ['id', 'name', 'path', 'branch', 'subdir', 'hideCompanions', 'versioned']);
    if (row.versioned !== undefined && (row.versioned !== true || row.branch !== undefined ||
        !isVersion(row.subdir) || !absolute(path(row.path, 'source.path'))))
        invalid('invalid versioned workflow source');
    return { id: id(row.id, 'source.id'), name: id(row.name, 'source.name'), path: path(row.path, 'source.path'),
        ...(row.versioned ? { versioned: true } : {}),
        ...(row.hideCompanions === undefined ? {} : { hideCompanions: boolean(row.hideCompanions, 'source.hideCompanions') }),
        ...(row.branch === undefined ? {} : { branch: path(row.branch, 'source.branch') }),
        ...(row.subdir === undefined ? {} : { subdir: path(row.subdir, 'source.subdir') }) };
}
export function parseBinding(value) {
    const row = record(value, 'binding', ['primary', 'local', 'extras', 'winners']);
    const primary = row.primary === null ? null : id(row.primary, 'primary');
    const extras = boundedArray(row.extras, 'extras', 256).map(item => id(item, 'extra'));
    if (primary === null && extras.length)
        invalid('disabled workflow cannot have extras');
    if (new Set(extras).size !== extras.length || primary !== null && extras.includes(primary))
        invalid('duplicate workflow selection');
    if (primary === 'local' && row.local === undefined)
        invalid('missing local source');
    const local = row.local === undefined ? undefined : source(row.local);
    if (local?.versioned)
        invalid('versioned sources belong in the library');
    const winners = Object.fromEntries(Object.entries(record(row.winners, 'winners')).map(([key, winner]) => [id(key, 'skill'), id(winner, 'winner')]));
    return { primary, extras, winners, ...(local ? { local } : {}) };
}
export function parseLibrary(value) {
    const row = record(value, 'library', ['sources', 'fallback']);
    const sources = boundedArray(row.sources, 'sources', 1024).map(source);
    const ids = new Set(['matt', 'local', '@host', '__proto__', 'constructor', 'prototype']);
    const releases = new Set();
    for (const item of sources) {
        if (ids.has(item.id))
            invalid('reserved or duplicate source id: ' + item.id);
        ids.add(item.id);
        if (item.versioned) {
            const key = JSON.stringify([item.path, item.subdir]);
            if (releases.has(key))
                invalid('duplicate workflow release');
            releases.add(key);
        }
    }
    return { sources, fallback: parseBinding(row.fallback) };
}
export function parseSettings(value) {
    const row = record(value, 'settings', ['library', 'binding']);
    return { library: parseLibrary(row.library), binding: row.binding === null ? null : parseBinding(row.binding) };
}
export function parseWorkflowRequest(value) {
    const row = record(value, 'workflow request', ['workspaceId', 'sessionId', 'action', 'source', 'settings', 'revision', 'scope', 'operation', 'sourceId', 'editId', 'takeoverToken', 'enabled']);
    const { action, scope } = row;
    if (action === 'discover') {
        record(row, 'discover request', ['action', 'workspaceId', 'sessionId', 'source']);
        const parent = source(record(row.source, 'release parent', ['id', 'name', 'path']));
        if (!absolute(parent.path))
            invalid('expected an absolute release directory');
        return { action, source: parent, workspaceId: id(row.workspaceId, 'workspaceId'),
            ...(row.sessionId === undefined ? {} : { sessionId: id(row.sessionId, 'sessionId') }) };
    }
    if (action === 'authoring') {
        record(row, 'authoring request', ['action', 'workspaceId', 'sessionId', 'revision', 'enabled']);
        return { action, workspaceId: id(row.workspaceId, 'workspaceId'), revision: revision(row.revision, 'revision'),
            enabled: boolean(row.enabled, 'enabled'), ...(row.sessionId === undefined ? {} : { sessionId: id(row.sessionId, 'sessionId') }) };
    }
    if (row.enabled !== undefined)
        invalid('unexpected authoring flag');
    if (action === 'publication') {
        if (row.revision === undefined || row.settings !== undefined || row.source !== undefined || scope !== undefined || !operations.includes(row.operation))
            invalid('invalid publication request');
        if (row.operation === 'takeover' && (!row.sessionId || !row.takeoverToken))
            invalid('takeover requires confirmation and a session');
        if (row.takeoverToken !== undefined && row.operation !== 'takeover' && row.operation !== 'hold')
            invalid('unexpected takeover token');
        return { action, operation: row.operation, sourceId: id(row.sourceId, 'sourceId'), workspaceId: id(row.workspaceId, 'workspaceId'),
            revision: revision(row.revision, 'revision'),
            ...(row.takeoverToken === undefined ? {} : { takeoverToken: id(row.takeoverToken, 'takeoverToken') }),
            ...(row.sessionId === undefined ? {} : { sessionId: id(row.sessionId, 'sessionId') }),
            ...(row.editId === undefined ? {} : { editId: id(row.editId, 'editId') }) };
    }
    if (row.takeoverToken !== undefined || row.operation !== undefined || row.sourceId !== undefined || row.editId !== undefined)
        invalid('unexpected publication fields');
    if (scope !== undefined && scope !== 'global' && scope !== 'library' && scope !== 'workspace')
        invalid('invalid workflow scope');
    if (row.source !== undefined && action !== 'preview')
        invalid('only preview accepts a source');
    if (action !== 'read' && action !== 'save' && action !== 'preview' && action !== 'switch' && action !== 'refresh')
        invalid('invalid workflow action');
    if (action === 'switch' && row.sessionId === undefined)
        invalid('switch requires sessionId');
    if (action === 'save' && (row.settings === undefined || row.revision === undefined))
        invalid('save requires settings and revision');
    if (action === 'preview' && row.source === undefined && row.settings === undefined)
        invalid('preview requires source or settings');
    return { action, ...(scope === undefined ? {} : { scope }), workspaceId: id(row.workspaceId, 'workspaceId'),
        ...(row.sessionId === undefined ? {} : { sessionId: id(row.sessionId, 'sessionId') }),
        ...(row.source === undefined ? {} : { source: source(row.source) }),
        ...(row.settings === undefined ? {} : { settings: parseSettings(row.settings) }),
        ...(row.revision === undefined ? {} : { revision: revision(row.revision, 'revision') }) };
}
