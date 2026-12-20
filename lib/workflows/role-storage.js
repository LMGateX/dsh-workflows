import { resolvePolicy } from '../controls/policy.js';
import { ControlsError, capacity, freeze, id, increment, invalid, record } from '../controls/validation.js';
import { createDomainVersionedStorage, immutableDocumentParser, versionedStorageProof, versionedTableProof } from '../controls/versioned-storage.js';
import { ownerToken } from './cache.js';
const digest = (value) => {
    if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value))
        invalid('invalid role digest');
    return value;
};
export function skillName(value) {
    if (typeof value !== 'string' || value.length > 64 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value))
        invalid('invalid role Skill');
    return value;
}
export const parseRoleDocument = immutableDocumentParser((value) => {
    const doc = record(value, 'role selection', ['revision', 'selected', 'invalidated']);
    const revision = capacity(doc.revision, 'role revision');
    if (doc.invalidated !== undefined) {
        if (doc.invalidated !== true || doc.selected !== undefined)
            invalid('invalid role state');
        return freeze({ revision, invalidated: true });
    }
    if (doc.selected === undefined)
        return freeze({ revision });
    const row = record(doc.selected, 'role reference', ['workspace', 'source', 'version', 'skill']);
    return freeze({ revision, selected: { workspace: id(row.workspace, 'workspace'), source: digest(row.source),
            version: digest(row.version), skill: skillName(row.skill) } });
});
export function hasDisabledSkills(policy) {
    return policy.defaults.skills?.enabled === false || Object.values(policy.workspaceOverrides).some(p => p.skills?.enabled === false);
}
export function restoresSkills(before, after) {
    if (!hasDisabledSkills(before))
        return false;
    if (before.defaults.skills?.enabled === false && after.defaults.skills?.enabled !== false)
        return true;
    const workspaces = new Set([...Object.keys(before.workspaceOverrides), ...Object.keys(after.workspaceOverrides)]);
    for (const workspace of workspaces) {
        if (!resolvePolicy(before, workspace, true).skillsEnabled && resolvePolicy(after, workspace, true).skillsEnabled)
            return true;
    }
    return false;
}
export function selectionKey(agent, workspace) {
    // The workflow owner may be shared; a session (including a fork) never is.
    return ownerToken(JSON.stringify([workspace, agent.id, agent.session.header.createdAt]));
}
export function conflict() { throw new ControlsError('revision-conflict', 'Selection changed; read current before writing.'); }
export class PersonalStore {
    table;
    parse;
    initial;
    writing = new Set();
    constructor(table, parse, initial) {
        this.table = table;
        this.parse = parse;
        this.initial = initial;
    }
    async read(key) {
        const storage = createDomainVersionedStorage(this.table, key, this.parse);
        const proof = versionedStorageProof(storage);
        const raw = await storage.read();
        const value = raw === undefined ? this.initial : this.parse(raw);
        const current = () => typeof proof === 'number' && versionedStorageProof(storage) === proof;
        if (!current())
            conflict();
        const writing = this.writing;
        const parse = this.parse;
        return { value, current, async write(change) {
                if (!current())
                    conflict();
                const next = parse({ ...change, revision: increment(value.revision) });
                const commit = storage.compareAndSwap(value.revision, next);
                writing.add(commit);
                let wrote;
                try {
                    wrote = await commit;
                }
                catch {
                    throw new ControlsError('storage-uncertain', 'Selection write was not acknowledged.');
                }
                finally {
                    writing.delete(commit);
                }
                if (!wrote)
                    conflict();
                return next;
            } };
    }
    settled() {
        return !this.writing.size && versionedTableProof(this.table, '', true) !== null;
    }
    // Administrative revocation touches sidecar references only, not sessions,
    // delegated state, Skill files, or any cross-session query exposed as a tool.
    async revoke(disabled) {
        // Admission has already been withdrawn. Include any previous writes whose
        // durability was still pending when the policy changed.
        await Promise.all(this.writing);
        // A rejected first put may be durable even if the domain still enumerates
        // an empty in-memory table. Null means poisoned; undefined means this fresh
        // handle has never had a CAS adapter (and cannot have lost a write).
        if (versionedTableProof(this.table, '', true) === null) {
            throw new ControlsError('storage-uncertain', 'Cannot certify selection cleanup until storage reopens.');
        }
        for (const [key, row] of this.table.entries()) {
            if (!this.retire(row, disabled))
                continue;
            const saved = await this.read(key);
            const change = this.retire(saved.value, disabled);
            if (change)
                await saved.write(change);
        }
    }
}
export class RoleStore extends PersonalStore {
    constructor(table) { super(table, parseRoleDocument, { revision: 0 }); }
    hasContext(key) {
        const row = this.table.get(key);
        return !!row?.selected || !!row?.invalidated;
    }
    retire(row, disabled) {
        if (row.selected && disabled(row.selected.workspace))
            return { invalidated: true };
        return undefined;
    }
}
