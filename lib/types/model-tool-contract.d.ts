import type { ParameterSchemaSpec } from '@deepseek-ai/dsh-tools';
import { ControlsError } from './controls/validation.js';
import { type TeamReport } from './controls/remote-contract.js';
type TeamFence = {
    readonly taskId: string;
    readonly generation: number;
    readonly taskRevision: number;
};
export type TeamRequest = {
    readonly action: 'status';
    readonly taskId: string;
} | (TeamFence & {
    readonly action: 'link';
    readonly workflowId: string;
    readonly localTicketId: string;
}) | (TeamFence & {
    readonly action: 'unlink';
    readonly linkId: string;
}) | (TeamFence & {
    readonly action: 'report';
    readonly linkId: string;
    readonly modeToken: string;
    readonly expectedReportRevision: number;
    readonly report: TeamReport;
});
export declare function parseTeamRequest(value: unknown): TeamRequest;
/** Publicly discoverable query vocabulary; it describes shape, not caller access. */
export declare const RECORD_QUERY_KINDS: readonly ["workflow", "ticket", "task-reference", "decision", "status-count", "window-ticket", "window-execution", "worktree-binding", "worktree-observation", "resource", "native-execution", "pending-release", "native-stop", "capability", "health"];
export type RecordQueryKind = (typeof RECORD_QUERY_KINDS)[number];
declare const recordInputDiagnostics: {
    readonly 'decision-query': "request.query accepts only kind (omit or use decision), workflowId, recordId, target, limit and cursor; omit query to list decisions.";
    readonly 'decision-target': "request.query.target must contain only workflowId and decisionId.";
    readonly 'query-shape': "request.query must be an object with kind and optional workflowId, recordId, target, limit and cursor. Omit query entirely to read the overview.";
    readonly 'query-kind': string;
    readonly workflowId: "request.query.workflowId must be a string.";
    readonly recordId: "request.query.recordId must be a string; legacy composite record IDs remain accepted.";
    readonly cursor: "request.query.cursor must be the opaque string returned by the previous page. Keep the same query filters.";
    readonly limit: "request.query.limit must be an integer from 1 to 100; omit it or use null for the default 20.";
    readonly 'target-conflict': "request.query.target cannot be combined with request.query.workflowId or request.query.recordId; choose one selector form.";
    readonly 'target-kind': "request.query.target is supported for workflow, ticket, task-reference, window-ticket, pending-release, decision and status-count. For other kinds, omit target and use the supported query fields.";
    readonly 'target-shape': "request.query.target must be an object with workflowId and only the matching kind-specific field: localTicketId for ticket, task-reference, window-ticket or pending-release; decisionId for decision; axisKey for status-count.";
    readonly 'target-workflowId': "request.query.target.workflowId must be a nonempty string without NUL.";
    readonly 'target-localTicketId': "request.query.target.localTicketId must be a nonempty string without NUL.";
    readonly 'target-decisionId': "request.query.target.decisionId must be a nonempty string without NUL.";
    readonly 'target-axisKey': "request.query.target.axisKey must be a nonempty string without NUL.";
};
/** Model-only rejection from static shape checks. Never accepts raw exception text. */
export declare class RecordRequestError extends ControlsError {
    constructor(problem: keyof typeof recordInputDiagnostics);
}
export declare function isRecordQueryKind(value: unknown): value is RecordQueryKind;
interface RecordPageQuery {
    readonly kind: RecordQueryKind;
    readonly workflowId?: string;
    readonly recordId?: string;
    readonly cursor?: string;
    readonly limit: number;
}
/** Shapes and compatibility defaults only; callers must still authorize every actual read. */
export declare function parseRecordReadQuery(value: unknown): RecordPageQuery | undefined;
export declare function parseDecisionReadQuery(value: unknown): RecordPageQuery;
export declare const recordToolParameters: ParameterSchemaSpec;
export declare const decisionToolParameters: ParameterSchemaSpec;
/** Only static, recognized action and field names can enter model diagnostics. */
export declare function recordCommandShape(command: unknown, decisionOnly?: boolean): string;
export declare function modelToolDescription(name: string, purpose: string): string;
export declare function modelToolHelp(name: string, purpose: string): string | undefined;
export {};
