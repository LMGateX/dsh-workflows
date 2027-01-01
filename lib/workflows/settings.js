import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SUPERPOWERS_ID } from './types.js';
export const AUTHORING = 'workflow-authoring';
export const MAPPING = 'workflows-mapping';
export const mappingSource = Object.freeze({ id: MAPPING, name: MAPPING,
    path: fileURLToPath(new URL('../../examples/workflows-mapping/', import.meta.url)), hideCompanions: true });
// Not a selectable library entry: no binding, publication or user source ID is reserved.
export const authoringSource = Object.freeze({ id: AUTHORING, name: AUTHORING,
    path: fileURLToPath(new URL('../../examples/workflow-authoring/', import.meta.url)), hideCompanions: true });
export function authoringConflicts(sources, binding, native = false) {
    const ids = sources.filter(source => source.skills.some(skill => skill.name === AUTHORING)).map(source => source.id);
    if (native || binding.winners[AUTHORING] === '@host')
        ids.push('@host');
    return ids;
}
const superpowers = Object.freeze({ id: SUPERPOWERS_ID, name: 'Superpowers',
    path: fileURLToPath(new URL('../../bilingual/superpowers/', import.meta.url)), hideCompanions: true });
export function selection(settings, binding) {
    const { primary, local, extras } = binding;
    if (primary === null)
        return [];
    const ids = [primary, ...extras];
    if (new Set(ids).size !== ids.length)
        throw new Error('Duplicate workflow selection');
    const families = new Set();
    return ids.map((id) => {
        if (id === 'matt')
            return id;
        const source = id === 'local' ? local : settings.library.sources.find(item => item.id === id);
        // A pre-existing user source keeps its identity across upgrade.
        if (!source && id === SUPERPOWERS_ID)
            return superpowers;
        if (!source)
            throw new Error(`Missing workflow source: ${id}`);
        if (source.versioned) {
            const family = resolve(source.path);
            if (families.has(family))
                throw new Error('Select only one release per workflow family');
            families.add(family);
        }
        return id === 'local' ? { ...source, id } : source;
    });
}
export function describe({ skills, ...details }) {
    return { ...details, skills: skills.map(({ name, description }) => ({ name, description })) };
}
// Do not pick a winner by traversal order. A saved exclusion also applies after a refresh.
export function compose(sources, binding) {
    const byName = new Map();
    for (const source of sources)
        for (const { name } of source.skills) {
            const ids = byName.get(name) ?? [];
            ids.push(source.id);
            byName.set(name, ids);
        }
    const conflicts = Object.create(null);
    const skills = sources.flatMap(source => source.skills.flatMap(skill => {
        const ids = byName.get(skill.name);
        const winner = Object.hasOwn(binding.winners, skill.name) ? binding.winners[skill.name] : undefined;
        if (winner === '@host')
            return [];
        if (ids.length > 1) {
            conflicts[skill.name] = ids;
            if (winner !== source.id)
                return [];
        }
        return [{ ...skill, source: source.id }];
    }));
    const errors = Object.entries(conflicts).flatMap(([name, ids]) => {
        const id = binding.winners[name];
        return id === '@host' || (id && ids.includes(id)) ? [] : [`Unresolved Skill conflict: ${name}`];
    });
    return { skills, conflicts, errors };
}
