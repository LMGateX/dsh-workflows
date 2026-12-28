import type { DecisionMapView } from './decision-map.js';
import type { InstrumentCurrentSnapshot, InstrumentSnapshot } from './instruments.js';
import type { InputProgressRecords } from './remote-contract.js';
type Snapshot = InstrumentSnapshot | InstrumentCurrentSnapshot;
/** Never interpret an empty or unreadable mapping as an answer, or consult the old ledger. */
export declare function decisionCounts(view?: DecisionMapView): {
    readonly decisionSource: "unknown" | "current" | "unbound";
    readonly pendingUserDecisionCount: number;
};
export declare function documentProgress(records: InputProgressRecords, view?: DecisionMapView): InputProgressRecords;
/** Preserve identity and access metadata, never previous business content or invented authors. */
export declare function documentRecords(records: Snapshot, view?: DecisionMapView, exclude?: (workflowId: string, localTicketId: string) => boolean): {
    workflows: ({
        history: readonly import("./instrument-state.js").Change<import("./instrument-state.js").WorkflowValue>[];
        value: {
            title: string;
            axes: never[];
        };
        workflowId: string;
        revision: number;
    } | {
        history?: {
            value: {
                title: string;
                axes: never[];
            };
            revision: number;
            recordedAt: number;
            author: import("./instrument-state.js").InstrumentAuthor;
            references: readonly string[];
            policySelection?: import("./recommendation-contract.js").DecisionPolicySelection;
        }[];
        value: {
            title: string;
            axes: never[];
        };
        revision: number;
        workflowId: string;
        provenance: import("./instruments.js").InstrumentCurrentProvenance;
    })[];
    taskReferences: ({
        value: {
            source: import("./instrument-state.js").TaskReferenceSource;
            locator: string;
            label?: string;
        };
        history: readonly import("./instrument-state.js").Change<import("./instrument-state.js").TaskReferenceValue>[];
        workflowId: string;
        localTicketId: string;
        revision: number;
        provenance?: Pick<import("./instruments.js").InstrumentCurrentProvenance, "author" | "recordedAt">;
    } | {
        value: {
            source: import("./instrument-state.js").TaskReferenceSource;
            locator: string;
            label?: string;
        };
        revision: number;
        workflowId: string;
        localTicketId: string;
        provenance: import("./instruments.js").InstrumentCurrentProvenance;
    })[];
    decisions: {
        workflowId: string;
        decisionId: string;
        source: string;
        revision: number;
        value: import("./instrument-state.js").DecisionValue & {
            readonly pending: boolean;
        };
        episode: string;
        history: never[];
        view: {
            read: boolean;
            hidden: boolean;
        };
        documentRevision: number | null;
    }[];
    tickets: never[];
    changes: never[];
    capabilities: {
        taskReferenceProgress: boolean;
        decisionRecommendationAdoption: boolean;
        taskReferences: true;
        storageVersions: readonly [1, 2, 3, 4, 5, 6];
        structuredDecisionResults: true;
    };
    summary: {
        countingScope: "instance" | "assignment";
        totalTaskReferences: number;
        totalTickets: number;
        statusCounts: never[];
        pendingDecisionCount: number;
        pendingForPrincipalCount: number;
        awaitingImplementationCount: number;
        decisionIssues?: string[];
        decisionSource: "unknown" | "current" | "unbound";
        pendingUserDecisionCount: number;
    };
    instance: import("./state.js").InstrumentInstance;
    revision: number;
    businessRevision: number;
    viewerRevision: number;
    scope: import("./instruments.js").InstrumentScope;
    focusedWorkflowId: string | null;
    historyCoverage?: {
        readonly checkpointRevision: number;
        readonly purged: boolean;
    };
} | {
    workflows: ({
        history: readonly import("./instrument-state.js").Change<import("./instrument-state.js").WorkflowValue>[];
        value: {
            title: string;
            axes: never[];
        };
        workflowId: string;
        revision: number;
    } | {
        history?: {
            value: {
                title: string;
                axes: never[];
            };
            revision: number;
            recordedAt: number;
            author: import("./instrument-state.js").InstrumentAuthor;
            references: readonly string[];
            policySelection?: import("./recommendation-contract.js").DecisionPolicySelection;
        }[];
        value: {
            title: string;
            axes: never[];
        };
        revision: number;
        workflowId: string;
        provenance: import("./instruments.js").InstrumentCurrentProvenance;
    })[];
    taskReferences: ({
        value: {
            source: import("./instrument-state.js").TaskReferenceSource;
            locator: string;
            label?: string;
        };
        history: readonly import("./instrument-state.js").Change<import("./instrument-state.js").TaskReferenceValue>[];
        workflowId: string;
        localTicketId: string;
        revision: number;
        provenance?: Pick<import("./instruments.js").InstrumentCurrentProvenance, "author" | "recordedAt">;
    } | {
        value: {
            source: import("./instrument-state.js").TaskReferenceSource;
            locator: string;
            label?: string;
        };
        revision: number;
        workflowId: string;
        localTicketId: string;
        provenance: import("./instruments.js").InstrumentCurrentProvenance;
    })[];
    decisions: {
        workflowId: string;
        decisionId: string;
        source: string;
        revision: number;
        value: import("./instrument-state.js").DecisionValue & {
            readonly pending: boolean;
        };
        episode: string;
        history: never[];
        view: {
            read: boolean;
            hidden: boolean;
        };
        documentRevision: number | null;
    }[];
    tickets: never[];
    changes: never[];
    capabilities: {
        taskReferenceProgress: boolean;
        decisionRecommendationAdoption: boolean;
        taskReferences: true;
        storageVersions: readonly [1, 2, 3, 4, 5, 6];
        structuredDecisionResults: true;
    };
    summary: {
        countingScope: "instance" | "assignment";
        totalTaskReferences: number;
        totalTickets: number;
        statusCounts: never[];
        pendingDecisionCount: number;
        pendingForPrincipalCount: number;
        awaitingImplementationCount: number;
        decisionIssues?: string[];
        decisionSource: "unknown" | "current" | "unbound";
        pendingUserDecisionCount: number;
    };
    revision: number;
    instance: import("./state.js").InstrumentInstance;
    scope: import("./instruments.js").InstrumentScope;
    businessRevision: number;
    viewerRevision: number;
    focusedWorkflowId: string | null;
};
export {};
