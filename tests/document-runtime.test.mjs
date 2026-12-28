import assert from "node:assert/strict"
import test from "node:test"
import { fixture, caller, operator, policy, signal } from "./fixtures/runtime-host.mjs"

test("only the mapped decision document drives all current views; remapping cannot resurrect a session ledger", async t => {
  const f = await fixture(t, { initialPolicy: policy(undefined,{display:{inputSummary:true}}), known: true })
  const q = { id: "Q1", questionRevision: 1, addressee: "user", question: "Choose scope", events: [{kind: "proposed", ref: "p1"}] }
  let text = JSON.stringify({revision: 1, decisions:[q]})
  f.ports.readDeliverySource = async () => ({root: "/test", text})
  const map = args => f.runtime.deliveryMap(caller("root"), "root", {kind:"decisions", ...args}, signal())
  await map({action:"map", operationId:"b1", expectedRevision:0, mapping:{workflowId:"flow",source:"decisions.yaml"}})
  const snapshot = () => f.runtime.readObservedSession(operator, "root", signal())
  const summary = async () => (await f.runtime.readSummaries(operator,{sessions:[{sessionId:"root"}]},signal())).rows[0].summary.records.summary
  const compact = async () => (await f.runtime.readInputProgress(operator,"root",signal())).records.summary
  assert.equal((await snapshot()).records.decisions[0].decisionId,"Q1")
  assert.equal((await summary()).pendingUserDecisionCount, 1)
  assert.equal((await compact()).pendingUserDecisionCount, 1)
  q.events.push({kind:"resolved",target:"p1",sourceRef:"answer1",answer:"Only pilot"})
  text = JSON.stringify({revision:2,decisions:[q]})
  assert.equal((await snapshot()).records.summary.pendingUserDecisionCount,0)
  assert.equal((await compact()).pendingUserDecisionCount,0)
  assert.equal((await summary()).pendingUserDecisionCount,0)
  text = "bad"
  assert.equal((await summary()).decisionSource,"unknown")
  assert.equal((await compact()).decisionSource,"unknown")
  assert.equal((await snapshot()).records.summary.decisionSource,"unknown")
  await map({action:"unmap",workflowId:"flow",expectedRevision:1,operationId:"u"})
  assert.equal((await summary()).decisionSource,"unbound")
})
