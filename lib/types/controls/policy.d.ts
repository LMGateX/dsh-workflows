export interface FeaturePatch {
    readonly enabled?: boolean;
}
export type DecisionInteractionMode = 'native-question' | 'async-decision';
export interface PendingDecisionsPatch extends FeaturePatch {
    readonly interactionMode?: DecisionInteractionMode;
}
export interface WindowPatch extends FeaturePatch {
    readonly ticketWindowSize?: number;
    readonly runningSubagentLimit?: number;
    /** Explicit workspace consent, never an inherited default or an admission setting. */
    readonly injectT?: boolean;
}
export interface DisplayPatch {
    readonly header?: boolean;
    readonly inputSummary?: boolean;
    readonly rightPanel?: boolean;
    readonly sessionList?: boolean;
    readonly timeline?: boolean;
}
/** Model tool selection is independent of record creation, UI and native host permissions. */
export declare const TOOL_NAMES: readonly ["record", "window", "assign", "delegate", "worktree", "resource", "history", "controls", "audit", "team"];
export type ToolName = typeof TOOL_NAMES[number];
export type ToolSelection = Readonly<Record<Exclude<ToolName, 'record'>, boolean> & {
    record: boolean | 'decisions';
}>;
export interface RecoveryPolicy {
    readonly mode: 'smart' | 'compression';
    readonly preference: 'cache' | 'balanced' | 'space';
}
export interface WorkspacePolicyPatch {
    readonly recovery?: Partial<RecoveryPolicy>;
    readonly tools?: Partial<ToolSelection>;
    /** Per-workspace master gate; the safe initial is closed. */
    readonly workspace?: FeaturePatch & {
        readonly decisionOnly?: boolean;
    };
    /** Per-workspace Skill distribution; the safe initial is open. */
    readonly skills?: FeaturePatch & {
        readonly persistentUse?: boolean;
    };
    readonly binding?: FeaturePatch;
    readonly lifecycle?: FeaturePatch;
    readonly windows?: WindowPatch;
    readonly ticketProgress?: FeaturePatch;
    readonly pendingDecisions?: PendingDecisionsPatch;
    readonly display?: DisplayPatch;
}
export interface PolicyIntent {
    /** Save protocol only. Legacy writers cannot replace policies with new leaves. */
    readonly policyVersion?: 2;
    readonly extensionEnabled: boolean;
    readonly defaults: WorkspacePolicyPatch;
    readonly workspaceOverrides: Readonly<Record<string, WorkspacePolicyPatch>>;
}
export interface PolicySnapshot extends Omit<PolicyIntent, 'policyVersion'> {
    readonly revision: number;
}
export declare const FEATURE_NAMES: readonly ["binding", "lifecycle", "windows", "ticketProgress", "pendingDecisions"];
export declare const DISPLAY_NAMES: readonly ["header", "inputSummary", "rightPanel", "sessionList", "timeline"];
export type FeatureName = typeof FEATURE_NAMES[number];
export type PolicySource = 'workspace' | 'global' | 'safe-initial';
export type PolicyField = `tools.${ToolName}` | 'recovery.mode' | 'recovery.preference' | 'workspace.enabled' | 'workspace.decisionOnly' | 'skills.enabled' | 'skills.persistentUse' | 'binding.enabled' | 'lifecycle.enabled' | 'windows.enabled' | 'ticketProgress.enabled' | 'pendingDecisions.enabled' | 'pendingDecisions.interactionMode' | 'windows.ticketWindowSize' | 'windows.runningSubagentLimit' | 'windows.injectT' | 'display.header' | 'display.inputSummary' | 'display.rightPanel' | 'display.sessionList' | 'display.timeline';
export interface EffectivePolicy {
    readonly configurationRevision: number;
    readonly recovery: RecoveryPolicy;
    readonly controlWorkspaceId: string;
    readonly workspaceVerified: boolean;
    readonly extensionEnabled: boolean;
    /** Per-workspace gate, resolved; the safe initial is closed. */
    readonly workspaceEnabled: boolean;
    readonly decisionOnly: boolean;
    readonly tools: ToolSelection;
    /** Skill distribution preference for this workspace, resolved; the safe initial is open. */
    readonly skillsEnabled: boolean;
    /** Policy eligibility only; actual use also needs current session, tool and source checks. */
    readonly persistentUse: {
        readonly requested: boolean;
        readonly allowed: boolean;
        readonly reason: SkillUseBlock | 'workspace-unverified' | null;
    };
    /** Positive, verified eligibility for collaboration; raw gate preferences are not sufficient. */
    readonly collaborationEnabled: boolean;
    readonly features: Readonly<Record<FeatureName, {
        readonly requested: boolean;
        /** configured is policy intent, NOT a claim of installed/enforced host capability. */
        readonly status: 'disabled' | 'configured' | 'unsupported';
        readonly reason: 'extension-disabled' | 'workspace-disabled' | 'skills-disabled' | 'feature-disabled' | 'workspace-unverified' | 'window-capacity-unset' | 'decision-only' | null;
    }>>;
    readonly windows: {
        readonly ticketWindowSize: number | null;
        readonly runningSubagentLimit: number | null;
        readonly injectT: boolean;
    };
    readonly pendingDecisions: {
        readonly interactionMode: DecisionInteractionMode;
    };
    readonly display: Required<DisplayPatch>;
    readonly sources: Readonly<Record<PolicyField, PolicySource>>;
}
export declare function fullCollaboration(policy: EffectivePolicy | undefined): policy is EffectivePolicy & {
    decisionOnly: false;
};
export declare function recordTool(policy: EffectivePolicy): ToolSelection['record'];
/** An authorization prerequisite, not a standing tool declaration. */
export declare function mappingAllowed(policy: EffectivePolicy, owner: boolean): boolean;
/** Select standing names only. Actual registration and caller authorization are still mandatory. */
export declare function selectedTools(policy: EffectivePolicy, owner: boolean): string[];
/** No new-work automation and no guessed numeric capacities. */
export declare const INITIAL_POLICY: PolicySnapshot;
/** A save replaces a complete sparse intent; removing a field restores inheritance. */
export declare function parsePolicyIntent(value: unknown): PolicyIntent;
export declare function parsePolicySnapshot(value: unknown): PolicySnapshot;
/** The exact sparse patch (not effective values); workspace IDs are opaque. */
export declare function policyPatch(intent: PolicyIntent, workspace: string | null): WorkspacePolicyPatch;
/** Apply the save-time master-gate transition to complete, parsed sparse intents.
 * Keep the other leaves untouched, including inactive feature and display settings.
 */
export declare function protectSkillsTransition(previous: PolicyIntent, draft: PolicyIntent): PolicyIntent;
export declare function requiresPolicyVersion2(intent: PolicyIntent): boolean;
export type SkillUseBlock = 'skills-disabled' | 'persistent-use-disabled';
/** For administrative cleanup of saved references only, never for admission.
 * null selects the defaults for workspaces not mentioned in either snapshot. */
export declare function skillUseBlock(policy: PolicyIntent, workspace: string | null): SkillUseBlock | null;
/** After durable OFF, publish denial synchronously, then revoke affected uses.
 * Failed cleanup does not undo OFF and must not be reported as confirmed. */
export declare function hasDisabledSkillUses(policy: PolicyIntent): boolean;
/** Before committing ON, retry cleanup using the durable predecessor (even
 * after restart). An unconfirmed cleanup must abort that commit. */
export declare function restoresSkillUses(before: PolicyIntent, after: PolicyIntent): boolean;
/** Pure server-side resolution; display preferences never control functional eligibility. */
export declare function resolvePolicy(policy: PolicySnapshot, controlWorkspaceId: string, workspaceVerified: boolean): EffectivePolicy;
