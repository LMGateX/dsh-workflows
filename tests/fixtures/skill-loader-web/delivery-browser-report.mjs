import { basename } from 'node:path'

// The release runner must exercise every selected journey exactly once. A filtered
// development run still uses the native Playwright reporter, not this full-run gate.
export default class CompleteRun {
  onBegin(config, suite) {
    this.expected = config.projects.flatMap(project => project.testMatch)
    this.cases = suite.allTests()
  }
  onEnd(result) {
    if (result.status !== 'passed') return
    const files = new Set(this.cases.map(test => basename(test.location.file)))
    const missing = this.expected.filter(name => !files.has(name))
    const incomplete = this.cases.filter(test => test.expectedStatus !== 'passed'
      || test.results.length !== 1 || test.results[0].status !== 'passed')
    if (missing.length || incomplete.length || !this.cases.length) {
      console.error(`Incomplete Web proof: ${missing.length} missing suites; ${incomplete.length} incomplete cases`)
      return { status: 'failed' }
    }
  }
}
