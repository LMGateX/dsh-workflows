// Historical DSH 0.2.3-alpha.2 `tools:sdk` projection only. The Host must
// identify the structured section before calling this helper.
const currentTools = new Set(['workflows_inbox', 'workflows_mapping', 'workflows_recommendation', 'workflows_run_receipts']);
const collaborationTools = new Set([
    ...currentTools,
    'workflows_assign', 'workflows_audit', 'workflows_controls', 'workflows_delegate',
    'workflows_history', 'workflows_record',
    'workflows_team', 'workflows_responsibility',
    // Strip retired names from historical SDKs too. This is not a registration list.
    'workflows_role', 'workflows_window', 'workflows_resource', 'workflows_worktree', 'workflows_decision',
]);
/** Match only names owned by this bundle's verified collaboration surface. */
export function isCollaborationToolName(name) { return collaborationTools.has(name); }
const heading = '## Writing code for run_code\n\n';
const prelude = [
    '', '', '```ts',
    'type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue }', '',
    'declare class Image { private constructor(); readonly attachmentId: string; readonly path: string; readonly width: number; readonly height: number; }', '',
    'declare function inspect(...values: unknown[]): void;', '', 'interface ToolArgsMap {',
].join('\n');
const separator = '}\n\ninterface ToolOutputMap {';
const suffix = [
    '}', '', 'type ToolName = keyof ToolOutputMap', '',
    'declare class ToolCallError extends Error {', '  readonly name: "ToolCallError";', '  readonly toolName: ToolName;', '}', '',
    'declare const tools: {', '  [K in ToolName]: (args: ToolArgsMap[K]) => Promise<ToolOutputMap[K]>;', '}', '```',
].join('\n');
const identifier = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
// Keep comments and quoted literals opaque, including braces, escapes and
// raw U+2028/U+2029 in JSON.stringify's output. Single quotes, line comments
// and template literals are only used by the unsupported-format detector.
const lexicalToken = /\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\r\n]*|"(?:[^"\\\r\n]|\\[\s\S])*"|'(?:[^'\\\r\n]|\\[\s\S])*'|`(?:[^`\\]|\\[\s\S])*`|=>|[A-Za-z_$][A-Za-z0-9_$]*|\S/g;
function lex(text) {
    return Array.from(text.matchAll(lexicalToken), ({ 0: token, index }) => ({ text: token, start: index, end: index + token.length }));
}
function keyOf(token) {
    if (identifier.test(token))
        return token;
    if (token[0] === '"') {
        try {
            return JSON.parse(token);
        }
        catch {
            return undefined;
        }
    }
    if (token[0] === "'" && identifier.test(token.slice(1, -1)))
        return token.slice(1, -1);
    return undefined;
}
const closers = new Map([['{', '}'], ['[', ']'], ['(', ')'], ['<', '>']]);
const closingTokens = new Set(closers.values());
const oneLineDoc = /^\/\*\* [^\r\n]* \*\/$/;
// The pinned renderer puts a declaration terminator outside all type
// delimiters. Consume it before looking for another map member; indentation
// alone could mistake an object-valued tool's nested property for a tool.
function typeEnd(tokens, from) {
    const expected = [];
    for (let i = from; i < tokens.length; i++) {
        const { text } = tokens[i];
        const close = closers.get(text);
        if (close)
            expected.push(close);
        else if (closingTokens.has(text)) {
            if (expected.pop() !== text)
                return undefined;
        }
        else if (text === ';' && expected.length === 0) {
            return i === from ? undefined : i;
        }
        else if (text[0] === '/') {
            if (expected.at(-1) !== '}' || !oneLineDoc.test(text))
                return undefined;
        }
        else if (text === '=>' || text[0] === "'" || text[0] === '`' || (text[0] === '"' && keyOf(text) === undefined))
            return undefined;
    }
    return undefined;
}
function parseMap(body, hasToolDocs) {
    if (body === '')
        return [];
    const tokens = lex(body), members = [];
    let at = 0, cursor = 0;
    while (at < tokens.length) {
        let token = tokens[at];
        if (body.slice(cursor, token.start) !== '\n  ')
            return undefined;
        if (hasToolDocs && oneLineDoc.test(token.text)) {
            const doc = token;
            token = tokens[++at];
            if (!token || body.slice(doc.end, token.start) !== '\n  ')
                return undefined;
        }
        const key = keyOf(token.text);
        if (key === undefined || (identifier.test(key) ? key : JSON.stringify(key)) !== token.text)
            return undefined;
        if (members.length && members.at(-1).key >= key)
            return undefined;
        const colon = tokens[++at], startType = tokens[++at];
        if (colon?.text !== ':' || colon.start !== token.end || startType?.start !== colon.end + 1 || body[colon.end] !== ' ')
            return undefined;
        const terminator = typeEnd(tokens, at);
        if (terminator === undefined)
            return undefined;
        const end = tokens[terminator].end;
        members.push({ key, start: cursor, end });
        cursor = end;
        at = terminator + 1;
    }
    return members.length && body.slice(cursor) === '\n' ? members : undefined;
}
function keepMembers(body, members, removed) {
    const kept = members.filter(member => !removed.has(member.key));
    return kept.length ? kept.map(({ start, end }) => body.slice(start, end)).join('') + '\n' : '';
}
// 0.4 renders an ordered sequence of complete per-tool declarations rather
// than two maps. Keep the map reader below for retained rc.4 history.
const shared = prelude.slice(0, prelude.indexOf('interface ToolArgsMap')) + [
    'declare class ToolCallError extends Error {', '  readonly name: "ToolCallError";',
    '  readonly toolName: string;', '}',
].join('\n');
const sectionStart = '\n\nAvailable `run_code` tool `';
function sdkSections(text) {
    if (!text.startsWith(heading))
        return;
    const before = text.indexOf(shared);
    if (before < 0)
        return;
    // alpha.2 hoists titled output unions into the shared TypeScript fence.
    // They are not tool declarations. Keep them byte-for-byte on projection.
    const start = before + shared.length;
    const end = text.indexOf('\n```', start);
    if (end < 0)
        return;
    const aliases = new Set();
    const [leadingAlias, ...blocksOfTypes] = text.slice(start, end).split('\n\n');
    if (leadingAlias)
        return;
    for (const block of blocksOfTypes) {
        const match = /^type (Sdk[a-zA-Z_$][\w$]*) = ([\s\S]+)$/.exec(block);
        if (!match || aliases.has(match[1]))
            return;
        const tokens = lex(match[2] + ';');
        if (typeEnd(tokens, 0) !== tokens.length - 1 || tokens.some(token => token.text === '='))
            return;
        aliases.add(match[1]);
    }
    const prefix = text.slice(0, end + '\n```'.length);
    const sections = new Map();
    let previous;
    const [leading, ...blocks] = text.slice(prefix.length).split(sectionStart);
    if (leading)
        return;
    for (const block of blocks) {
        const lines = block.split('\n');
        const fence = lines[1] === '' ? 3 : 1;
        if (lines[fence] !== '```ts' || lines.at(-1) !== '```' || (fence === 3 && !lines[2]))
            return;
        const signature = lines.slice(fence + 1, -1).join('\n');
        const binding = /^tools(?:\.([a-zA-Z_$][\w$]*)|\[("(?:[^"\\]|\\.)*")\]): \(args: /.exec(signature);
        if (!binding || !signature.endsWith('>'))
            return;
        const name = binding[1] ?? keyOf(binding[2]);
        if (name === undefined || (previous !== undefined && previous >= name) ||
            (binding[2] && (identifier.test(name) || JSON.stringify(name) !== binding[2])))
            return;
        const title = name.replace(/\s+/g, ' ').trim().replaceAll('`', '\\`');
        if (lines[0] !== title + '`:')
            return;
        const types = signature.slice(binding[0].length, -1);
        const separator = ') => Promise<';
        // A literal or JSDoc field may itself contain the signature delimiter.
        const arrow = lex(types).find(token => token.text === '=>')?.start;
        if (arrow === undefined || arrow < 3 || !types.startsWith(separator, arrow - 2))
            return;
        for (const type of [types.slice(0, arrow - 2), types.slice(arrow - 2 + separator.length)]) {
            const tokens = lex(type + ';');
            if (typeEnd(tokens, 0) !== tokens.length - 1)
                return;
        }
        sections.set(name, sectionStart + block);
        previous = name;
    }
    return { prefix, sections };
}
function sdkMaps(text) {
    if (!text.startsWith(heading) || !text.endsWith(suffix))
        return undefined;
    const before = text.indexOf(prelude);
    if (before < 0)
        return undefined;
    const argsStart = before + prelude.length;
    const argsEnd = text.indexOf(separator, argsStart);
    if (argsEnd < 0)
        return undefined;
    const outputStart = argsEnd + separator.length, outputEnd = text.length - suffix.length;
    if (outputStart > outputEnd)
        return undefined;
    const argsBody = text.slice(argsStart, argsEnd), outputBody = text.slice(outputStart, outputEnd);
    const args = parseMap(argsBody, true), output = parseMap(outputBody, false);
    if (!args || !output || args.length !== output.length || args.some((member, i) => member.key !== output[i].key))
        return undefined;
    return { args, output, argsBody, outputBody, argsStart };
}
/** Exact, emitted SDK section only. Never use untrusted chat or a name substring. */
export function declaredBindings(text) {
    const current = sdkSections(text);
    if (current)
        return new Set(current.sections.keys());
    const maps = sdkMaps(text);
    return maps && new Set(maps.args.map(member => member.key));
}
// rc.4 fixes PTC bindings before the presentation waterfall. Project only a
// proven pair rendered from our two actual definitions, never a namesake,
// prose mention, partial map or unsupported SDK. This cannot authorize calls.
export function ordinarySkillSdk(text, enhanced, reader, shadowedManager = false) {
    const current = sdkSections(text);
    if (current) {
        const from = sdkSections(enhanced)?.sections, to = sdkSections(reader)?.sections;
        if ((!shadowedManager && current.sections.has('workflows_skill_use')) || from?.size !== 1 || to?.size !== 1
            || !from.has('skill') || !to.has('skill') || current.sections.get('skill') !== from.get('skill'))
            return text;
        current.sections.set('skill', to.get('skill'));
        return current.prefix + [...current.sections.values()].join('');
    }
    const live = sdkMaps(text), from = sdkMaps(enhanced), to = sdkMaps(reader);
    if (!live || !from || !to || !shadowedManager && live.args.some(m => m.key === 'workflows_skill_use'))
        return text;
    const index = live.args.findIndex(m => m.key === 'skill');
    if (index < 0 || [from, to].some(map => map.args.length !== 1 || map.args[0]?.key !== 'skill'))
        return text;
    function narrow(body, member, expected, replacement) {
        if (body.slice(member.start, member.end) !== expected.slice(0, -1))
            return;
        return body.slice(0, member.start) + replacement.slice(0, -1) + body.slice(member.end);
    }
    const args = narrow(live.argsBody, live.args[index], from.argsBody, to.argsBody);
    const output = narrow(live.outputBody, live.output[index], from.outputBody, to.outputBody);
    return args && output ? text.slice(0, live.argsStart) + args + separator + output + suffix : text;
}
function canonicalProjection(text, scope) {
    const current = sdkSections(text);
    if (current) {
        const removed = withdrawn(current.sections.keys(), scope);
        if (!removed.size)
            return text;
        for (const name of removed)
            current.sections.delete(name);
        return current.prefix + [...current.sections.values()].join('');
    }
    const maps = sdkMaps(text);
    if (!maps)
        return undefined;
    const { args, output, argsBody, outputBody, argsStart } = maps;
    const removed = withdrawn(args.map(member => member.key), scope);
    if (!removed.size)
        return text;
    return text.slice(0, argsStart) + keepMembers(argsBody, args, removed) + separator + keepMembers(outputBody, output, removed) + suffix;
}
export function staleCollaborationTool(name, scope) {
    return isCollaborationToolName(name) && (!currentTools.has(name) || scope === 'silent' || !scope.names.includes(name));
}
function withdrawn(names, scope) {
    const owned = [...names].filter(isCollaborationToolName);
    const stale = owned.filter(name => staleCollaborationTool(name, scope));
    // Persistent replacements lose SDK attribution. If a mixed SDK needs withdrawal,
    // remove all its collaboration bindings so a later withdrawal cannot miss one.
    // Auxiliary compaction edits only a one-shot request, so keep authorized tools.
    return new Set(stale.length && scope !== 'silent' && !('auxiliary' in scope) ? owned : stale);
}
// Unknown layouts are never edited. Detect recognizable direct members of
// the named SDK maps (or an inline tools declaration) for honest coverage,
// not mentions in instructions, comments, literals or nested type members.
function hasOwnedDeclaration(text) {
    if (text.startsWith('## Writing code for run_code')) {
        for (const match of text.matchAll(/^Available `run_code` tool `([\w$]+)`:/gm))
            if (collaborationTools.has(match[1]))
                return true;
        for (const match of text.matchAll(/^tools\.([\w$]+): \(args: /gm))
            if (collaborationTools.has(match[1]))
                return true;
    }
    for (const block of text.split(/(?:^|\n)[ \t]*```[^\n]*\n?/)) {
        const tokens = lex(block).filter(token => !token.text.startsWith('/*') && !token.text.startsWith('//'));
        for (let i = 0; i < tokens.length; i++) {
            const name = tokens[i].text, before = tokens[i - 1]?.text;
            const map = name === 'ToolArgsMap' || name === 'ToolOutputMap';
            let brace;
            if (map && before === 'interface')
                brace = i + 1;
            else if ((map && before === 'type' && tokens[i + 1]?.text === '=') ||
                (name === 'tools' && before === 'const' && tokens[i - 2]?.text === 'declare' && tokens[i + 1]?.text === ':'))
                brace = i + 2;
            else
                continue;
            if (tokens[brace]?.text !== '{')
                continue;
            const expected = ['}'];
            for (let j = brace + 1; j < tokens.length && expected.length; j++) {
                const token = tokens[j], previous = tokens[j - 1], next = tokens[j + 1]?.text;
                const key = keyOf(token.text);
                if (expected.length === 1 && key !== undefined && collaborationTools.has(key) &&
                    (next === ':' || next === '(' || (next === '?' && [':', '('].includes(tokens[j + 2]?.text ?? ''))) &&
                    (j === brace + 1 || previous.text === ';' || previous.text === ',' || previous.text === 'readonly' || block.slice(previous.end, token.start).includes('\n')))
                    return true;
                const close = closers.get(token.text);
                if (close)
                    expected.push(close);
                else if (closingTokens.has(token.text) && expected.pop() !== token.text)
                    break;
            }
        }
    }
    return false;
}
export function stripSilentPtcSdk(text, scope = 'silent') {
    const projected = canonicalProjection(text, scope);
    if (projected !== undefined)
        return { status: projected === text ? 'unchanged' : 'stripped', text: projected };
    return { status: hasOwnedDeclaration(text) ? 'unsupported' : 'unchanged', text };
}
