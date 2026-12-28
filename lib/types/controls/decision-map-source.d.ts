import type { DecisionValue } from './instrument-state.js';
declare const names: readonly ["id", "questionRevision", "addressee", "question", "context", "impact", "options", "key", "label", "recommendation", "events", "kind", "ref", "target", "answer", "remaining", "sourceRef", "selectedOptionKey", "history", "challenge", "personalConfirmation"];
type Field = typeof names[number];
export interface DecisionCollection {
    readonly id: string;
    readonly branch: string;
    readonly layout: 'monthly' | 'flat';
    readonly prefix: string;
    readonly extension: 'yaml' | 'yml';
}
export interface DecisionMapping {
    readonly workflowId: string;
    readonly source: string;
    readonly section?: string;
    readonly collection?: DecisionCollection;
    readonly rows: string;
    readonly revision: string;
    readonly fields: Readonly<Record<Field, string>>;
}
export interface DecisionMapRow {
    readonly workflowId: string;
    readonly decisionId: string;
    readonly source: string;
    readonly revision: number;
    readonly documentRevision?: number;
    readonly documentHash?: string;
    readonly firstSeen?: number;
    readonly episode: string;
    readonly value: DecisionValue & {
        readonly pending: boolean;
    };
    readonly proposal: {
        readonly ref: string;
        readonly hash: string;
    };
    readonly challenge?: string;
    readonly personalConfirmation?: boolean;
    readonly recommendedEligible: boolean;
}
export declare function parseMapping(input: unknown): DecisionMapping;
export interface Mark {
    key: string;
    hash: string;
    length: number;
    intakeLength?: number;
}
export declare function extractDecisions(text: string, mapping: DecisionMapping, previous: readonly Mark[]): {
    revision: number;
    hash: string;
    rows: DecisionMapRow[];
    marks: Mark[];
    diverged: boolean;
};
export interface DecisionLinks {
    readonly id: string;
    readonly intake: readonly string[];
    readonly dependsOn: readonly string[];
    readonly supersedes: readonly string[];
}
export declare function validateDecisionLinks(items: readonly DecisionLinks[]): void;
export declare function extractDecisionMember(text: string, mapping: DecisionMapping, relativePath: string, previous?: Mark): {
    row: DecisionMapRow;
    mark: Mark;
    diverged: boolean;
    links: DecisionLinks;
};
export {};
