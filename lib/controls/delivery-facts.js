import { createModelOutput, jsonBytes, MODEL_READ_LIMIT } from './model-output.js';
import { parseHandle, same } from './delivery-responsibility.js';
import { ControlsError, invalid, record } from './validation.js';
const pages = createModelOutput();
// Match the original operator view: only the last observation explicitly bound
// to this link. Never infer one from a name, a current session, or adjacent mail.
function storedRuns({ links, runs }) {
    const byLink = new Map();
    for (const run of runs) {
        const link = run.start?.linkIndex === undefined ? undefined : links[run.start.linkIndex];
        if (link && (byLink.get(link)?.start?.at ?? -1) < run.start.at)
            byLink.set(link, run);
    }
    return (link) => {
        const run = byLink.get(link);
        if (!run?.start)
            return {};
        if (run.conflict)
            return { runConflict: true };
        return { runId: run.runId, startedAt: run.start.at, observedAt: (run.end ?? run.start).observedAt,
            ...(run.end && { endedAt: run.end.at }), ...(run.end?.stopReason && { stopReason: run.end.stopReason }) };
    };
}
/** Operator-only export by exact historical handle. No task lookup, live roster,
 * derived status or permission inference. Each page resumes at an event boundary. */
export function readEvidence(doc, principal, scopeFingerprint, raw) {
    record(raw, 'evidence', ['action', 'handle', 'cursor']);
    const handle = parseHandle(raw.handle);
    const { instrumentInstanceId: instanceId, ownerSessionId: callerSessionId, workspaceId } = doc.identity;
    const binding = { instanceId, callerSessionId, workspaceId, principal, scopeFingerprint };
    const { grantRevision } = doc.grant;
    let index = 0, offset = 0;
    if (raw.cursor !== undefined) {
        if (typeof raw.cursor !== 'string')
            invalid('invalid evidence cursor');
        try {
            ;
            [index, offset] = JSON.parse(pages.readPageCursor(binding, handle, doc.revision, raw.cursor));
        }
        catch {
            throw new ControlsError('revision-conflict', 'Reopen the evidence from its first page.');
        }
    }
    const observation = storedRuns(doc.responsibility);
    const history = [];
    const links = doc.responsibility.links.filter(link => same(handle, link.handle));
    // Reserve the envelope and the authenticated continuation before admitting data.
    let remaining = MODEL_READ_LIMIT - 4096 - 128;
    const page = () => {
        if (!history.length)
            invalid('oversized historical event');
        return { grantRevision, history, next: pages.pageCursor(binding, handle, doc.revision, JSON.stringify([index, offset])) };
    };
    for (; index < links.length; index++, offset = 0) {
        const { epoch: _epoch, taskSource: _source, reports, proposals = [], ...fields } = links[index];
        const row = { ...fields, ...observation(links[index]), historyId: String(index), reports: [], proposals: [] };
        remaining -= jsonBytes(row) + 1;
        if (remaining < 0)
            return page();
        for (; offset < reports.length + proposals.length; offset++) {
            const report = reports[offset];
            const proposal = proposals[offset - reports.length];
            const event = report ?? proposal;
            remaining -= jsonBytes(event) + 1;
            if (remaining < 0) {
                if (row.reports.length || row.proposals.length)
                    history.push(row);
                return page();
            }
            if (report) {
                const { activeRunId: _private, ...visible } = report;
                row.reports.push(visible);
            }
            else
                row.proposals.push(proposal);
        }
        history.push(row);
    }
    return { grantRevision, history, next: null };
}
