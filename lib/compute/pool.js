import { Worker } from 'node:worker_threads';
import { capacity, resourceProbe } from './resources.js';
import { matches, take } from './task.js';
const aborted = () => new DOMException('Compute canceled', 'AbortError');
/** One pool per plugin mount. Transfers ownership on admission. A rejected task
 * is never replayed here: the owner can resume its authoritative sliced path. */
export class ComputePool {
    options;
    probe;
    slots = new Set();
    retiring = new Set();
    lanes = new Map();
    busy = new Set();
    queued = 0;
    serial = 0;
    ceiling = 0;
    sampleAt = 0;
    growAt = 0;
    retryAt = 0;
    timer;
    closed = false;
    counters = { completed: 0, contributors: 0, computeMs: 0, peak: 0, failed: 0, workerCpuUs: 0, queueMs: 0, bytesIn: 0, bytesOut: 0 };
    constructor(options = {}) {
        this.options = options;
        this.probe = options.probe ?? resourceProbe();
    }
    stats() {
        return { ...this.counters, workers: this.slots.size + this.retiring.size, active: this.busy.size, queued: this.queued };
    }
    async run(input, { lane, signal }) {
        if (this.closed || signal?.aborted)
            throw aborted();
        const jobs = this.lanes.get(lane) ?? [];
        if (!lane || lane.length > 4096 || jobs.length >= 8 || this.queued >= 64 || performance.now() < this.retryAt)
            throw new Error('compute-unavailable');
        const owned = take(input);
        return new Promise((resolve, reject) => {
            const cancel = () => this.cancel(job, aborted());
            const timeout = setTimeout(() => this.cancel(job, new Error('compute-timeout')), this.options.timeoutMs ?? 5000);
            const job = { id: ++this.serial, input: owned, end: owned.from + owned.codes.length, lane,
                submitted: performance.now(), resolve, reject, cleanup: () => {
                    signal?.removeEventListener('abort', cancel);
                    clearTimeout(timeout);
                } };
            signal?.addEventListener('abort', cancel, { once: true });
            jobs.push(job);
            this.lanes.set(lane, jobs);
            this.queued++;
            this.pump();
        });
    }
    spawn() {
        const worker = new Worker(this.options.workerURL ?? new URL('./worker.js', import.meta.url), {
            env: {}, execArgv: [], resourceLimits: { maxOldGenerationSizeMb: 32, maxYoungGenerationSizeMb: 8 },
        });
        const slot = { worker, idleSince: performance.now() };
        let contributed = false;
        this.slots.add(slot);
        this.counters.peak = Math.max(this.counters.peak, this.slots.size);
        worker.on('message', (reply) => {
            const job = slot.job;
            if (!job || !reply || reply.id !== job.id || !matches(job.input, job.end, reply.result))
                return this.failure(slot);
            if (!contributed)
                this.counters.contributors++;
            contributed = true;
            this.counters.completed++;
            this.counters.computeMs += reply.end - reply.start;
            this.counters.workerCpuUs += reply.cpuUs;
            this.counters.bytesOut += reply.result.offsets.byteLength;
            job.cleanup();
            job.resolve(reply.result);
            this.busy.delete(job.lane);
            // Rotate on completion: more work may have arrived during this slice.
            const waiting = this.lanes.get(job.lane);
            if (waiting) {
                this.lanes.delete(job.lane);
                this.lanes.set(job.lane, waiting);
            }
            delete slot.job;
            slot.idleSince = performance.now();
            worker.unref();
            this.pump();
        });
        worker.on('error', () => this.failure(slot));
        worker.on('messageerror', () => this.failure(slot));
        worker.on('exit', () => this.failure(slot));
        return slot;
    }
    retire(slot, error = aborted()) {
        if (!this.slots.delete(slot))
            return;
        if (slot.job) {
            this.busy.delete(slot.job.lane);
            slot.job.cleanup();
            slot.job.reject(error);
            delete slot.job;
        }
        const exit = slot.worker.terminate();
        this.retiring.add(exit);
        void exit.then(() => { this.retiring.delete(exit); this.pump(); });
    }
    failure(slot) {
        if (slot && !this.slots.has(slot))
            return;
        this.counters.failed++;
        this.retryAt = performance.now() + 1000;
        if (slot)
            this.retire(slot, new Error('compute-failed'));
        this.drain();
    }
    drain() {
        for (const jobs of this.lanes.values())
            for (const job of jobs) {
                job.cleanup();
                job.reject(this.closed ? aborted() : new Error('compute-unavailable'));
            }
        this.lanes.clear();
        this.queued = 0;
    }
    cancel(job, reason) {
        for (const slot of this.slots)
            if (slot.job === job)
                return this.retire(slot, reason);
        const jobs = this.lanes.get(job.lane);
        if (!jobs || !jobs.includes(job))
            return;
        jobs.splice(jobs.indexOf(job), 1);
        if (!jobs.length)
            this.lanes.delete(job.lane);
        this.queued--;
        job.cleanup();
        job.reject(reason);
    }
    pump() {
        if (this.closed)
            return;
        const now = performance.now();
        if (now >= this.sampleAt) {
            try {
                this.ceiling = capacity(this.probe());
            }
            catch {
                this.ceiling = 0;
            }
            this.sampleAt = now + 250;
        }
        const idleMs = this.options.idleMs ?? 2000;
        for (const slot of this.slots)
            if (!slot.job && (this.slots.size > this.ceiling || now - slot.idleSince >= idleMs))
                this.retire(slot);
        if (!this.ceiling)
            this.drain();
        for (const [lane, jobs] of this.lanes) {
            if (this.busy.has(lane))
                continue;
            let slot = [...this.slots].find(s => !s.job);
            if (!slot) {
                if (this.slots.size + this.retiring.size >= this.ceiling || now < this.growAt)
                    break;
                try {
                    slot = this.spawn();
                }
                catch {
                    this.failure();
                    break;
                }
                this.growAt = now + 15;
            }
            const job = jobs.shift();
            this.queued--;
            if (!jobs.length)
                this.lanes.delete(lane);
            this.busy.add(lane);
            slot.job = job;
            slot.worker.ref();
            this.counters.queueMs += now - job.submitted;
            this.counters.bytesIn += job.input.codes.byteLength;
            try {
                slot.worker.postMessage({ id: job.id, input: job.input }, [job.input.codes.buffer]);
            }
            catch {
                this.failure(slot);
                break;
            }
        }
        clearTimeout(this.timer);
        if (this.slots.size || this.queued) {
            this.timer = setTimeout(() => this.pump(), this.queued ? 15 : Math.min(250, idleMs));
            if (!this.queued)
                this.timer.unref();
        }
        else
            this.sampleAt = 0;
    }
    async dispose() {
        this.closed = true;
        clearTimeout(this.timer);
        this.drain();
        for (const slot of this.slots)
            this.retire(slot);
        await Promise.all(this.retiring);
    }
}
