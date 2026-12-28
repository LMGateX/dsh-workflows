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
  assert.deepEqual((await snapshot()).records.summary.decisionIssues, ["decisions.yaml"])
  await map({action:"unmap",workflowId:"flow",expectedRevision:1,operationId:"u"})
  assert.equal((await summary()).decisionSource,"unbound")
})

for (const feature of ["ticketProgress", "windows"]) test(`disabling ${feature} stops delivery reads and projections without detaching`, async t => {
  const display = { inputSummary: true }
  const f = await fixture(t, { initialPolicy: policy(undefined, { display }), known: true })
  const mapping = { workflowId: "flow", source: "delivery.md", section: "delivery", batch: "B", rows: "nodes",
    key: ["batch", "node"], revision: "revision", display: { stage: "events[].kind" },
    occupancy: { acquire: ["claimed"], retain: [], release: ["returned"], idle: [], overlay: [] } }
  const text = ["## delivery", "```json", JSON.stringify({ revision: 1, batch: "B",
    nodes: [{ node: "D1", events: [{ kind: "claimed" }] }] }), "```"].join("\n")
  let reads = 0
  f.ports.readDeliverySource = async () => { reads++; return { root: "/test", text } }
  const map = request => f.runtime.deliveryMap(caller("root"), "root", request, signal())
  const full = () => f.runtime.readObservedSession(operator, "root", signal())
  const compact = () => f.runtime.readInputProgress(operator, "root", signal())
  await map({action:"map", operationId:"bind", expectedRevision:0, mapping})
  assert.equal((await full()).deliveryMap.used, 1)
  assert.equal((await compact()).deliveryMap.used, 1)
  await f.save(policy(undefined, { display, [feature]: { enabled: false } }))
  const baseline = reads
  const hidden = [await full(), await compact()]
  assert.equal(reads, baseline)
  for (const view of hidden) assert.equal(view.deliveryMap, undefined)
  await assert.rejects(map({action:"mapped"}), {code:"access-denied"})
  assert.equal(reads, baseline)
  await f.save(policy(undefined, { display }))
  assert.equal((await full()).deliveryMap.used, 1)
})

test("disabled decision source stays unknown without reading or exposing the original", async t => {
  const settings = { display: { inputSummary: true }, ticketProgress: { enabled: false } }
  const f = await fixture(t, { initialPolicy: policy(undefined, settings), known: true })
  const map = args => f.runtime.deliveryMap(caller("root"), "root", {kind:"decisions", ...args}, signal())
  let reads = 0
  f.ports.readDeliverySource = async () => { reads++; return { root: "/test", text: "revision: 1\ndecisions: []" } }
  await map({action:"map", operationId:"b1", expectedRevision:0, mapping:{workflowId:"flow",source:"private.yaml"}})
  const full = () => f.runtime.readObservedSession(operator, "root", signal())
  assert.equal((await full()).records.summary.decisionSource, "current")
  await f.save(policy(undefined, { ...settings, pendingDecisions: { enabled:false } }))
  const baseline = reads
  const compact = await f.runtime.readInputProgress(operator, "root", signal())
  const list = (await f.runtime.readSummaries(operator,{sessions:[{sessionId:"root"}]},signal())).rows[0].summary
  for (const view of [await full(), compact, list]) {
    assert.equal(view.records.summary.decisionSource, "unknown")
    assert.doesNotMatch(JSON.stringify(view), /private.yaml/)
  }
  await assert.rejects(map({action:"mapped"}), {code:"access-denied"})
  assert.equal(reads, baseline)
})

test("a proposal keeps one notification identity across handoff and unrelated edits; reopening gets a new one", async t => {
  const f = await fixture(t, { initialPolicy: policy(), known: true })
  const q = { id: "Q", questionRevision: 1, addressee: "user", question: "Choose scope", events: [{kind:"proposed", ref:"p"}] }
  const data = { revision: 2, decisions: [q] }
  f.ports.readDeliverySource = async () => ({ root: "/test", text: JSON.stringify(data) })
  const bind = sid => f.runtime.deliveryMap(caller(sid), sid, { action:"map", kind:"decisions", operationId:"bind",
    expectedRevision:0, mapping:{ workflowId: sid, source:"choices.yaml" } }, signal())
  const episode = async sid => (await f.runtime.readObservedSession(operator, sid, signal())).records.decisions[0].episode
  await bind("root")
  const first = await episode("root")
  assert.match(first, /^[a-f0-9]{64}$/)
  data.revision++; data.decisions.push({ ...q, id: "unrelated" })
  await bind("other")
  assert.equal(await episode("other"), first)
  data.revision++; q.events.push({kind:"partial", target:"p", answer:"pilot", remaining:"later?", sourceRef:"m1"})
  assert.equal(await episode("other"), first)
  data.revision++; q.events.push({kind:"resolved", target:"p", answer:"pilot only", sourceRef:"m2"},
    {kind:"reopened", target:"p", ref:"p2", sourceRef:"m3"})
  assert.notEqual(await episode("other"), first)
})
