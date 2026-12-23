import assert from 'node:assert/strict'

// Count plugin supply separately from DSH 0.4's quotation of historical tool
// results. Validate against the actual replacement event, not text markers in
// a user message. Keep the summary and all other blocks in the assertion.
export function withoutRecent(session, request) {
  const messages = request.messages.map(message => {
    if (message.role !== 'user' || message.source?.kind !== 'compact-checkpoint') return message
    const event = session.ownEvents().find(e => e.type === 'user/message' && e.data.id === message.id)
    assert.equal(event.surfaceOp.op, 'replace')
    const summary = session.eventAt(event.sourceEventSeqs[1])
    assert.equal(summary.type, 'compaction/summary')
    assert.equal(summary.seq + 1, event.seq)
    assert.equal(summary.data.compactionId, message.source.compactionId)
    assert.deepEqual(summary.data.shadowedRange, { start: event.surfaceOp.startSeq, end: event.surfaceOp.endSeq })
    assert.deepEqual(event.data.content, message.content)
    assert.deepEqual(message.content.slice(1, -1), summary.data.summary)
    const tail = message.content.at(-1)
    if (tail.text === '</compacted-summary>') return message
    assert.match(tail.text, /^<\/compacted-summary>\n\n<recent-messages>\n[\s\S]+\n<\/recent-messages>$/)
    return { ...message, content: [...message.content.slice(0, -1), { type: 'text', text: '</compacted-summary>' }] }
  })
  return { ...request, messages }
}
