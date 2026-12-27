import { test } from 'node:test'

// Only suites whose top-level journeys each own their profile opt in. Discovery
// records declarations (including generated matrices), never runs a test body.
// A direct node --test invocation still registers the whole suite as usual.
export function webCases(url) {
  const titles = []
  const collect = title => { titles.push(title) }
  return { titles, test: new URL(url).search === '?plan' ? collect : test }
}
