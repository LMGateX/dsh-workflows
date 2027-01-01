import { parentPort } from 'node:worker_threads'
import { indexBatch } from '../controls/delivery-index-batch.js'
import { ControlsError } from '../controls/validation.js'
import type { ComputeInput, ComputeOutput } from './task.js'

// Keep a continuous thread CPU counter: tiny kernels may be shorter than
// the OS accounting tick. Includes message handling, excludes startup.
let previous = process.threadCpuUsage()
parentPort!.on('message', async ({ id, input }: { id: number; input: ComputeInput }) => {
  const start = performance.now()
  let result: ComputeOutput
  if (input.kind === 'delivery') {
    // Keep YAML and projection code off the inbox-only startup path.
    const { extractDelivery } = await import('../controls/delivery-map-source.js')
    try {
      result = { kind: 'delivery', value: extractDelivery(input.text, input.mapping, input.legacyPause) }
    } catch (error) {
      // Only mechanical diagnostics cross the boundary, never YAML exceptions or stacks.
      const message = error instanceof ControlsError && error.code === 'invalid-input' && /^[a-zA-Z0-9 ._-]{1,160}$/u.test(error.message)
        ? error.message : 'invalid delivery data'
      result = { kind: 'invalid-input', message }
    }
  } else result = indexBatch(input)
  const end = performance.now(), cpu = process.threadCpuUsage()
  const cpuUs = cpu.user + cpu.system - previous.user - previous.system
  previous = cpu
  parentPort!.postMessage({ id, result, start, end, cpuUs },
    result.kind === 'inbox-index' ? [result.offsets.buffer as ArrayBuffer] : [])
})
