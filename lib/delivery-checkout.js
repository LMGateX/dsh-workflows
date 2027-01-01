import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { ControlsError } from './controls/validation.js';
import { waitForAbort } from './controls/read-wait.js';
import { digest, MAX_SOURCE_BYTES, parseCheckout, parseSourcePath } from './controls/delivery-map-source.js';
import { branchTip, gitReader } from './workflows/source-tree.js';
function unavailable() { throw new ControlsError('access-denied', 'delivery checkout unavailable'); }
async function metadata(path, versions) {
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
        const stat = await file.stat({ bigint: true });
        versions.push([stat.dev, stat.ino, stat.ctimeNs, stat.mtimeNs].join(':'));
        if (!stat.isFile() || stat.nlink !== 1n || stat.size > 4096)
            unavailable();
        const size = Number(stat.size), bytes = Buffer.alloc(size + 1);
        if ((await file.read(bytes)).bytesRead !== size)
            unavailable();
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size)).replace(/\r?\n$/u, '');
    }
    finally {
        await file.close();
    }
}
function missing(error) { if (error.code !== 'ENOENT')
    throw error; }
// Allow packed local refs, but never redirects into another checkout or object store.
async function localRepository(common, branch, versions, signal) {
    for (const name of ['objects/info', 'objects/pack']) {
        const dir = await lstat(join(common, name)).catch(missing);
        if (dir && !dir.isDirectory())
            unavailable();
    }
    for (const name of ['commondir', 'objects/info/alternates']) {
        if (await lstat(join(common, name)).catch(missing))
            unavailable();
    }
    if (!(await lstat(join(common, 'HEAD'))).isFile())
        unavailable();
    for (const name of ['config', 'config.worktree', 'packed-refs']) {
        const entry = await lstat(join(common, name)).catch(missing);
        if (entry && !entry.isFile())
            unavailable();
    }
    let ref = join(common, 'refs');
    for (const part of ['heads', ...branch.split('/').slice(0, -1)]) {
        signal.throwIfAborted();
        ref = join(ref, part);
        const entry = await lstat(ref).catch(missing);
        if (!entry)
            return;
        if (!entry.isDirectory())
            unavailable();
    }
    const path = join(common, 'refs/heads', branch);
    if (await lstat(path).catch(missing))
        return metadata(path, versions);
}
async function snapshot(root, tree, path, { branch, read }, signal) {
    const versions = [];
    async function directory(dir, nested = false) {
        signal.throwIfAborted();
        const stat = await lstat(dir, { bigint: true });
        if (!stat.isDirectory())
            unavailable();
        if (nested && await lstat(join(dir, '.git')).catch(missing))
            unavailable();
        versions.push([stat.dev, stat.ino, stat.birthtimeNs].join(':'));
    }
    signal.throwIfAborted();
    if (await realpath(root) !== root)
        unavailable();
    const common = join(root, '.git');
    await directory(root);
    await directory(common);
    await directory(join(common, 'refs'));
    await directory(join(common, 'objects'));
    const loose = await localRepository(common, branch, versions, signal);
    let admin = common;
    if (tree !== root) {
        await directory(join(root, '.agents'), true);
        await directory(dirname(tree), true);
        await directory(tree);
        const pointer = join(tree, '.git'), ref = await metadata(pointer, versions);
        if (!ref.startsWith('gitdir: '))
            unavailable();
        admin = resolve(tree, ref.slice(8));
        const registrations = join(common, 'worktrees');
        // Verify the destination before probing it, then require both back pointers.
        if (dirname(admin) !== registrations)
            unavailable();
        await directory(registrations);
        await directory(admin);
        if (resolve(admin, await metadata(join(admin, 'gitdir'), versions)) !== pointer
            || resolve(admin, await metadata(join(admin, 'commondir'), versions)) !== common)
            unavailable();
    }
    if (read === 'working-tree') {
        if (await metadata(join(admin, 'HEAD'), versions) !== 'ref: refs/heads/' + branch)
            unavailable();
        let dir = tree;
        for (const name of path.split('/').slice(0, -1)) {
            dir = join(dir, name);
            await directory(dir, true);
        }
        const file = await lstat(join(tree, path), { bigint: true });
        if (!file.isFile() || file.nlink !== 1n || file.size > MAX_SOURCE_BYTES)
            unavailable();
        versions.push([file.dev, file.ino, file.ctimeNs, file.mtimeNs, file.size].join(':'));
    }
    signal.throwIfAborted();
    const commit = await branchTip(root, branch, signal);
    if (loose !== undefined && loose !== commit)
        unavailable();
    const target = read === 'working-tree' ? 'HEAD' : commit;
    const paths = await gitReader(tree, signal)(['rev-parse', '--path-format=absolute', '--show-toplevel',
        '--absolute-git-dir', '--git-common-dir', '--verify', target + '^{commit}'], undefined, 16_384);
    if (paths.toString() !== [tree, admin, common, commit, ''].join('\n'))
        unavailable();
    const token = commit + ':' + digest(JSON.stringify([tree, path, branch, read, admin, versions]));
    return { commit, token };
}
async function readBlob(root, commit, path, signal) {
    const git = gitReader(root, signal);
    const row = await git(['--literal-pathspecs', 'ls-tree', '--full-tree', '-zl', commit, '--', path], undefined, 4096);
    const entry = /^100(?:644|755) blob ([0-9a-f]{40}|[0-9a-f]{64}) +(\d+)\t([^\0]+)\0$/u.exec(row.toString());
    if (!entry || entry[3] !== path || Number(entry[2]) > MAX_SOURCE_BYTES)
        unavailable();
    const bytes = await git(['cat-file', 'blob', entry[1]], undefined, MAX_SOURCE_BYTES);
    if (bytes.length !== Number(entry[2]))
        unavailable();
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}
/** The host authorizes the canonical local root and reads working bytes through its file provider. */
export async function readCheckout(root, source, checkout, signal, readWorking) {
    try {
        signal.throwIfAborted();
        const parts = parseSourcePath(source).split('/');
        const prefix = parts[0] === '.agents' ? 3 : 0;
        const tree = join(root, ...parts.slice(0, prefix)), path = parts.slice(prefix).join('/');
        const spec = parseCheckout(checkout);
        const stamp = () => snapshot(root, tree, path, spec, signal);
        const { commit, token } = await stamp();
        const text = spec.read === 'git' ? await readBlob(root, commit, path, signal) : await waitForAbort(signal, readWorking);
        if (token !== (await stamp()).token)
            throw new ControlsError('revision-conflict', 'delivery checkout changed during read');
        signal.throwIfAborted();
        return { text, token };
    }
    catch (error) {
        signal.throwIfAborted();
        if (error instanceof ControlsError)
            throw error;
        return unavailable();
    }
}
