/** Match only names owned by this bundle's verified collaboration surface. */
export declare function isCollaborationToolName(name: string): boolean;
export type ReplayScope = 'silent' | {
    readonly names: readonly string[];
    readonly passive?: boolean;
    readonly prior: ReadonlySet<number>;
};
export type DeclarationScope = ReplayScope | {
    readonly names: readonly string[];
    readonly auxiliary: true;
};
/** Exact, emitted SDK section only. Never use untrusted chat or a name substring. */
export declare function declaredBindings(text: string): ReadonlySet<string> | undefined;
export declare function ordinarySkillSdk(text: string, enhanced: string, reader: string, shadowedManager?: boolean): string;
export declare function staleCollaborationTool(name: string, scope: DeclarationScope): boolean;
export interface SilentPtcSdkProjection {
    readonly status: 'unchanged' | 'stripped' | 'unsupported';
    readonly text: string;
}
export declare function stripSilentPtcSdk(text: string, scope?: DeclarationScope): SilentPtcSdkProjection;
