import { createHash } from 'node:crypto';
import { lstat, realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, posix, relative, resolve, sep } from 'node:path';
import { branchTip, gitReader, relativeDir } from './source-tree.js';
import { compareVersions, isVersion } from './versions.js';
const oid = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const decode = (bytes) => new TextDecoder('utf-8', { fatal: true }).decode(bytes);
const line = (bytes) => decode(bytes).replace(/\n$/, '');
async function entry(path) {
    return lstat(path).catch((e) => {
        if (e.code !== 'ENOENT')
            throw e;
        return undefined;
    });
}
// The selected branch can contain a release directory absent from the checkout.
// Locate the worktree from an existing ancestor; never fall back to disk on Git errors.
async function repository(parent, signal) {
    if (!isAbsolute(parent))
        throw new Error('Expected an absolute workflow directory');
    for (let dir = resolve(parent);; dir = dirname(dir)) {
        signal.throwIfAborted();
        if (await entry(join(dir, '.git'))) {
            const root = line(await gitReader(dir, signal)(['rev-parse', '--show-toplevel']));
            if (await realpath(dir) !== root)
                throw new Error('Unexpected Git worktree root');
            const prefix = relative(dir, parent).split(sep).join('/');
            if (prefix)
                relativeDir(prefix, 'release path');
            return { root, prefix };
        }
        if (dirname(dir) === dir)
            return undefined;
    }
}
export async function releaseRepository(parent, signal) {
    const repo = await repository(parent, signal);
    if (!repo)
        throw new Error('Git release repository unavailable');
    return repo;
}
function candidate(source, path, subdir, git) {
    const identity = JSON.stringify([path, git?.branch, subdir]);
    const id = 'release-' + createHash('sha256').update(identity).digest('hex');
    return { id, name: source.name, path, subdir, versioned: true, ...(git && { git }),
        ...(source.hideCompanions !== undefined && { hideCompanions: source.hideCompanions }) };
}
// One level only; do not recursively enumerate the business repository.
async function versions(git, prefix, commit) {
    const path = prefix ? ['--', prefix + '/'] : [];
    const raw = await git(['--literal-pathspecs', 'ls-tree', '--full-tree', '-z', commit, ...path]);
    const records = decode(raw).split('\0');
    if (records.length > 32769)
        throw new Error('Too many entries in release directory');
    const result = new Map();
    for (const record of records) {
        if (!record)
            continue;
        const tab = record.indexOf('\t');
        const [mode, type, tree] = record.slice(0, tab).split(' ');
        const path = record.slice(tab + 1);
        const name = posix.basename(path);
        if (!isVersion(name) || path !== posix.join(prefix, name))
            continue;
        if (mode !== '040000' || type !== 'tree' || !tree || !oid.test(tree) || result.has(name)) {
            throw new Error(`Invalid release directory: ${name}`);
        }
        result.set(name, tree);
        if (result.size > 1024)
            throw new Error('Too many workflow releases (maximum 1024)');
    }
    return result;
}
async function tip(repo, branch, signal) {
    if (!branch || branch.startsWith('-'))
        throw new Error('Select a local release branch');
    await gitReader(repo.root, signal)(['check-ref-format', `refs/heads/${branch}`]);
    return branchTip(repo.root, branch, signal);
}
export async function inspectReleases(source, signal) {
    signal.throwIfAborted();
    if (!isAbsolute(source.path))
        throw new Error('Expected an absolute workflow directory');
    const path = resolve(source.path);
    const parent = isVersion(basename(path)) ? dirname(path) : path;
    const repo = source.branch === '-' ? undefined : await repository(parent, signal);
    const choices = parent !== path || basename(parent) === 'releases' ? [parent] : [join(parent, 'releases'), parent];
    const name = source.name;
    if (!repo) {
        if (source.branch && source.branch !== '-')
            throw new Error('Git release repository unavailable');
        const { discoverReleases } = await import('./loader.js');
        for (const dir of choices) {
            if (!(await entry(dir))?.isDirectory())
                continue;
            const releases = (await discoverReleases(dir, signal)).map(v => candidate(source, dir, v));
            if (releases.length)
                return { path: dir, name, releases, warnings: [] };
        }
        return { path: parent, name, releases: [], warnings: [] };
    }
    const git = gitReader(repo.root, signal);
    const branch = source.branch || line(await git(['symbolic-ref', 'HEAD'])).replace(/^refs\/heads\//, '');
    const head = await tip(repo, branch, signal);
    for (const dir of choices) {
        const prefix = dir === parent ? repo.prefix : posix.join(repo.prefix, 'releases');
        const trees = await versions(git, prefix, head);
        if (!trees.size)
            continue;
        const releases = [...trees.keys()].sort(compareVersions).reverse().map(v => candidate(source, dir, v, { branch, commit: head, tree: trees.get(v) }));
        return { path: dir, name, branch, head, releases, warnings: [] };
    }
    return { path: parent, name, branch, head, releases: [], warnings: [] };
}
// Pinned snapshots remain readable even after branch deletion. No symbolic refs
// or Git revision syntax are accepted in the stored object fields.
export async function verifyRelease(source, signal) {
    await verifyReleaseRoot(source, signal);
}
export async function verifyReleaseRoot(source, signal) {
    const info = source.git;
    if (!source.versioned || !info || !isVersion(source.subdir) || !oid.test(info.commit) || !oid.test(info.tree)) {
        throw new Error('Invalid Git release metadata');
    }
    const { root, prefix } = await releaseRepository(source.path, signal);
    const git = gitReader(root, signal);
    const commit = line(await git(['rev-parse', '--verify', `${info.commit}^{commit}`]));
    const path = posix.join(prefix, source.subdir);
    const row = await git(['--literal-pathspecs', 'ls-tree', '--full-tree', '-z', commit, '--', path]);
    if (commit !== info.commit || decode(row) !== `040000 tree ${info.tree}\t${path}\0`) {
        throw new Error(`Git release tree mismatch: ${source.subdir}`);
    }
    return root;
}
// Full path history, not just the first-parent log: an ordinary merge may inherit
// an intact release from a side branch. A merge resolution may not manufacture it.
async function introduced(git, prefix, head, version, tree) {
    const path = posix.join(prefix, version);
    const raw = await git(['--literal-pathspecs', 'log', '--full-history', '--no-show-signature', '--no-notes',
        '--max-count=257', '-z', '--format=%H%x00%P%x00%(trailers:key=Workflow-Release,separator=%x1f)', head, '--', path], undefined, 1024 * 1024);
    const fields = decode(raw).split('\0');
    if (fields.pop() !== '' || fields.length % 3 || fields.length > 256 * 3)
        throw new Error('Invalid or excessive release history');
    const commits = new Set();
    const history = [];
    for (let i = 0; i < fields.length; i += 3) {
        const commit = fields[i], parents = fields[i + 1].split(' ').filter(Boolean);
        if (parents.length > 16)
            throw new Error('Too many release merge parents');
        for (const id of [commit, ...parents]) {
            if (!oid.test(id))
                throw new Error('Invalid release history');
            commits.add(id);
        }
        history.push({ commit, parents, trailer: fields[i + 2] });
    }
    if (!commits.size)
        return false;
    const queries = [...commits].map(id => `${id}:${path}`);
    if (queries.length * (path.length + 65) > 1024 * 1024)
        throw new Error('Excessive release history');
    const result = await git(['cat-file', '--batch-check=%(objecttype) %(objectname)'], queries.join('\n') + '\n');
    const rows = decode(result).split('\n');
    if (rows.length !== queries.length + 1)
        throw new Error('Invalid release history response');
    const exists = new Set();
    let index = 0;
    for (const id of commits) {
        if (rows[index] === `tree ${tree}`)
            exists.add(id);
        else if (rows[index] !== `${queries[index]} missing`)
            return false; // changed or partially introduced
        index++;
    }
    let introduction;
    for (const item of history) {
        const inherited = item.parents.some(id => exists.has(id));
        if (!exists.has(item.commit)) {
            if (inherited)
                return false; // removal, even if later restored
            continue;
        }
        if (inherited)
            continue;
        if (introduction || item.parents.length > 1 || item.trailer !== `Workflow-Release: ${path}`)
            return false;
        introduction = item;
    }
    if (!introduction)
        return false;
    const before = introduction.parents[0] ? await versions(git, prefix, introduction.parents[0]) : new Map();
    const after = await versions(git, prefix, introduction.commit);
    return !before.has(version) && after.get(version) === tree && after.size === before.size + 1 &&
        [...before].every(([v, old]) => after.get(v) === old);
}
async function scan(source, known, signal) {
    const info = source.git;
    const repo = await releaseRepository(source.path, signal);
    const git = gitReader(repo.root, signal);
    const head = await tip(repo, info.branch, signal);
    if (line(await git(['rev-parse', '--is-shallow-repository'])) !== 'false')
        throw new Error('Incomplete Git history');
    const trees = await versions(git, repo.prefix, head);
    const previous = new Set();
    const baselines = new Set();
    for (const item of [source, ...known]) {
        if (item.git?.branch !== info.branch || item.path !== source.path)
            continue;
        if (!oid.test(item.git.commit))
            throw new Error('Invalid release baseline');
        baselines.add(item.git.commit);
        if (!isVersion(item.subdir) || trees.get(item.subdir) !== item.git.tree) {
            throw new Error(`Registered release changed or missing: ${item.subdir}`);
        }
        previous.add(item.subdir);
    }
    // All saved tips must still be reachable, even after a rebase with identical trees.
    const commits = [...baselines];
    for (let i = 0; i < commits.length; i += 128) {
        const independent = await git(['merge-base', '--independent', head, ...commits.slice(i, i + 128)]);
        if (line(independent) !== head)
            throw new Error('Release branch history diverged');
    }
    const releases = [], warnings = [];
    const added = [...trees.keys()].filter(v => !previous.has(v)).sort(compareVersions).reverse();
    if (added.length > 64)
        throw new Error('Too many new versions; review releases manually');
    if (!added.length)
        return { releases, warnings };
    // A previously invalid candidate may predate the most recently registered tip.
    for (const version of added) {
        const tree = trees.get(version);
        if (!await introduced(git, repo.prefix, head, version, tree)) {
            warnings.push(`${version}: unconfirmed Workflow-Release transaction; review manually`);
        }
        else {
            releases.push(candidate(source, source.path, version, { branch: info.branch, commit: head, tree }));
        }
    }
    return { releases, warnings };
}
export async function updates(source, known, signal) {
    signal.throwIfAborted();
    if (!source.git)
        return { releases: [], warnings: [] };
    try {
        return await scan(source, known, AbortSignal.any([signal, AbortSignal.timeout(15000)]));
    }
    catch (error) {
        signal.throwIfAborted();
        const message = error instanceof Error && !('cmd' in error) ? error.message : 'Cannot read Git release history';
        return { releases: [], warnings: [message] };
    }
}
