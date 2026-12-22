import { parentPort } from 'node:worker_threads'
import { indexBatch, type IndexBatch } from '../controls/delivery-index-batch.js'

// Keep a continuous thread CPU counter: tiny kernels may be shorter than
// the OS accounting tick. Includes message handling, excludes startup.
let previous = process.threadCpuUsage()
parentPort!.on('message', ({ id, input }: { id: number; input: IndexBatch }) => {
  const start = performance.now()
  const result = indexBatch(input)
  const end = performance.now(), cpu = process.threadCpuUsage()
  const cpuUs = cpu.user + cpu.system - previous.user - previous.system
  previous = cpu
  parentPort!.postMessage({ id, result, start, end, cpuUs },
    [result.offsets.buffer as ArrayBuffer])
})
