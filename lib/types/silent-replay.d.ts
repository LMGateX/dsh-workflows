import type { Message, SystemMessage, UserMessage } from '@deepseek-ai/dsh-llm';
import type { Session } from '@deepseek-ai/dsh-session';
import { type ReplayScope, type DeclarationScope } from './silent-ptc-sdk.js';
export declare function hasCollaborationToolHistory(session: Session, scope?: ReplayScope): boolean;
/** True only for a standalone generated collaboration message, never an ordinary chat mention. */
export declare function isOwnedCollaborationReplayMessage(message: Message): boolean;
/** Native outcomes are still delivered in ordinary mode; retired notices are not. */
export declare function isNativeStopNotice(message: Message): boolean;
export declare const SKILL_USE_SECTION = "workflows-skill-use";
export type SkillSource = {
    kind: typeof SKILL_USE_SECTION;
} & ({
    form: 'snapshot';
    revision: number;
} | {
    form: 'uses';
    formatVersion: 1;
    revision: number;
} | {
    form: 'method';
    formatVersion: 1;
    methodKey: string;
} | ({
    formatVersion: 2;
    scope: string;
} & ({
    form: 'method';
    methodKey: string;
    useId: string;
} | {
    form: 'uses';
    revision: number;
    eventKey: string;
    useIds: string[];
})));
declare module '@deepseek-ai/dsh-llm/types' {
    interface MessageSourceMap {
        'workflows-skill-use': SkillSource;
    }
}
export declare function skillUseSnapshot({ source, content }: UserMessage): {
    key: string;
    text: string;
    revision: number;
    source: {
        kind: typeof SKILL_USE_SECTION;
    } & {
        formatVersion: 2;
        scope: string;
    } & {
        form: "method";
        methodKey: string;
        useId: string;
    };
} | {
    key: string;
    text: string;
    revision: number;
    source: {
        kind: typeof SKILL_USE_SECTION;
    } & {
        formatVersion: 2;
        scope: string;
    } & {
        form: "uses";
        revision: number;
        eventKey: string;
        useIds: string[];
    };
} | {
    key: string;
    text: string;
    revision: number;
    source?: never;
} | undefined;
export declare const PERSONAL_ROLE_SECTION = "workflows-personal-role";
export declare const ROLE_EVENT_SECTION = "workflows-role-event";
export declare function stripRuntimeContext(message: UserMessage): "unsupported" | UserMessage | null | undefined;
export declare function hasRoleEvent(message: UserMessage): boolean;
export declare function stripPersonalContext(message: UserMessage, current?: string): "unsupported" | UserMessage | null | undefined;
export declare function stripPtcSystemMessage(message: SystemMessage, scope?: DeclarationScope): SystemMessage | 'unsupported' | undefined;
interface Position {
    readonly turn: number;
    readonly step: number;
}
export type CollaborationReplayGap = 'standalone-format' | 'runtime-context-format' | 'ptc-sdk-format' | 'missing-system-head';
export interface CollaborationReplayResult {
    readonly startsRequestSeries: boolean;
    readonly unsupported: readonly CollaborationReplayGap[];
}
/**
 * Reconcile the current model surface only. The original events and every prior
 * request boundary remain intact. An empty native system node shadows exactly
 * one historical node and contributes no model message, text, or tool change.
 */
export declare function stripOwnedCollaborationReplay(session: Session, position: Position, scope?: ReplayScope): CollaborationReplayResult;
export declare function stripPersonalReplay(session: Session, position: Position, current: string): CollaborationReplayResult;
export {};
