import type { DeliveryContext, Handle, ResponsibilityState } from './delivery-responsibility.js';
export declare function responsibilityFacts(state: ResponsibilityState, ctx: DeliveryContext): {
    rows: {
        progress?: {} | null;
        pending: boolean;
        lastGeneration?: number;
        handle: {
            workflowId: string;
            localTicketId: string;
        };
        generation: number | null;
        held: boolean;
        links: ({
            running: boolean | null;
            runConflict?: never;
            handle: Handle;
            epoch: number;
            slot: string;
            revision: number;
            authorRef: string;
            linkedAt: number;
            closed?: {
                action: "supersede" | "end";
                at: number;
                authorRef: string;
            };
            role: "owner" | "coordinator" | "producer" | "reviewer" | "integrator" | "assistant";
            memberRef: string;
            delegationRef: string;
            delegationVersion: string;
            scopeRef: string;
        } | {
            running: boolean | null;
            runConflict: boolean;
            handle: Handle;
            epoch: number;
            slot: string;
            revision: number;
            authorRef: string;
            linkedAt: number;
            closed?: {
                action: "supersede" | "end";
                at: number;
                authorRef: string;
            };
            role: "owner" | "coordinator" | "producer" | "reviewer" | "integrator" | "assistant";
            memberRef: string;
            delegationRef: string;
            delegationVersion: string;
            scopeRef: string;
        } | {
            running: boolean | null;
            stopReason?: string;
            endedAt?: number;
            startedAt?: number;
            runId: string;
            observedAt: number;
            runConflict?: never;
            handle: Handle;
            epoch: number;
            slot: string;
            revision: number;
            authorRef: string;
            linkedAt: number;
            closed?: {
                action: "supersede" | "end";
                at: number;
                authorRef: string;
            };
            role: "owner" | "coordinator" | "producer" | "reviewer" | "integrator" | "assistant";
            memberRef: string;
            delegationRef: string;
            delegationVersion: string;
            scopeRef: string;
        })[];
        history: ({
            generation: number | null;
            exceptions: {
                nextRef?: string;
                returnWhen?: {
                    kind: string;
                    ref: string;
                };
                consumerRef?: string;
                producerRef?: string;
                slot: string;
                firstAt: number;
                updatedAt: number;
                status: string;
                source: string;
                authorRef: string;
                at: number;
                revision: number;
                exceptionId: string;
                actionRef: string;
                causeRef: string;
                assertionRef: string;
                evidenceRef: string;
                observation: "gap" | "supply" | "received" | "rechecked";
                result?: "passed" | "failed";
                versionRef?: string;
            }[];
            runConflict?: never;
            handle: Handle;
            epoch: number;
            slot: string;
            revision: number;
            authorRef: string;
            linkedAt: number;
            closed?: {
                action: "supersede" | "end";
                at: number;
                authorRef: string;
            };
            role: "owner" | "coordinator" | "producer" | "reviewer" | "integrator" | "assistant";
            memberRef: string;
            delegationRef: string;
            delegationVersion: string;
            scopeRef: string;
        } | {
            generation: number | null;
            exceptions: {
                nextRef?: string;
                returnWhen?: {
                    kind: string;
                    ref: string;
                };
                consumerRef?: string;
                producerRef?: string;
                slot: string;
                firstAt: number;
                updatedAt: number;
                status: string;
                source: string;
                authorRef: string;
                at: number;
                revision: number;
                exceptionId: string;
                actionRef: string;
                causeRef: string;
                assertionRef: string;
                evidenceRef: string;
                observation: "gap" | "supply" | "received" | "rechecked";
                result?: "passed" | "failed";
                versionRef?: string;
            }[];
            runConflict: boolean;
            handle: Handle;
            epoch: number;
            slot: string;
            revision: number;
            authorRef: string;
            linkedAt: number;
            closed?: {
                action: "supersede" | "end";
                at: number;
                authorRef: string;
            };
            role: "owner" | "coordinator" | "producer" | "reviewer" | "integrator" | "assistant";
            memberRef: string;
            delegationRef: string;
            delegationVersion: string;
            scopeRef: string;
        } | {
            generation: number | null;
            exceptions: {
                nextRef?: string;
                returnWhen?: {
                    kind: string;
                    ref: string;
                };
                consumerRef?: string;
                producerRef?: string;
                slot: string;
                firstAt: number;
                updatedAt: number;
                status: string;
                source: string;
                authorRef: string;
                at: number;
                revision: number;
                exceptionId: string;
                actionRef: string;
                causeRef: string;
                assertionRef: string;
                evidenceRef: string;
                observation: "gap" | "supply" | "received" | "rechecked";
                result?: "passed" | "failed";
                versionRef?: string;
            }[];
            stopReason?: string;
            endedAt?: number;
            startedAt?: number;
            runId: string;
            observedAt: number;
            runConflict?: never;
            handle: Handle;
            epoch: number;
            slot: string;
            revision: number;
            authorRef: string;
            linkedAt: number;
            closed?: {
                action: "supersede" | "end";
                at: number;
                authorRef: string;
            };
            role: "owner" | "coordinator" | "producer" | "reviewer" | "integrator" | "assistant";
            memberRef: string;
            delegationRef: string;
            delegationVersion: string;
            scopeRef: string;
        })[];
        l0: {
            targetRef: string;
            reason: string;
        } | {
            reason: string;
            targetRef?: never;
        };
        exceptions: {
            nextRef?: string;
            returnWhen?: {
                kind: string;
                ref: string;
            };
            consumerRef?: string;
            producerRef?: string;
            slot: string;
            firstAt: number;
            updatedAt: number;
            status: string;
            source: string;
            authorRef: string;
            at: number;
            revision: number;
            exceptionId: string;
            actionRef: string;
            causeRef: string;
            assertionRef: string;
            evidenceRef: string;
            observation: "gap" | "supply" | "received" | "rechecked";
            result?: "passed" | "failed";
            versionRef?: string;
        }[];
    }[];
    members: ({
        runConflict?: never;
        memberRef: string;
        name: string;
        running: boolean | null;
    } | {
        runConflict: boolean;
        memberRef: string;
        name: string;
        running: boolean | null;
    } | {
        stopReason?: string;
        endedAt?: number;
        startedAt?: number;
        runId: string;
        observedAt: number;
        runConflict?: never;
        memberRef: string;
        name: string;
        running: boolean | null;
    })[];
    asOf: number;
    coverage: "complete" | "partial";
    counts: {
        held: number;
        running: number;
        runningOwners: number;
        unlinked: number;
        noReturn: number;
        pending: number;
    };
    next: null;
};
export declare function readResponsibilities(state: ResponsibilityState, ctx: DeliveryContext, request: unknown): unknown;
