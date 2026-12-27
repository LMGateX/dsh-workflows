import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { basename } from 'node:path'

export function checkCoverage(expected, completed) {
  assert.ok(expected.length && expected.length === new Set(expected).size, 'Empty or duplicate Web coverage plan')
  assert.deepEqual(completed.toSorted(), expected.toSorted(), 'Web coverage changed during the run')
}

// Discovery checks suite presence. Each shard reports only executed, passing IDs;
// the launcher reconciles the union with the discovery snapshot after all exits.
export default class CompleteRun {
  onBegin(config, suite) {
    this.tests = suite.allTests()
    this.shard = config.shard
    this.expected = config.projects.flatMap(project => project.testMatch)
  }
  async onEnd(result) {
    if (result.status !== 'passed') return
    const files = new Set(this.tests.map(test => basename(test.location.file)))
    const missing = this.shard ? [] : this.expected.filter(name => !files.has(name))
    const incomplete = process.env.DSH_TEST_DISCOVERY === '1' ? [] : this.tests.filter(test =>
      test.expectedStatus !== 'passed' || test.results.length !== 1 || test.results[0].status !== 'passed')
    if (missing.length || incomplete.length || !this.tests.length) {
      console.error(`Incomplete Web proof: ${missing.length} missing suites; ${incomplete.length} incomplete cases`)
      return { status: 'failed' }
    }
    if (process.env.DSH_TEST_RECEIPT) {
      await writeFile(process.env.DSH_TEST_RECEIPT, JSON.stringify(this.tests.map(test => test.id)), { flag: 'wx' })
    }
  }
}
