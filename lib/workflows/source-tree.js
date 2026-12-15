import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { promisify } from 'node:util';
// Paths inside either representation use slash separators, including on Windows.
export function relativeDir(input, field) {
    if (!input.trim() || input.startsWith('/') || /[\\:\x00-\x1f]/.test(input) ||
        input.split('/').some(part => part === '..' || part.toLowerCase() === '.git')) {
        throw new Error(`${field}: expected a relative directory within the source`);
    }
    return posix.join(input, '.').replace(/\/$/, '');
}
export async function diskTree(base, subdir, signal) {
    const root = await realpath(base);
    let dir = root;
    for (const part of subdir.split('/')) {
        dir = join(dir, part);
        if (!(await lstat(dir)).isDirectory())
            throw new Error(`${dir}: expected a directory, not a link`);
    }
    // Capture both files and directories: an insertion, rename or in-place save
    // during this load must invalidate the entire candidate, not just one file.
    const observed = new Map();
    async function observe(path, abort) {
        abort?.throwIfAborted();
        const s = await lstat(join(dir, path), { bigint: true }).catch((error) => {
            if (error.code !== 'ENOENT')
                throw error;
            return undefined;
        });
        const token = s ? `${s.dev}:${s.ino}:${s.ctimeNs}:${s.mtimeNs}:${s.size}` : '-';
        if (observed.has(path) && observed.get(path) !== token)
            throw new Error(`${path} changed during load; refresh again`);
        observed.set(path, token);
        return s;
    }
    const stat = (path) => observe(path, signal);
    return {
        stamp(dirs) {
            // Discovery also probes unrelated siblings. Only hash the discovered Skill
            // subtrees, not e.g. the repository root whenever a README is saved.
            const roots = new Set(dirs);
            const hash = createHash('sha256');
            for (const [path, token] of observed) {
                const [first, second] = path.split('/', 2);
                if (roots.has(first) || (first === 'skills' && second && roots.has(`skills/${second}`))) {
                    hash.update(JSON.stringify([path, token]));
                }
            }
            return hash.digest('hex');
        },
        async kind(path) {
            const s = await stat(path);
            return !s ? undefined : s.isDirectory() ? 'directory' : s.isFile() ? 'file' : 'unsupported';
        },
        async list(path) {
            if (!(await stat(path))?.isDirectory())
                throw new Error(`${path}: expected directory`);
            return (await readdir(join(dir, path))).sort();
        },
        async read(paths, limit) {
            const result = [];
            for (const path of paths) {
                const s = await stat(path);
                if (!s?.isFile() || s.size > limit)
                    throw new Error(`${path}: not a regular file or exceeds workflow size limit`);
                const file = await open(join(dir, path), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
                try {
                    const current = await file.stat({ bigint: true });
                    if (s.ino !== current.ino || s.dev !== current.dev || current.size !== s.size)
                        throw new Error(`${path} changed during load`);
                    const bytes = await file.readFile({ signal });
                    limit -= bytes.length;
                    if (limit < 0)
                        throw new Error(`${path}: exceeds workflow size limit`);
                    result.push({ path, bytes, executable: Boolean(s.mode & 73n) });
                }
                finally {
                    await file.close();
                }
            }
            return result;
        },
        async verify(abort) {
            const paths = [...observed.keys()];
            for (let i = 0; i < paths.length; i += 32) {
                await Promise.all(paths.slice(i, i + 32).map(path => observe(path, abort)));
            }
            if (await realpath(base) !== root || await realpath(dir) !== dir)
                throw new Error('Source directory changed during load');
        },
    };
}
const execute = promisify(execFile);
export function gitReader(cwd, signal) {
    // No inherited repository override, lazy object download or checkout filters.
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
    Object.assign(env, { GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: '', GIT_NO_REPLACE_OBJECTS: '1', GIT_OPTIONAL_LOCKS: '0' });
    return async (args, input, maxBuffer = 16 * 1024 * 1024) => {
        const task = execute('git', args, { cwd, env, signal, timeout: 15000, encoding: 'buffer', maxBuffer });
        // A failed Git process may close its input before reading all the object IDs.
        task.child.stdin?.on('error', () => { }).end(input);
        return (await task).stdout;
    };
}
export async function branchTip(base, branch, signal) {
    const git = gitReader(base, signal);
    const ref = `refs/heads/${branch}`;
    const commit = (await git(['show-ref', '--verify', '--hash', ref])).toString().trim();
    if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit))
        throw new Error(`Invalid local branch: ${branch}`);
    return commit;
}
export async function gitTree(base, branch, subdir, signal) {
    const git = gitReader(base, signal);
    const commit = await branchTip(base, branch, signal);
    const prefix = (await git(['rev-parse', '--show-prefix'])).toString().replace(/\n$/, '');
    const object = posix.join(prefix, subdir);
    const tree = object === '.' ? commit : `${commit}:${object}`;
    return objectTree(base, commit, tree, signal, false);
}
export async function objectTree(base, commit, tree, signal, release = true) {
    const git = gitReader(base, signal);
    // ls-tree never applies export-ignore/export-subst or materializes symlinks.
    const raw = await git(['ls-tree', '--full-tree', '-rtz', tree]);
    const entries = new Map();
    const children = new Map();
    for (const record of new TextDecoder('utf-8', { fatal: true }).decode(raw).split('\0')) {
        if (!record)
            continue;
        const [header, path] = record.split(/\t(.*)/s);
        const [mode, , oid] = header.split(' ');
        if (!path || !mode || !oid || entries.has(path))
            throw new Error('Unexpected Git tree entry');
        // A release is a complete package. Reject links and submodules even at
        // its root, where ordinary Skill discovery would silently skip them.
        if (release && (!['040000', '100644', '100755'].includes(mode) || relativeDir(path, 'release entry') !== path)) {
            throw new Error(`${path}: expected a regular release entry`);
        }
        entries.set(path, { mode, oid });
        const parent = posix.dirname(path);
        if (!children.has(parent))
            children.set(parent, []);
        children.get(parent).push(posix.basename(path));
    }
    return {
        commit,
        async kind(path) {
            const mode = entries.get(path)?.mode;
            if (path === '.' || mode === '040000')
                return 'directory';
            return !mode ? undefined : mode === '100644' || mode === '100755' ? 'file' : 'unsupported';
        },
        async list(path) { return (children.get(path) ?? []).sort(); },
        async read(paths, limit) {
            const ids = paths.map(path => entries.get(path).oid);
            const output = await git(['cat-file', '--batch'], ids.join('\n') + '\n', limit + paths.length * 100);
            let offset = 0;
            return paths.map((path, i) => {
                const end = output.indexOf(10, offset);
                const [id, type, length] = output.toString('ascii', offset, end).split(' ');
                const size = Number(length);
                offset = end + 1 + size;
                limit -= size;
                if (end < 0 || id !== ids[i] || type !== 'blob' || output[offset] !== 10 || limit < 0) {
                    throw new Error(`${path}: invalid or oversized Git blob`);
                }
                const bytes = output.subarray(end + 1, offset++);
                return { path, bytes, executable: entries.get(path).mode === '100755' };
            });
        },
        async verify() { signal?.throwIfAborted(); },
    };
}
