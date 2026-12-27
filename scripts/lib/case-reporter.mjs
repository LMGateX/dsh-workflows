// Keep Node's own spec output. Consume structured events separately so warnings,
// console output and locale can never change the aggregate pass count.
export default async function* report(events) {
  const names = []
  for await (const { type, data } of events) {
    if ((type === 'test:pass' || type === 'test:fail') && data.nesting === 0) names.push(data.name)
    if (type === 'test:summary' && !data.file) {
      yield JSON.stringify({ success: data.success, counts: data.counts, names })
    }
  }
}
