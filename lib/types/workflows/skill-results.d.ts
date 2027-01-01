import type { Context } from '@deepseek-ai/cordis';
import type { Agent } from '@deepseek-ai/dsh-agent';
import type { Message } from '@deepseek-ai/dsh-llm';
import type { Session, SessionEvent } from '@deepseek-ai/dsh-session';
import { type SkillDefinition } from '@deepseek-ai/dsh-skill';
import type { ToolDispatchExecution } from '@deepseek-ai/dsh-tools';
import { type MethodBlock } from './use-budget.js';
import type { Origin } from './use-storage.js';
export declare const mappingOrigin: string;
export declare function filesystemOrigin(def: SkillDefinition): Origin | undefined;
export declare function observeSkillRead(scope: object | undefined, def: SkillDefinition, origin?: Origin): void;
type ToolMessage = Extract<Message, {
    role: 'tool';
}>;
export declare function overlapsSkillResult(session: Session, message: ToolMessage, block: number, start: number, end: number): boolean;
export declare function rebaseSkillResult(session: Session, before: ToolMessage, after: SessionEvent<'tool/result'>, edits: readonly {
    block: number;
    start: number;
    end: number;
    length: number;
}[]): void;
export declare function mountSkillResults(ctx: Context, disposers: (() => unknown)[], eligible: (exec: ToolDispatchExecution) => boolean, idleInvalidation?: () => object | undefined, authoring?: (agent: Agent) => (() => void) | undefined, mapping?: (agent: Agent) => (() => void) | undefined): (session: Session, blocks?: readonly MethodBlock[]) => void;
export {};
