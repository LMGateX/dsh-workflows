import { type ProposalEvent } from './delivery-proposals.js';
export interface Handle {
    workflowId: string;
    localTicketId: string;
}
declare const roles: readonly ["owner", "coordinator", "producer", "reviewer", "integrator", "assistant"];
interface Delegation {
    role: typeof roles[number];
    memberRef: string;
    delegationRef: string;
    delegationVersion: string;
    scopeRef: string;
}
interface Observation {
    exceptionId: string;
    actionRef: string;
    causeRef: string;
    producerRef?: string;
    consumerRef: string;
    returnWhen?: {
        kind: string;
        ref: string;
    };
    assertionRef: string;
    evidenceRef: string;
    observation: 'gap' | 'supply' | 'received' | 'rechecked';
    result?: 'passed' | 'failed';
    versionRef?: string;
    review?: {
        comparisonRef: string;
        axisRef: string;
        causeRef: string;
        impactRef: string;
        dispositionRef: string;
    };
    start?: {
        slot: string;
        revision: number;
        runId: string;
        eventRef: string;
    };
}
export interface Report extends Observation {
    authorRef: string;
    at: number;
    revision: number;
    activeRunId?: string;
    leadRecheck?: true;
}
export declare function selfPassed(report: Report, leadRef?: string): boolean;
export interface Link extends Delegation {
    handle: Handle;
    /** Absent on historical delegations that predate source verification. */
    taskSource?: string;
    epoch: number | 'delegation';
    slot: string;
    revision: number;
    authorRef: string;
    linkedAt: number;
    reports: Report[];
    proposals?: ProposalEvent[];
    closed?: {
        action: 'supersede' | 'end';
        at: number;
        authorRef: string;
    };
}
interface RunEdge {
    at: number;
    observedAt: number;
}
export interface Run {
    memberRef: string;
    runId: string;
    start?: RunEdge & {
        linkIndex?: number;
    };
    end?: RunEdge & {
        stopReason?: string;
    };
    conflict?: true;
}
export interface ResponsibilityState {
    links: Link[];
    runs: Run[];
}
export declare function emptyResponsibilities(): ResponsibilityState;
export declare function fail(code?: string): never;
export declare function parseHandle(input: unknown): Handle;
export declare function same(a: Handle, b: Handle): boolean;
/** Validate transitions as well as shape: a supersede must have exactly one successor. */
export declare function validateResponsibilities(input: unknown, schema?: number, leadRef?: string): input is ResponsibilityState;
export {};
