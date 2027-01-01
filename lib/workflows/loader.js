import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, opendir, rename, rm, writeFile } from 'node:fs/promises';
import { compareVersions, isVersion } from './versions.js';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, posix, resolve } from 'node:path';
import { promisify } from 'node:util';
import { gzip, gunzip } from 'node:zlib';
import { parse } from 'yaml';
import { verifyReleaseRoot } from './git-releases.js';
import { releaseDetails, verifyManifest } from './release-evidence.js';
import { branchTip, diskTree, gitTree, objectTree, relativeDir } from './source-tree.js';
const maxFiles = 8192;
const maxBytes = 64 * 1024 * 1024;
const maxHeader = 4096 + 32;
const maxExpanded = maxBytes + maxFiles * (maxHeader + 1) + 80;
const maxEncoded = Math.ceil((maxExpanded + 1024 * 1024) / 3) * 4;
const compress = promisify(gzip);
const decompress = promisify(gunzip);
// Attribute only the private immutable tree, never retain source buffers or paths on the wire.
const targets = new WeakMap();
const decoder = new TextDecoder('utf-8', { fatal: true });
const watches = new WeakMap();
const fromHome = (path) => path === '~' || path.startsWith('~/');
export const usesWorkspaceRoot = (path) => !isAbsolute(path) && !fromHome(path);
function directory(path, root) {
    if (!path.trim())
        throw new Error('Missing workflow path');
    return fromHome(path) ? resolve(homedir(), path.slice(2)) : resolve(root, path);
}
// Publication identity only; never substitute this key for a validated load.
function sourceDirectory(source, root) {
    const subdir = relativeDir(source.subdir ?? '.', 'subdir');
    return resolve(directory(source.path, root), subdir);
}
export function sourceLocation(source, root) {
    const location = sourceDirectory(source, root);
    if (source.git) {
        const { branch, commit, tree } = source.git;
        return JSON.stringify([location, branch, commit, tree]);
    }
    return JSON.stringify([location, source.branch ?? null]);
}
// Keep the 0.6 storage key byte-for-byte stable for both editing and discovery.
export function publicationIdentity(source, root) {
    const identity = JSON.stringify([sourceLocation(source, root), source.hideCompanions === true]);
    return { key: createHash('sha256').update(identity).digest('hex'), path: sourceDirectory(source, root) };
}
// A metadata-only observation, not a content revision. No Skill body is opened
// or parsed while waiting for edits to settle.
export async function sourceStamp(source, root, signal) {
    signal?.throwIfAborted();
    const base = directory(source.path, root);
    const subdir = relativeDir(source.subdir ?? '.', 'subdir');
    // Branch movement discovers new releases; this registered version never moves.
    if (source.git)
        return source.git.commit;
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
    if (source.git)
        return previous.sourceCommit !== source.git.commit;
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
function validSkillName(value) {
    return typeof value === 'string' && value.length <= 64 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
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
    if (!validSkillName(name))
        throw new Error(`${path}: invalid Skill name ${name}`);
    const description = header ? field(header.description, `${path}.description`) : content.trim().split('\n')[0].trim().slice(0, 256);
    const metadata = header?.metadata;
    const result = { name, description, resourcePath, content };
    if (!metadata || typeof metadata !== 'object')
        return result;
    const guidance = (key, limit) => {
        if (!Object.hasOwn(metadata, key))
            return;
        const label = `${path}.metadata.${key}`;
        const value = field(metadata[key], label);
        if (value.length > limit || value.includes('\0'))
            throw new Error(`${label}: expected at most ${limit} characters, no NUL`);
        return value;
    };
    const usual = 'dsh-workflows-usual-role';
    if (Object.hasOwn(metadata, usual)) {
        const role = metadata[usual];
        if (!validSkillName(role))
            throw new Error(`${path}.metadata.${usual}: expected an exact Skill name`);
        result.usualRole = role;
    }
    const roleContext = guidance('dsh-workflows-role-context', 512);
    const onMessage = guidance('dsh-workflows-on-message', 256);
    const onSettled = guidance('dsh-workflows-on-settled', 256);
    if (!roleContext && (onMessage || onSettled))
        throw new Error(`${path}: event reminders require metadata.dsh-workflows-role-context`);
    if (roleContext)
        result.roleContext = roleContext;
    if (onMessage)
        result.onMessage = onMessage;
    if (onSettled)
        result.onSettled = onSettled;
    return result;
}
// Check direct local file links, not URLs, code examples, or arbitrary prose.
function checkLinks(item, files, checks) {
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
            const target = posix.join(item.resourcePath, path);
            if (checks?.paired.has(target))
                checks.report('companion-reference', `${item.resourcePath}/SKILL.md`);
            if (!files.has(target)) {
                if (checks) {
                    checks.report('missing-resource', `${item.resourcePath}/SKILL.md`);
                    continue;
                }
                throw new Error(`${item.resourcePath}/SKILL.md: missing resource ${link}`);
            }
        }
    }
}
async function candidates(tree, dir, orphan) {
    const found = [];
    for (const name of await tree.list(dir)) {
        if (name.toLowerCase() === '.git')
            continue;
        const path = posix.join(dir, name);
        if (await tree.kind(path) !== 'directory')
            continue;
        if (await tree.kind(posix.join(path, 'SKILL.md')))
            found.push(path);
        else if (orphan && await tree.kind(posix.join(path, 'SKILL.zh-CN.md')))
            orphan(posix.join(path, 'SKILL.zh-CN.md'));
    }
    return found;
}
// Inspect entry names only. Full contents, links and limits are checked on preview/save.
export async function discoverReleases(parent, signal) {
    signal.throwIfAborted();
    const found = [];
    let remaining = 32768;
    function check() {
        signal.throwIfAborted();
        if (--remaining < 0)
            throw new Error('Too many entries in release directory; split the collection');
    }
    async function hasEntry(dir) {
        for await (const child of await opendir(dir)) {
            check();
            if (!child.isDirectory() || child.name.toLowerCase() === '.git')
                continue;
            const entry = await lstat(join(dir, child.name, 'SKILL.md')).catch((error) => {
                if (error.code !== 'ENOENT')
                    throw error;
            });
            if (entry?.isFile())
                return true;
        }
        return false;
    }
    for await (const item of await opendir(parent)) {
        check();
        if (!item.isDirectory() || !isVersion(item.name))
            continue;
        const dir = join(parent, item.name);
        const nested = await lstat(join(dir, 'skills')).catch((error) => {
            if (error.code !== 'ENOENT')
                throw error;
        });
        if (await hasEntry(dir) || (nested?.isDirectory() && await hasEntry(join(dir, 'skills')))) {
            if (found.length >= 1024)
                throw new Error('Too many workflow releases (maximum 1024)');
            found.push(item.name);
        }
    }
    return found.sort(compareVersions).reverse();
}
export class AmbiguousCollection extends Error {
}
async function discover(tree, orphan) {
    const direct = await candidates(tree, '.', orphan);
    const nested = await tree.kind('skills') === 'directory' ? await candidates(tree, 'skills', orphan) : [];
    if (direct.length && nested.length)
        throw new AmbiguousCollection('Ambiguous Skills directories: bind skills/ explicitly or separate the collections');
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
export const companionSuffix = '.zh-CN.md';
export function executionFiles(files) {
    const paths = new Set(files.map(file => file.path));
    return files.filter(({ path }) => {
        if (!path.endsWith(companionSuffix) || posix.basename(path).length === companionSuffix.length)
            return true;
        // Exact sibling only: an unpaired localized resource is still part of the workflow.
        return !paths.has(path.slice(0, -companionSuffix.length) + '.md');
    });
}
function header({ path, bytes, executable }) { return JSON.stringify([path, bytes.length, executable]); }
function digest(files) {
    const hash = createHash('sha256');
    for (const file of files)
        hash.update(header(file)).update(file.bytes);
    return hash.digest('hex');
}
// Build privately, then publish all resource roots at once. Identical loads
// converge on the same immutable directory, including concurrent refreshes.
async function publish(cache, files, revision, signal) {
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
async function releaseTree(source, signal) {
    const repo = await verifyReleaseRoot(source, signal);
    return objectTree(repo, source.git.commit, source.git.tree, signal);
}
// A durable snapshot has no manifest. Only a pinned Git object can prove its
// original package again. Compare the execution projection without publishing
// files, replacing restored bytes, or consulting the branch or working tree.
export async function recheckGitManifest(source, value, signal) {
    if (!source.versioned || !source.git || !isVersion(source.subdir) || source.subdir !== value.releaseVersion ||
        source.git.commit !== value.sourceCommit)
        return;
    try {
        const tree = await releaseTree(source, signal);
        const { collected } = await readCollection(tree, signal);
        const projected = source.hideCompanions ? executionFiles(collected) : collected;
        if (!projected.length || digest(projected) !== value.revision ||
            (value.companions && value.companions.excluded !== collected.length - projected.length))
            return;
        return await verifyManifest(tree, source.subdir, collected, maxFiles, maxBytes, signal);
    }
    catch {
        signal.throwIfAborted();
        return;
    }
}
export async function loadSource(source, root, cacheDir, signal, checkRelease = true) {
    signal?.throwIfAborted();
    const base = directory(source.path, root);
    const subdir = relativeDir(source.subdir ?? '.', 'subdir');
    let tree;
    if (source.git) {
        tree = await releaseTree(source, signal ?? new AbortController().signal);
    }
    else {
        tree = source.branch === undefined ? await diskTree(base, subdir, signal) : await gitTree(base, source.branch, subdir, signal);
    }
    const { dirs, collected } = await readCollection(tree, signal);
    if (!dirs.length)
        throw new Error(`${base}/${subdir}: no Skill directories containing SKILL.md`);
    const filtered = executionFiles(collected);
    const paired = collected.length - filtered.length;
    const resources = source.hideCompanions ? filtered : collected;
    const skills = parseSkills(dirs, resources);
    await tree.verify(signal);
    const manifest = checkRelease && source.versioned && isVersion(source.subdir)
        ? await verifyManifest(tree, source.subdir, collected, maxFiles, maxBytes, signal) : undefined;
    const loaded = await materialize(source, cacheDir, skills, resources, paired, digest(resources), tree.commit, signal, manifest);
    const key = JSON.stringify([source, root]);
    watches.set(loaded, tree.commit ? { key } : { key, verify: tree.verify });
    return loaded;
}
export async function readCollection(tree, signal, orphan) {
    const dirs = await discover(tree, orphan);
    const paths = [];
    for (const dir of dirs)
        await collect(tree, dir, paths, signal);
    // Validate the whole source (paths, types, file count and byte limit) before filtering.
    return { dirs, collected: dirs.length ? await tree.read(paths, maxBytes) : [] };
}
export function parseSkills(dirs, resources, checks) {
    const byPath = new Map(resources.map(file => [file.path, file]));
    const names = new Set();
    const skills = [];
    for (const dir of dirs) {
        const path = posix.join(dir, 'SKILL.md');
        const file = byPath.get(path);
        let item;
        try {
            if (!file)
                throw new Error(`${path}: missing regular file`);
            item = skill(file);
        }
        catch (error) {
            if (!checks)
                throw error;
            checks.report('invalid-skill', path);
            continue;
        }
        checkLinks(item, byPath, checks);
        if (names.has(item.name)) {
            if (!checks)
                throw new Error(`${path}: duplicate Skill name ${item.name}`);
            checks.report('duplicate-name', path);
        }
        names.add(item.name);
        skills.push(item);
    }
    return skills;
}
async function materialize(source, cacheDir, skills, resources, paired, revision, commit, signal, manifest) {
    const snapshot = await publish(cacheDir, resources, revision, signal);
    signal?.throwIfAborted();
    for (const item of skills)
        item.resourcePath = join(snapshot.target, item.resourcePath);
    const excluded = source.hideCompanions ? paired : undefined;
    targets.set(skills, { path: snapshot.target, excluded });
    return { id: source.id, name: source.name, skills, revision, ...releaseDetails(source, revision, commit, manifest),
        ...(commit ? { sourceCommit: commit } : {}),
        ...(paired === undefined ? {} : { companions: { paired, excluded: excluded ?? 0 } }) };
}
// WFS1: a Git provenance line followed by canonical digest headers and raw bytes.
// WFS2 appends the count of excluded pairs to the provenance line only. This
// advisory detail never changes the execution digest or stores hidden content.
// Only durable writes pay for compression. The live checkout may already be gone.
export async function encodeSnapshot(value, signal) {
    signal?.throwIfAborted();
    const target = targets.get(value.skills);
    if (!target)
        throw new Error('Missing private workflow snapshot');
    const tree = await diskTree(target.path, '.', signal);
    const paths = [];
    for (const dir of await discover(tree))
        await collect(tree, dir, paths, signal);
    const files = await tree.read(paths, maxBytes);
    await tree.verify(signal);
    if (digest(files) !== value.revision)
        throw new Error('Workflow snapshot digest changed');
    return packFiles(files, value.sourceCommit ?? '', target.excluded, signal);
}
async function packFiles(files, commit, excluded, signal) {
    const parts = [Buffer.from(excluded === undefined ? `WFS1:${commit}\n` : `WFS2:${commit}:${excluded}\n`)];
    for (const file of files) {
        const line = Buffer.from(header(file) + '\n');
        if (line.length > maxHeader + 1)
            throw new Error('Workflow snapshot path too long');
        parts.push(line, file.bytes);
    }
    const zipped = await compress(Buffer.concat(parts));
    signal?.throwIfAborted();
    return zipped.toString('base64');
}
function invalid() { throw new Error('Invalid workflow snapshot'); }
// Infer the collection layout from the entry files; nested SKILL.md resources
// deeper than the two recognized layouts never become additional Skills.
function restoredDirs(files) {
    const dirs = new Set();
    for (const { path } of files) {
        if (/^(?:skills\/)?[^/]+\/SKILL\.md$/.test(path))
            dirs.add(posix.dirname(path));
    }
    if (!dirs.size)
        invalid();
    const nested = ![...dirs].some(dir => !dir.includes('/'));
    for (const { path } of files) {
        const [first, second] = path.split('/', 2);
        if (!dirs.has(nested ? `${first}/${second}` : first))
            invalid();
    }
    if (!nested && [...dirs].some(dir => dir.includes('/')))
        invalid();
    return [...dirs];
}
export async function decodeSnapshot(source, revision, payload, signal) {
    signal?.throwIfAborted();
    if (!/^[0-9a-f]{64}$/.test(revision) || typeof payload !== 'string' || !payload.length || payload.length > maxEncoded || payload.length % 4)
        invalid();
    const compressed = Buffer.from(payload, 'base64');
    if (compressed.toString('base64') !== payload)
        invalid();
    const data = await decompress(compressed, { maxOutputLength: maxExpanded });
    signal?.throwIfAborted();
    let offset = 0;
    function line(max) {
        const block = data.subarray(offset, offset + max + 1);
        const end = block.indexOf(10);
        if (end < 0)
            invalid();
        offset += end + 1;
        return block.toString('utf8', 0, end);
    }
    const first = line(74);
    const filtered = /^WFS2:([a-f0-9]*):(0|[1-9][0-9]{0,3})$/.exec(first);
    if (filtered ? !source.hideCompanions : !first.startsWith('WFS1:'))
        invalid();
    const commit = filtered ? filtered[1] : first.slice(5);
    if (source.git && commit !== source.git.commit)
        invalid();
    if (source.git || source.branch !== undefined ? !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(commit) : commit !== '')
        invalid();
    const files = [];
    const seen = new Set();
    let remaining = maxBytes;
    while (offset < data.length) {
        if (files.length >= maxFiles)
            invalid();
        const raw = line(maxHeader);
        let fields;
        try {
            fields = JSON.parse(raw);
        }
        catch {
            invalid();
        }
        if (!Array.isArray(fields) || fields.length !== 3)
            invalid();
        const [path, size, executable] = fields;
        if (typeof path !== 'string' || relativeDir(path, 'snapshot resource') !== path || !path.includes('/') || seen.has(path) ||
            typeof executable !== 'boolean' || !Number.isSafeInteger(size) || size < 0 || size > remaining || size > data.length - offset)
            invalid();
        const file = { path, bytes: data.subarray(offset, offset + size), executable };
        if (header(file) !== raw)
            invalid();
        seen.add(path);
        files.push(file);
        remaining -= size;
        offset += size;
    }
    if (digest(files) !== revision)
        invalid();
    const retained = files.length - executionFiles(files).length;
    if (source.hideCompanions && retained)
        invalid();
    // WFS1 contains no evidence of how many files were removed. A later checkout
    // cannot attest to a previous snapshot, so never infer zero or rescan here.
    const excluded = filtered ? Number(filtered[2]) : undefined;
    if (excluded !== undefined && files.length + excluded > maxFiles)
        invalid();
    const paired = source.hideCompanions ? excluded : retained;
    const skills = parseSkills(restoredDirs(files), files);
    return { skills, files, commit, paired };
}
// Manual publication: derive the smaller snapshot solely from the approved bytes.
// Never load the checkout or reconstruct missing translations from a filtered snapshot.
export async function filteredPublication(source, revision, payload, signal) {
    signal.throwIfAborted();
    if (source.hideCompanions)
        invalid();
    const { files, commit } = await decodeSnapshot(source, revision, payload, signal);
    const filtered = executionFiles(files);
    // A link valid before filtering can now point at a removed companion.
    parseSkills(restoredDirs(filtered), filtered);
    return { revision: digest(filtered), payload: await packFiles(filtered, commit, files.length - filtered.length, signal) };
}
export async function restoreSnapshot(source, revision, payload, cacheDir, signal) {
    const { skills, files, commit, paired } = await decodeSnapshot(source, revision, payload, signal);
    return materialize(source, cacheDir, skills, files, paired, revision, commit, signal);
}
