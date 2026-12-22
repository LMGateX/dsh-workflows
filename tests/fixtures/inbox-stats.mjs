// Nearest rank P95, arithmetic median. Keep full precision for gating.
export function summarize(samples) {
  const sorted = samples.toSorted((a, b) => a - b)
  const n = sorted.length, middle = Math.floor(n / 2)
  return { median: (sorted[middle] + sorted[n - 1 - middle]) / 2,
    p95: sorted[Math.ceil(0.95 * n) - 1], max: sorted[n - 1] }
}

export function clock() {
  const cpu = process.threadCpuUsage(), start = performance.now()
  return () => {
    const wall = performance.now() - start, used = process.threadCpuUsage(cpu)
    return { wall, cpu: (used.user + used.system) / 1000 }
  }
}
