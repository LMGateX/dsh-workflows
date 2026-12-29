import { type DeliveryRuntimeFacts } from './delivery-runtime.js';
import { type ProposalEvent } from './delivery-proposals.js';
import type { Original } from './delivery-inbox-source.js';
export { readResponsibilities, responsibilityFacts } from './delivery-facts.js';
export interface Handle {
    workflowId: string;
    localTicketId: string;
}
export interface Member {
    memberRef: string;
    name: string;
    running: boolean | null;
    runId?: string;
    startedAt?: number;
    endedAt?: number;
    stopReason?: string;
}
/** The caller supplies only authority-checked handles and creation-bound identities. */
export interface DeliveryContext {
    actorRef: string;
    coordinator: boolean;
    leadRef?: string;
    scopeToken?: string;
    handles: readonly Handle[];
    /** Private resolver for the verified cut. Never accepted from a request. */
    taskSource: (handle: Handle) => string | undefined;
    inspectHistory?: boolean;
    members: readonly Member[];
    known: boolean;
    running: number;
    now: number;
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
export interface InboxResponsibility extends DeliveryRuntimeFacts {
    readonly instanceId: string;
    readonly state: ResponsibilityState;
}
export interface MailLink extends Handle {
    slot: string;
    role: Link['role'];
    revision: number;
    delegationVersion: string;
}
/** Only explicit delegation intervals on independently authorized handles can be joined.
 * Neither receipt time nor an adjacent run proves authorship. */
export declare function mailResponsibilities({ state, context, members, instanceId }: InboxResponsibility): (row: Original) => MailLink[] | undefined;
/** Links are append-only. Bind a start once, not when a possibly late end arrives. */
export declare function observeResponsibilityRuns(state: ResponsibilityState, ctx: DeliveryContext): boolean;
export declare function fail(code?: string): never;
export declare function parseHandle(input: unknown): Handle;
export declare function same(a: Handle, b: Handle): boolean;
export declare function matchesSource(link: Link, ctx: DeliveryContext): boolean;
export declare function currentLink(link: Link): boolean;
export declare function strict<T>(work: () => T): T;
/** A replay skips changeResponsibility, but must not skip current member authorization. */
export declare function assertReportScope(state: ResponsibilityState, ctx: DeliveryContext, request: unknown): void;
export declare function changeResponsibility(state: ResponsibilityState, ctx: DeliveryContext, request: unknown): unknown;
/** Validate transitions as well as shape: a supersede must have exactly one successor. */
export declare function validateResponsibilities(input: unknown, schema?: number, leadRef?: string): input is ResponsibilityState;
