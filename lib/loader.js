// Adapted from @deepseek-ai/dsh-tool-skill 0.3.0-rc.4 (MIT). See THIRD_PARTY_NOTICES.md.
import { isDeepStrictEqual } from 'node:util';
import z from '@deepseek-ai/schemastery';
import { defineTool, projectToolSchema, ToolArgsError, validateJsonSchemaValue, valueSchemaSpecToJsonSchema } from '@deepseek-ai/dsh-tools';
import { createUserMessage } from '@deepseek-ai/dsh-llm';
import { declaredBindings, ordinarySkillSdk } from './silent-ptc-sdk.js';
import { loaderBinding, loaderMode, persist, persistentAllowed, pinnedReader, projectedBinding, projectedManagement, registerLoader, registerReader } from './loader-access.js';
import { filesystemOrigin, observeSkillRead } from './workflows/skill-results.js';
import { requiredMethods } from './workflows/use-storage.js';
import { invokedSkillNames, requiresPersistent, withCatalog } from './loader-catalog.js';
import { isUserInvocable, isSkillName, isModelInvocable, renderSkillContent, SkillError } from '@deepseek-ai/dsh-skill';
export const name = 'workflows-skill-loader';
export const inject = ['agents', 'tools', 'skills', 'workingDirectory'];
const DEFAULT_CATALOG_DESCRIPTION_MAX_LENGTH = 500;
/** Validate and default the model-facing skill catalog configuration. */
export const Config = z.object({
    catalogDescriptionMaxLength: z.number().default(DEFAULT_CATALOG_DESCRIPTION_MAX_LENGTH),
    excludedSkills: z.array(z.string()).default([]),
});
const ordinarySchema = {
    type: 'object',
    additionalProperties: false,
    properties: {
        name: { type: 'string', required: true },
        provider: { type: 'string', required: true },
        resourceBase: {
            oneOf: [
                {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                        kind: { type: 'string', required: true, const: 'directory' },
                        path: { type: 'string', required: true },
                        host: { type: 'string' },
                    },
                },
                {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                        kind: { type: 'string', required: true, const: 'url' },
                        url: { type: 'string', required: true },
                    },
                },
                {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                        kind: { type: 'string', required: true, const: 'opaque' },
                        description: { type: 'string', required: true },
                    },
                },
            ],
        },
        content: { type: 'string', required: true },
    },
};
const receiptSchema = {
    type: 'object', additionalProperties: false,
    properties: {
        status: { type: 'string', enum: ['selected', 'reused'], required: true },
        operationId: { type: 'string', required: true },
        appliedRevision: { type: 'integer', required: true },
        revision: { type: 'integer', required: true },
        current: { type: 'string', enum: ['active', 'ended', 'invalidated'], required: true },
        use: { type: 'object', additionalProperties: false, required: true, properties: {
                skill: { type: 'string', required: true },
                useId: { type: 'string', required: true },
                version: { type: 'string', required: true },
                releaseVersion: { type: 'string' },
            } },
        cause: { type: 'string' },
        warning: { type: 'string' },
        body: { type: 'object', additionalProperties: false, properties: {
                scope: { type: 'string', const: 'this_request', required: true },
                state: { type: 'string', enum: ['verified', 'incomplete', 'unknown'], required: true },
                reason: { type: 'string', enum: ['not-provided', 'not-visible', 'capacity', 'unavailable'] },
                hint: { type: 'string', required: true },
            } },
    },
};
const receipt = valueSchemaSpecToJsonSchema(receiptSchema);
const skillName = { type: 'string', required: true, description: 'The exact Skill name from the current catalog.' };
export function apply(ctx, config = {}) {
    const catalogDescriptionMaxLength = config.catalogDescriptionMaxLength ?? DEFAULT_CATALOG_DESCRIPTION_MAX_LENGTH;
    assertPositiveInteger('catalogDescriptionMaxLength', catalogDescriptionMaxLength, 3);
    const excludedSkills = new Set(config.excludedSkills);
    for (const name of excludedSkills) {
        if (!isSkillName(name))
            throw new RangeError(`invalid excluded skill name "${name}"`);
    }
    const lookupFor = async (agent, signal) => {
        // Resolve the per-session switch policy once, before any asynchronous read.
        const policy = ctx.get('execHostPolicy');
        const canSwitch = policy?.canSwitchHosts(agent.session);
        const aliases = policy && canSwitch ? { localAlias: policy.localAlias } : {};
        const directories = ctx.workingDirectory;
        const host = directories.host(agent.session);
        return host === undefined
            ? { cwd: await directories.ensure(agent, signal), signal, scope: agent, ...aliases }
            : { cwd: host.cwd, host: host.id, hostIsOnlyMachine: canSwitch === false, signal, scope: agent, ...aliases };
    };
    // While the model cannot switch hosts, the execution host a lookup names is the agent's only machine: a skill
    // qualifies when its resources are in a directory on that host or at a URL, or when it has no resource base.
    const usable = (lookup, skill) => {
        if (lookup.host === undefined || lookup.hostIsOnlyMachine !== true)
            return true;
        const base = skill.resourceBase;
        return base === undefined || base.kind === 'url' || (base.kind === 'directory' && base.host === lookup.host);
    };
    // A base directory names its host only while the model can switch hosts; one without a host is on this machine.
    const located = (base, lookup) => {
        if (base === undefined)
            return {};
        if (base.kind !== 'directory')
            return { resourceBase: { ...base } };
        if (lookup.localAlias === undefined)
            return { resourceBase: { kind: 'directory', path: base.path } };
        return { resourceBase: { kind: 'directory', path: base.path, host: base.host ?? lookup.localAlias } };
    };
    // Registry.get can finish after a different provider has won the name.
    let generation = 0;
    ctx.on('skills/change', () => { generation++; });
    const ordinary = async (args, exec, enforce = false) => {
        if (!isSkillName(args.name))
            throw new ToolArgsError([`invalid skill name "${args.name}"`]);
        const lookup = exec.agent === undefined ? { signal: exec.signal } : await lookupFor(exec.agent, exec.signal);
        const summary = (await ctx.skills.list(lookup)).find(skill => skill.name === args.name && usable(lookup, skill));
        if (!summary || excludedSkills.has(args.name)) {
            throw new SkillError(`skill "${args.name}" is unknown or no longer available`, 'SKILL_NOT_FOUND');
        }
        if (!isModelInvocable(summary)) {
            throw new SkillError(`skill "${args.name}" is not available for model invocation`, 'SKILL_NOT_MODEL_INVOCABLE');
        }
        if (requiresPersistent(summary.description) && enforce) {
            throw new ToolArgsError(['Requires mode="persistent"']);
        }
        const observed = generation;
        const skill = await ctx.skills.get(args.name, lookup);
        if (observed !== generation)
            throw new Error('The Skill catalog changed during loading. Check the current catalog.');
        // Optional summary fields may first appear on load. Pin everything that
        // discovery advertised and check the actual execution host in either case.
        if (!skill || !usable(lookup, skill) || skill.name !== summary.name || skill.provider !== summary.provider
            || skill.source !== summary.source || skill.description !== summary.description
            || (summary.path !== undefined && skill.path !== summary.path)
            || (summary.whenToUse !== undefined && skill.whenToUse !== summary.whenToUse)
            || (summary.resourceBase !== undefined && !isDeepStrictEqual(skill.resourceBase, summary.resourceBase))
            || !isDeepStrictEqual(skill.invocation, summary.invocation)) {
            throw new SkillError(`skill "${args.name}" is unknown or no longer available`, 'SKILL_NOT_FOUND');
        }
        if (!isModelInvocable(skill)) {
            throw new SkillError(`skill "${args.name}" is not available for model invocation`, 'SKILL_NOT_MODEL_INVOCABLE');
        }
        if (skill.provider === 'filesystem' && skill.invocation !== summary.invocation && skill.resourceBase !== summary.resourceBase)
            observeSkillRead(exec.agent, skill, filesystemOrigin(skill));
        return {
            name: skill.name,
            provider: skill.provider,
            ...located(skill.resourceBase, lookup),
            content: skill.content,
        };
    };
    const reader = loaderBinding(defineTool({
        name: 'skill',
        host: 'independent',
        description: 'Load the full instructions for a skill. Call it before acting on a task that names or clearly matches a skill in the session skill catalog.',
        parameters: { name: skillName },
        output: { schema: ordinarySchema, render: (_, value) => [{ type: 'text', text: renderSkillContent(value) }] },
        async execute(args, exec) {
            if (Object.keys(args).some(field => field !== 'name'))
                throw new ToolArgsError(['expected only name']);
            return ordinary(args, exec, !!exec.agent && loaderMode(ctx, exec.agent, reader, enhanced) !== 'ordinary');
        },
        presentCall(args) {
            return { card: 'generic', title: `Load skill ${args.name}`, kind: 'read', rawInput: args.name };
        },
    }));
    // Keep an ordinary-only projection attached to its exact PTC step.
    const restricted = new WeakMap();
    const enhanced = loaderBinding(defineTool({
        name: 'skill', host: 'independent',
        description: 'Load a Skill by its exact catalog name. [mode=persistent] requires mode="persistent". Otherwise choose mode="normal" for one read or mode="persistent" for continued use. Receipts do not reprint bodies. Check anywhere in this request’s managed Workflows blocks, not just the latest Changes.',
        parameters: {
            name: skillName,
            mode: { type: 'string', enum: ['normal', 'persistent'], description: 'Defaults to normal for unmarked Skills.' },
            required: { type: 'array', items: { type: 'string' },
                description: 'Persistent only. Declare 1–32 distinct Skill names needed for this use. Does not load or authorize them.' },
        },
        output: {
            schema: { oneOf: [ordinarySchema, receiptSchema] },
            render: (_, value) => [{ type: 'text', text: 'content' in value ? renderSkillContent(value) : JSON.stringify(value) }],
        },
        async execute(args, exec) {
            if (Object.keys(args).some(key => !['name', 'mode', 'required'].includes(key)) || !isSkillName(args.name)) {
                throw new ToolArgsError(['expected an exact Skill name, optional mode and optional required set']);
            }
            if (!persistentAllowed(ctx, exec.agent))
                throw new Error('Skill permissions changed. Check the current catalog.');
            if (exec.agent && exec.toolStep && restricted.get(exec.agent) === exec.toolStep) {
                if (args.mode !== undefined || args.required !== undefined)
                    throw new ToolArgsError(['expected only name']);
                return ordinary(args, exec, loaderMode(ctx, exec.agent, reader, enhanced) !== 'ordinary');
            }
            if (args.mode !== 'persistent') {
                if (args.required !== undefined)
                    throw new ToolArgsError(['required is only for persistent loads']);
                return ordinary(args, exec, true);
            }
            if (excludedSkills.has(args.name))
                throw new SkillError(`skill "${args.name}" is unknown or no longer available`, 'SKILL_NOT_FOUND');
            if (args.required !== undefined) {
                try {
                    requiredMethods(args.required);
                }
                catch {
                    throw new ToolArgsError(['required must contain 1–32 distinct valid Skill names (4096 characters total)']);
                }
            }
            // The management tool owns lookup, authorization and the write. Its result must
            // match the receipt branch specifically, never the ordinary body branch.
            const value = await persist(ctx, exec, args.name, args.required);
            if (validateJsonSchemaValue(receipt, value, 'value').length) {
                throw new Error('Receipt unavailable. List current uses before retrying.');
            }
            return value;
        },
        presentCall(args) {
            return args.mode === 'persistent'
                ? { card: 'generic', title: `Keep skill ${args.name}`, kind: 'edit', rawInput: args.name }
                : { card: 'generic', title: `Load skill ${args.name}`, kind: 'read', rawInput: args.name };
        },
    }));
    // ToolStep admission compares definition identity. Keep each definition stable
    // across lookups and let a policy transition invalidate the old declaration.
    ctx.effect(() => registerLoader(ctx, enhanced));
    ctx.effect(() => registerReader(ctx, reader));
    const select = (scope) => persistentAllowed(ctx, scope) && !pinnedReader(ctx, scope, reader) ? enhanced : reader;
    ctx.tools.include({ get: (name, scope) => name === 'skill' ? select(scope) : undefined, getAll: scope => [select(scope)] });
    ctx.on('system-prompt/assemble', async (_, { agent, toolStep }, next) => {
        const prompt = await next();
        if (!agent || toolStep?.agent !== agent || !toolStep.declarations.some(t => t.name === 'run_code'))
            return prompt;
        if (!projectedBinding(toolStep, enhanced))
            return prompt;
        restricted.delete(agent);
        const sdk = prompt.sections.find(s => s.name === 'tools:sdk' && !s.retire);
        const names = sdk && declaredBindings(sdk.text);
        if (!sdk || !names?.has('skill'))
            return prompt;
        const shadowed = names.has('workflows_skill_use') && projectedManagement(ctx, toolStep) === false;
        if (names.has('workflows_skill_use') && !shadowed)
            return prompt;
        const { renderToolsSdk } = await import('@deepseek-ai/dsh-tool-registry-ptc');
        const render = (tool) => renderToolsSdk([{ ...projectToolSchema(tool, false), output: tool.output.schema }]);
        const text = ordinarySkillSdk(sdk.text, render(enhanced), render(reader), shadowed);
        if (text === sdk.text)
            return prompt;
        restricted.set(agent, toolStep);
        return { ...prompt, sections: prompt.sections.map(s => s === sdk ? { ...s, text } : s) };
    }, { prepend: true });
    // Register the direct invocation outside the catalog listener so the body is last.
    ctx.on('agent/pre-step', async ({ agent, messages, signal }, next) => {
        const decision = await next();
        if (decision.kind === 'reject')
            return decision;
        const names = invokedSkillNames(messages).filter(name => !excludedSkills.has(name));
        if (names.length === 0)
            return decision;
        signal.throwIfAborted();
        const lookup = await lookupFor(agent, signal);
        const injections = [];
        for (const name of names) {
            const skill = await ctx.skills.get(name, lookup);
            signal.throwIfAborted();
            // Unknown names and user-disabled skills stay plain prose: the
            // gesture was never a claim this boundary recognizes. The check sits
            // on the loaded definition — the single lookup that produces what is
            // actually injected.
            if (skill === undefined || !isUserInvocable(skill) || !usable(lookup, skill))
                continue;
            const source = { kind: 'skill-invocation', name, form: 'instructions' };
            injections.push(createUserMessage({
                content: [{ type: 'text', text: renderSkillContent({ ...skill, ...located(skill.resourceBase, lookup) }) }],
                source,
            }));
        }
        if (injections.length === 0)
            return decision;
        return { ...decision, messages: [...decision.messages, ...injections] };
    });
    ctx.on('agent/pre-step', async ({ agent, signal }, next) => {
        const decision = await next();
        if (decision.kind === 'reject')
            return decision;
        signal.throwIfAborted();
        const lookup = await lookupFor(agent, signal);
        const snapshot = await ctx.skills.snapshot(lookup);
        signal.throwIfAborted();
        const skills = snapshot.skills.filter(skill => isModelInvocable(skill) && !excludedSkills.has(skill.name) && usable(lookup, skill));
        const mode = loaderMode(ctx, agent, reader, enhanced, signal);
        const offered = mode === 'missing' ? [] : mode === 'pending' ? skills.filter(s => !requiresPersistent(s.description)) : skills;
        // A reader-only step can still have a complete ordinary catalog when no
        // method needed to be withheld. This does not grant persistent access.
        return withCatalog(agent, decision, offered, !snapshot.complete || offered.length !== skills.length || mode === 'missing', catalogDescriptionMaxLength, mode === 'enhanced' && !restricted.has(agent));
    });
}
function assertPositiveInteger(name, value, minimum = 1) {
    if (!Number.isInteger(value) || value < minimum) {
        throw new Error(`tool-skill: ${name} must be an integer greater than or equal to ${minimum}`);
    }
}
