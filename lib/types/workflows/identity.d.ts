import type { Context } from '@deepseek-ai/cordis';
import type { Agent, PreStepDecision } from '@deepseek-ai/dsh-agent';
import type { SkillSummary } from '@deepseek-ai/dsh-skill';
import type { WorkflowManager } from './manager.js';
import type { WorkflowHost } from './host.js';
declare module '@deepseek-ai/dsh-llm' {
    interface MessageSourceMap {
        'workflows-identity': {
            readonly kind: 'workflows-identity';
            readonly form: 'snapshot';
        };
    }
}
type Pin = NonNullable<ReturnType<WorkflowManager['membership']>>;
export declare function renderMembership(pin: Pin, registry: readonly SkillSummary[], visible: Set<string>): string;
export declare function withWorkflowIdentity(ctx: Context, manager: WorkflowManager, host: WorkflowHost, agent: Agent, signal: AbortSignal, decision: Exclude<PreStepDecision, {
    kind: 'reject';
}>): Promise<PreStepDecision>;
export {};
