import { readFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { resourceProbe } from '../../lib/compute/resources.js'

const MiB = 1024 ** 2

function pressure(resource) {
  if (process.platform !== 'linux') return 0
  try {
    const source = readFileSync('/proc/pressure/' + resource, 'utf8')
    return Number(/^some avg10=([0-9.]+)/m.exec(source)?.[1] ?? 0)
  } catch { return 0 } // PSI is optional. CPU quota and available memory are independent.
}

function sampler() {
  const read = resourceProbe()
  return () => ({ ...read(), io: pressure('io'), memory: pressure('memory') })
}

// One ceiling per invocation, not a fixed worker count. The memory reading is
// remaining headroom, so charge only additional jobs against that budget.
export function admission({ maximum = process.env.DSH_TEST_MAX_JOBS ?? 48, memoryMiB = 960 } = {}) {
  if (!/^[1-9][0-9]*$/.test(String(maximum)) || !Number.isSafeInteger(Number(maximum))) {
    throw new Error('DSH_TEST_MAX_JOBS must be a positive integer')
  }
  let target = 2, cool = 0
  return ({ parallelism, quota, idle, bytes, io, memory }, running) => {
    const cores = Math.min(parallelism, quota)
    const ceiling = Math.min(Number(maximum), Math.max(1, Math.floor(0.75 * cores)))
    // Leave a reserve even on small machines. PSI is percent time stalled, not bandwidth.
    const reserve = Math.min(2048, Math.max(256, cores * 64))
    const spare = Math.floor((bytes / MiB - reserve) / memoryMiB)
    if (idle <= 0.25 || io >= 10 || memory >= 2 || spare < 0) {
      target = 1; cool = 0
      return 0
    }
    if (idle < 0.32 || io >= 5 || memory >= 1) {
      target = Math.max(1, Math.floor(target * 0.75)); cool = 0
    } else if (++cool >= 2) {
      target += Math.max(1, Math.min(4, Math.floor(cores * (idle - 0.25) / 4)))
      cool = 0
    }
    target = Math.min(target, ceiling, Math.max(1, running + spare))
    return target
  }
}

export async function runPool(jobs, execute, options = {}) {
  if (!jobs.length) throw new Error('Empty test plan')
  const { sample = sampler(), interval = 1000, waitLimit = 120_000, label = 'tests',
    log = console.error, signal } = options
  const decide = admission(options)
  const started = performance.now()
  const failures = [], active = new Set()
  let cursor = 0, peak = 0, previous, blockedAt, timer
  // Only admission changes. Never preempt a profile mid-upgrade or retry a failed case.
  return new Promise((resolve, reject) => {
    function pump() {
      if (!signal?.aborted && cursor < jobs.length) {
        while (cursor < jobs.length && active.size < previous) {
          const job = jobs[cursor++]
          const task = Promise.resolve().then(() => execute(job, signal)).catch(error => {
            failures.push(error)
            log(`[${label}] failed: ${job.name ?? job}: ${error.stack ?? error}`)
          }).finally(() => { active.delete(task); pump() })
          active.add(task)
          peak = Math.max(peak, active.size)
        }
      }
      if (active.size || (!signal?.aborted && cursor < jobs.length)) return
      clearInterval(timer)
      const elapsed = ((performance.now() - started) / 1000).toFixed(1)
      log(`[${label}] ${cursor}/${jobs.length} jobs, peak ${peak}, ${elapsed}s`)
      if (signal?.aborted) reject(signal.reason)
      else if (failures.length) reject(new AggregateError(failures, `${failures.length} test jobs failed`))
      else resolve({ peak, completed: cursor })
    }
    function adjust() {
      if (cursor === jobs.length) return
      const metrics = sample()
      const size = decide(metrics, active.size)
      if (size !== previous) {
        log(`[${label}] limit=${size} active=${active.size} queued=${jobs.length - cursor} cpu=${Math.round(100 * (1 - metrics.idle))}% available=${Math.round(metrics.bytes / MiB)}MiB io=${metrics.io}%`)
        previous = size
      }
      const now = performance.now()
      blockedAt = size || active.size ? undefined : blockedAt ?? now
      if (blockedAt !== undefined && now - blockedAt >= waitLimit) {
        clearInterval(timer)
        reject(new Error('Resource pressure persisted; queued tests did not run'))
        return
      }
      pump()
    }
    timer = setInterval(adjust, interval)
    adjust()
  })
}

export function runNode(args, options) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { stdio: 'inherit', ...options })
    child.once('error', reject)
    child.once('close', (code, signal) => {
      if (code === 0) resolve()
      else reject(new Error(`Node exited with ${signal ?? code}`))
    })
  })
}
