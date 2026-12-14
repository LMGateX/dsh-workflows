import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, posix, resolve } from 'node:path';
import { parse } from 'yaml';
import { branchTip, diskTree, gitTree, relativeDir } from './source-tree.js';
const maxFiles = 8192;
const decoder = new TextDecoder('utf-8', { fatal: true });
const watches = new WeakMap();
function directory(path, root) {
    if (!path.trim())
        throw new Error('Missing workflow path');
    return path === '~' || path.startsWith('~/') ? resolve(homedir(), path.slice(2)) : resolve(root, path);
}
// Publication identity only; never substitute this key for a validated load.
export function sourceLocation(source, root) {
    const subdir = relativeDir(source.subdir ?? '.', 'subdir');
    return JSON.stringify([resolve(directory(source.path, root), subdir), source.branch ?? null]);
}
// A metadata-only observation, not a content revision. No Skill body is opened
// or parsed while waiting for edits to settle.
export async function sourceStamp(source, root, signal) {
    signal?.throwIfAborted();
    const base = directory(source.path, root);
    const subdir = relativeDir(source.subdir ?? '.', 'subdir');
    if (source.branch !== undefined)
        return branchTip(base, source.branch, signal);
    const tree = await diskTree(base, subdir, signal);
    const dirs = await discover(tree);
    const paths = [];
    for (const dir of dirs)
        await collect(tree, dir, paths, signal);
    await tree.verify(signal);
    return tree.stamp(dirs);
}
// An observation is a hint to refresh, not an authorization or fallback to cached data.
export async function sourceChanged(source, root, previous, signal) {
    signal?.throwIfAborted();
    const watch = watches.get(previous);
    if (!watch || watch.key !== JSON.stringify([source, root]))
        return true;
    try {
        if (source.branch !== undefined) {
            const tip = await branchTip(directory(source.path, root), source.branch, signal);
            return tip !== (previous.sourceCommit ?? previous.revision);
        }
        if (!watch.verify)
            return true;
        await watch.verify(signal);
        return false;
    }
    catch {
        signal?.throwIfAborted();
        return true;
    }
}
function record(value, label) {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        throw new Error(`${label}: expected a mapping`);
    return value;
}
function yaml(text, label) {
    try {
        return record(parse(text, { maxAliasCount: 0, prettyErrors: false, logLevel: 'error' }), label);
    }
    catch (error) {
        throw new Error(`${label}: invalid YAML: ${String(error)}`);
    }
}
function field(value, label) {
    if (typeof value !== 'string' || !value.trim())
        throw new Error(`${label}: expected a nonempty string`);
    return value.trim();
}
function textOf(file) {
    try {
        return decoder.decode(file.bytes);
    }
    catch {
        throw new Error(`${file.path}: invalid UTF-8`);
    }
}
function skill(file) {
    const path = file.path;
    const text = textOf(file);
    const hasHeader = /^---[ \t]*(?:\r?\n|$)/.test(text);
    const front = hasHeader && /^---[ \t]*\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m.exec(text);
    if (hasHeader && !front)
        throw new Error(`${path}: unclosed frontmatter`);
    const header = front ? yaml(front[1], path) : undefined;
    const content = front ? text.slice(front[0].length) : text;
    if (!content.trim())
        throw new Error(`${path}: empty Skill body`);
    const resourcePath = posix.dirname(path);
    const name = header ? field(header.name, `${path}.name`) : posix.basename(resourcePath);
    if (name.length > 64 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name))
        throw new Error(`${path}: invalid Skill name ${name}`);
    const description = header ? field(header.description, `${path}.description`) : content.trim().split('\n')[0].trim().slice(0, 256);
    return { name, description, resourcePath, content };
}
// Check direct local file links, not URLs, code examples, or arbitrary prose.
function checkLinks(item, files) {
    let fence = '';
    for (const line of item.content.split('\n')) {
        const marker = /^ {0,3}(```|~~~)/.exec(line)?.[1];
        if (marker) {
            fence = fence === marker ? '' : fence || marker;
            continue;
        }
        if (fence || line.startsWith('    '))
            continue;
        for (const match of line.replace(/`[^`]*`/g, '').matchAll(/\]\(([^()\s]+)\)/g)) {
            const link = match[1].split(/[?#]/)[0];
            if (!link || link.startsWith('/') || link.includes(':') || link.startsWith('../') || !posix.extname(link))
                continue;
            let path;
            try {
                path = decodeURIComponent(link);
            }
            catch {
                continue;
            }
            if (!files.has(posix.join(item.resourcePath, path))) {
                throw new Error(`${item.resourcePath}/SKILL.md: missing resource ${link}`);
            }
        }
    }
}
async function candidates(tree, dir) {
    const found = [];
    for (const name of await tree.list(dir)) {
        if (name.toLowerCase() === '.git')
            continue;
        const path = posix.join(dir, name);
        if (await tree.kind(path) !== 'directory')
            continue;
        if (await tree.kind(posix.join(path, 'SKILL.md')))
            found.push(path);
    }
    return found;
}
async function discover(tree) {
    const direct = await candidates(tree, '.');
    const nested = await tree.kind('skills') === 'directory' ? await candidates(tree, 'skills') : [];
    if (direct.length && nested.length)
        throw new Error('Ambiguous Skills directories: bind skills/ explicitly or separate the collections');
    return direct.length ? direct : nested;
}
async function collect(tree, dir, paths, signal) {
    signal?.throwIfAborted();
    relativeDir(dir, 'Skill directory');
    for (const name of await tree.list(dir)) {
        if (name.toLowerCase() === '.git')
            continue;
        const path = posix.join(dir, name);
        relativeDir(path, 'Skill resource');
        const kind = await tree.kind(path);
        if (kind === 'directory')
            await collect(tree, path, paths, signal);
        else if (kind === 'file')
            paths.push(path);
        else
            throw new Error(`${path}: links and non-regular resources are not supported`);
        if (paths.length > maxFiles)
            throw new Error(`Workflow exceeds ${maxFiles} files`);
    }
}
const companionSuffix = '.zh-CN.md';
function executionFiles(files) {
    const paths = new Set(files.map(file => file.path));
    return files.filter(({ path }) => {
        if (!path.endsWith(companionSuffix) || posix.basename(path).length === companionSuffix.length)
            return true;
        // Exact sibling only: an unpaired localized resource is still part of the workflow.
        return !paths.has(path.slice(0, -companionSuffix.length) + '.md');
    });
}
// Build privately, then publish all resource roots at once. Identical loads
// converge on the same immutable directory, including concurrent refreshes.
async function publish(cache, files, signal) {
    const hash = createHash('sha256');
    for (const { path, bytes, executable } of files)
        hash.update(JSON.stringify([path, bytes.length, executable])).update(bytes);
    const revision = hash.digest('hex');
    const target = resolve(cache, revision);
    const exists = async () => lstat(target).then(s => s.isDirectory(), (e) => {
        if (e.code !== 'ENOENT')
            throw e;
        return false;
    });
    if (!await exists()) {
        await mkdir(cache, { recursive: true, mode: 0o700 });
        const stage = await mkdtemp(join(cache, '.loading-'));
        try {
            for (const { path, bytes, executable } of files) {
                signal?.throwIfAborted();
                const dest = join(stage, path);
                await mkdir(dirname(dest), { recursive: true, mode: 0o700 });
                await writeFile(dest, bytes, { flag: 'wx', mode: executable ? 0o500 : 0o400, signal });
            }
            signal?.throwIfAborted();
            await rename(stage, target).catch(async (error) => { if (!await exists())
                throw error; });
        }
        finally {
            await rm(stage, { recursive: true, force: true });
        }
    }
    return { revision, target };
}
export async function loadSource(source, root, cacheDir, signal) {
    signal?.throwIfAborted();
    const base = directory(source.path, root);
    const subdir = relativeDir(source.subdir ?? '.', 'subdir');
    const tree = source.branch === undefined ? await diskTree(base, subdir, signal) : await gitTree(base, source.branch, subdir, signal);
    const dirs = await discover(tree);
    if (!dirs.length)
        throw new Error(`${base}/${subdir}: no Skill directories containing SKILL.md`);
    const paths = [];
    for (const dir of dirs)
        await collect(tree, dir, paths, signal);
    // Validate the whole source (paths, types, file count and byte limit) before filtering.
    const collected = await tree.read(paths, 64 * 1024 * 1024);
    const resources = source.hideCompanions ? executionFiles(collected) : collected;
    const byPath = new Map(resources.map(file => [file.path, file]));
    const names = new Set();
    const skills = dirs.map(dir => {
        const file = byPath.get(posix.join(dir, 'SKILL.md'));
        if (!file)
            throw new Error(`${dir}/SKILL.md: missing regular file`);
        const item = skill(file);
        checkLinks(item, byPath);
        if (names.has(item.name))
            throw new Error(`${file.path}: duplicate Skill name ${item.name}`);
        names.add(item.name);
        return item;
    });
    await tree.verify(signal);
    const snapshot = await publish(cacheDir, resources, signal);
    signal?.throwIfAborted();
    for (const item of skills)
        item.resourcePath = join(snapshot.target, item.resourcePath);
    // A translation-only commit changes the watched tip, not the execution revision.
    const revision = snapshot.revision;
    const loaded = { id: source.id, name: source.name, skills, revision };
    if (tree.commit)
        loaded.sourceCommit = tree.commit;
    const key = JSON.stringify([source, root]);
    watches.set(loaded, tree.commit ? { key } : { key, verify: tree.verify });
    return loaded;
}
