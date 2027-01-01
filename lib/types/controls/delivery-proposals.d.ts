import { type Link } from './delivery-responsibility.js';
type Command = Record<string, unknown>;
declare function payload(cmd: Command): {
    readonly action: "delivery";
    readonly stage: "decision" | "proposal";
    readonly state: "unknown" | "received" | "sent";
    readonly eventRef: string;
    readonly decision?: never;
    readonly scopeRef?: never;
    readonly basisRef?: never;
    readonly conditionRef?: never;
    readonly proposalRef?: never;
    readonly roleNeed?: never;
    readonly recheckRef?: never;
    readonly returnWhen?: never;
} | {
    readonly action: "decide";
    readonly decision: "return" | "approve" | "refer";
    readonly scopeRef: string;
    readonly basisRef: string;
    readonly conditionRef: string;
    readonly stage?: never;
    readonly state?: never;
    readonly eventRef?: never;
    readonly proposalRef?: never;
    readonly roleNeed?: never;
    readonly recheckRef?: never;
    readonly returnWhen?: never;
} | {
    readonly action: "propose";
    readonly proposalRef: string;
    readonly roleNeed: string;
    readonly scopeRef: string;
    readonly basisRef: string;
    readonly recheckRef: string;
    readonly returnWhen: {
        readonly kind: string;
        readonly ref: string;
    };
    readonly stage?: never;
    readonly state?: never;
    readonly eventRef?: never;
    readonly decision?: never;
    readonly conditionRef?: never;
};
export type ProposalEvent = ReturnType<typeof payload> & {
    exceptionId: string;
    exceptionRevision: number;
    revision: number;
    at: number;
    authorRef: string;
};
export declare function validateProposals(link: Link, leadRef?: string): void;
export {};
