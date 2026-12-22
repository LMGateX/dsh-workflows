import type { Context } from '@deepseek-ai/cordis';
import type { Session } from '@deepseek-ai/dsh-session';
import { type SkillDefinition } from '@deepseek-ai/dsh-skill';
import type { ToolDispatchExecution } from '@deepseek-ai/dsh-tools';
import { type MethodBlock } from './use-budget.js';
import type { Origin } from './use-storage.js';
export declare function filesystemOrigin(def: SkillDefinition): Origin | undefined;
export declare function observeSkillRead(scope: object | undefined, def: SkillDefinition, origin?: Origin): void;
export declare function mountSkillResults(ctx: Context, disposers: (() => unknown)[], eligible: (exec: ToolDispatchExecution) => boolean): (session: Session, blocks?: readonly MethodBlock[]) => void;
