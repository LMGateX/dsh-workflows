import { type VersionedStorage } from './versioned-storage.js';
import { type OwnerDecisionPolicyState } from './recommendation-contract.js';
import type { InstrumentInstance } from './state.js';
type Source = {
    workflowId: string;
    source: string;
    collectionId?: string;
    revision: number | null;
    hash: string | null;
    status: string;
};
type Row = {
    workflowId: string;
    decisionId: string;
    revision: number;
    source: string;
    challenge?: string;
    personalConfirmation?: boolean;
    recommendedEligible: boolean;
    firstSeen?: number;
    documentRevision?: number;
    documentHash?: string;
    proposal: {
        hash: string;
    };
    value: {
        status: string;
        pending: boolean;
        recommendation?: string | null;
        options?: readonly {
            key: string;
            label: string;
        }[] | null;
        addressee?: {
            kind: string;
        } | null;
    };
};
export interface DocumentRecommendationInput {
    /** Trusted committed-input watermark from the owner Session. Missing evidence permits replay only. */
    userInput: {
        stamp: string;
        current: () => boolean;
    } | null;
    instance: InstrumentInstance;
    actorSessionId: string;
    policy: OwnerDecisionPolicyState | null;
    now?: () => number;
    view: {
        configuration: number;
        sources: readonly Source[];
        rows: readonly Row[];
    };
}
export declare const documentReceiptTableName: (instanceId: string) => string;
declare function parseState(value: unknown): {
    schemaVersion: 1;
    revision: number;
    instance: InstrumentInstance;
    grants: {
        workflowId: string;
        binding: string;
        epoch: string;
        version: number;
        hash: string;
        challenge: string;
        seen: string[];
        eligible: string[];
    }[];
    receipts: {
        collectionId?: string;
        command: {
            kind: "decisions";
            action: "adopt";
            workflowId: string;
            decisionId: string;
            operationId: string;
            documentRevision: number;
            questionRevision: number;
            optionKey: string;
            policyEpochId: string;
            policyRevision: number;
            challenge: string;
        };
        actorSessionId: string;
        policy: import("./recommendation-contract.js").OwnerDecisionPolicyEpoch;
        binding: string;
        documentHash: string;
        proposalHash: string;
        adoptedAt: number;
    }[];
};
export type DocumentReceiptState = ReturnType<typeof parseState>;
export declare const parseDocumentReceiptState: (value: unknown) => {
    schemaVersion: 1;
    revision: number;
    instance: InstrumentInstance;
    grants: {
        workflowId: string;
        binding: string;
        epoch: string;
        version: number;
        hash: string;
        challenge: string;
        seen: string[];
        eligible: string[];
    }[];
    receipts: {
        collectionId?: string;
        command: {
            kind: "decisions";
            action: "adopt";
            workflowId: string;
            decisionId: string;
            operationId: string;
            documentRevision: number;
            questionRevision: number;
            optionKey: string;
            policyEpochId: string;
            policyRevision: number;
            challenge: string;
        };
        actorSessionId: string;
        policy: import("./recommendation-contract.js").OwnerDecisionPolicyEpoch;
        binding: string;
        documentHash: string;
        proposalHash: string;
        adoptedAt: number;
    }[];
};
type Store = VersionedStorage<DocumentReceiptState>;
export declare function documentRecommendation(store: Store, input: DocumentRecommendationInput): Promise<{
    workflowId: string;
    challenge: string;
    policyEpochId: string;
    policyRevision: number;
}[]>;
/** Runtime serializes operator saves and reauthorizes the complete current source at recheck.
 * Never infer a human answer from chat text; the writer checks outstanding messages first. */
export declare function adoptDocumentRecommendation(store: Store, input: DocumentRecommendationInput & {
    recheck: () => Promise<DocumentRecommendationInput>;
}, value: unknown): Promise<{
    status: "adopted";
    replayed: boolean;
    receipt: {
        operationId: string;
        workflowId: string;
        decisionId: string;
        questionRevision: number;
        documentRevision: number;
        optionKey: string;
        policyEpochId: string;
        policyRevision: number;
        adoptedAt: number;
        documentHash: string;
        proposalHash: string;
    };
}>;
export {};
