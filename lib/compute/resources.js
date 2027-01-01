import { availableParallelism, cpus, freemem } from 'node:os';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
// A dense 1 MiB journal can exceed the inbox-only 32 MiB old generation.
// Any worker may parse, but only reserve the larger working set on demand.
export const parserHeapMb = 128;
export const maxWorkers = 16;
// Hard safety ceilings are not warm targets. Leave room for the host and other plugins.
export function capacity({ parallelism, quota, idle, bytes }, parsing = false) {
    const cores = Math.min(parallelism, quota);
    const cpu = Math.max(1, Math.floor(cores * idle * 0.8));
    const workingSetMb = (parsing ? parserHeapMb : 32) + 32;
    const memory = Math.floor((bytes - 128 * 1024 ** 2) / (workingSetMb * 1024 ** 2));
    return Math.max(0, Math.min(maxWorkers, cpu, memory));
}
// libuv accounts for affinity and rounds fractional quotas up. Also check the
// unified hierarchy, including tighter parent limits and changes while running.
function quota() {
    if (process.platform !== 'linux')
        return Infinity;
    const root = '/sys/fs/cgroup';
    let bound = Infinity, dir = root;
    try {
        const group = readFileSync('/proc/self/cgroup', 'utf8').match(/^0::(.*)$/m)?.[1];
        if (group?.startsWith('/'))
            dir = resolve(root, '.' + resolve(group));
    }
    catch { /* conventional mount root below */ }
    for (;;) {
        try {
            const [limit, period] = readFileSync(`${dir}/cpu.max`, 'utf8').trim().split(' ').map(Number);
            if (limit && period && limit > 0 && period > 0)
                bound = Math.min(bound, limit / period);
        }
        catch { /* not mounted or not readable; retain the OS bound */ }
        if (dir === root)
            return bound;
        dir = dirname(dir);
    }
}
// Sample only on demand, not on every submission or while quiescent.
export function resourceProbe() {
    let previous;
    return () => {
        let idle = 0, total = 0;
        for (const { times } of cpus()) {
            idle += times.idle;
            total += times.idle + times.user + times.sys + times.nice + times.irq;
        }
        const fraction = previous && total > previous.total ? (idle - previous.idle) / (total - previous.total) : 0.5;
        previous = { total, idle };
        return { parallelism: availableParallelism(), quota: quota(), idle: Math.min(1, Math.max(0, fraction)),
            bytes: Math.min(freemem(), process.availableMemory()) };
    };
}
