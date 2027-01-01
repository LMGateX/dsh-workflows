import { createHash } from 'node:crypto';
import { posix } from 'node:path';
import { relativeDir } from './source-tree.js';
import { isVersion } from './versions.js';
export function releaseDetails(source, revision, commit, manifestSha256) {
    if (!source.versioned || !isVersion(source.subdir))
        return {};
    return { releaseVersion: source.subdir, releaseEvidence: {
            workflowId: source.id, revision, hideCompanions: source.hideCompanions === true,
            sourceKind: source.git ? 'git' : 'directory', ...(commit && { sourceCommit: commit }),
            status: manifestSha256 ? 'verified' : 'unverified', ...(manifestSha256 && { manifestSha256 }),
        } };
}
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const manifestName = 'SHA256SUMS';
// Never use a manifest entry as an I/O path. Walk only the selected release tree,
// and read only listed, regular files; reuse the exact pre-filter Skill bytes.
export async function verifyManifest(tree, version, collected, maxFiles, maxBytes, signal) {
    try {
        if (await tree.kind(manifestName) !== 'file' || await tree.kind('VERSION') !== 'file')
            return;
        const [manifest] = await tree.read([manifestName], Math.min(maxBytes, 1024 * 1024));
        if (!manifest)
            return;
        const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(manifest.bytes);
        const expected = new Map();
        const parents = new Set();
        for (const line of text.replace(/\n$/, '').split('\n')) {
            const match = /^([a-f0-9]{64})  (.+)$/.exec(line);
            if (!match || expected.size >= maxFiles)
                return;
            const path = match[2];
            if (path.length > 4096 || relativeDir(path, 'release file') !== path || path === manifestName || expected.has(path))
                return;
            expected.set(path, match[1]);
            for (let dir = posix.dirname(path); dir !== '.' && !parents.has(dir); dir = posix.dirname(dir)) {
                if (parents.size >= maxFiles)
                    return;
                parents.add(dir);
            }
        }
        let limit = maxBytes - manifest.bytes.length;
        const skills = new Set();
        for (const file of collected) {
            if (sha256(file.bytes) !== expected.get(file.path))
                return;
            skills.add(file.path);
            limit -= file.bytes.length;
        }
        if (limit < 0)
            return;
        // Even metadata traversal stops at an undeclared directory. Only names
        // obtained from the tree, never manifest strings, enter read() or list().
        const extra = [];
        const dirs = ['.'];
        while (dirs.length) {
            const dir = dirs.pop();
            for (const name of await tree.list(dir)) {
                signal?.throwIfAborted();
                const path = posix.join(dir, name);
                if (path === manifestName)
                    continue;
                if (parents.delete(path)) {
                    if (await tree.kind(path) !== 'directory')
                        return;
                    dirs.push(path);
                }
                else if (!expected.has(path))
                    return;
                else if (!skills.has(path)) {
                    if (await tree.kind(path) !== 'file')
                        return;
                    extra.push(path);
                }
            }
        }
        if (parents.size || skills.size + extra.length !== expected.size)
            return;
        await tree.verify(signal);
        const files = await tree.read(extra, limit);
        for (const file of files)
            if (sha256(file.bytes) !== expected.get(file.path))
                return;
        const declared = files.find(file => file.path === 'VERSION')?.bytes.toString('utf8');
        if (!declared || 'v' + declared.replace(/\r?\n$/, '') !== version)
            return;
        await tree.verify(signal);
        return sha256(manifest.bytes);
    }
    catch {
        // Optional provenance is not a second admission gate for usable Skills.
        signal?.throwIfAborted();
        return;
    }
}
