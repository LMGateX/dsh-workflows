import { symbols } from '@deepseek-ai/cordis';
import { scopeOf, scopeParentOf } from '@deepseek-ai/dsh-scope';
export const bundle = '@lmgatex/dsh-workflows';
export const native = '@deepseek-ai/dsh-tool-skill';
export const selector = bundle + '/skill';
export const presets = ['standard', 'ptc', 'cordis'];
export const active = 2; // Cordis 4.2.1 FiberState.ACTIVE is a const enum.
export const elections = new WeakMap();
export const mounted = new WeakMap();
// The Agent may have joined an earlier revision than the standing preset.
export function isWorkflowLoader(ctx) {
    return isWorkflowScope(scopeOf(ctx));
}
export function isWorkflowScope(key) {
    const parent = key && scopeParentOf(key);
    const reader = parent && mounted.get(parent);
    return reader?.current === 'workflows' && reader.fiber.state === active;
}
function bridge(ctx) {
    try {
        const entry = ctx.loader.resolve('include:workflows-loader');
        if (entry.options.name === bundle + '/bridge' && entry.fiber?.state === active)
            return entry;
    }
    catch { /* Profile has no bridge row. */ }
}
async function observe(registry, id, election) {
    try {
        const lease = await registry.acquireScope(id);
        try {
            const preset = (await registry.compositionInventory()).find(row => row.id === id);
            if (!preset || preset.broken)
                return { current: 'unknown', reason: 'unverified' };
            const rows = preset.rows.filter(row => row.enabled === true && [selector, native].includes(row.moduleName));
            if (!rows.length)
                return { current: 'absent', reason: election?.reasons.get(id) ?? 'not-configured' };
            const [row] = rows;
            if (rows.length !== 1 || row?.fiberState !== active)
                return { current: 'unknown', reason: 'unverified' };
            if (row.moduleName === native) {
                const reason = election?.reasons.get(id) ?? (election?.startup ? 'not-adopted' : undefined);
                return reason ? { current: 'native', reason } : { current: 'native' };
            }
            const reader = mounted.get(lease.key);
            if (reader?.fiber.state === active)
                return reader.current === 'workflows'
                    ? { current: 'workflows' } : { current: 'native', reason: 'fallback' };
        }
        finally {
            await lease[Symbol.asyncDispose]();
        }
    }
    catch { /* Do not infer activation from a saved setting. */ }
    return { current: 'unknown', reason: 'unverified' };
}
export async function readLoaderState(ctx) {
    const election = elections.get(ctx[symbols.root]);
    const startup = election?.startup ?? null;
    const config = bridge(ctx)?.fiber?.effectiveConfig;
    const next = config?.next.get() ?? null;
    const registry = ctx.get('agentPresets');
    const observations = await Promise.all(presets.map(async (id) => [id, registry
            ? await observe(registry, id, election) : { current: 'unknown', reason: 'unverified' }]));
    return { startup, next, pending: next === null || startup === null ? null : next !== startup,
        presets: Object.fromEntries(observations) };
}
export async function saveLoaderState(ctx, next) {
    const entry = bridge(ctx);
    const editor = ctx.get('configEditor');
    if (!entry || !editor || typeof next !== 'boolean' || ctx.get('profileContext')?.name !== 'web') {
        throw new Error('Skill loader configuration unavailable');
    }
    await editor.edit(entry, current => ({ ...current, next }));
    const state = await readLoaderState(ctx);
    if (state.next !== next)
        throw new Error('Skill loader configuration unconfirmed');
    return state;
}
