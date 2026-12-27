import type { Agent, PreStepDecision } from '@deepseek-ai/dsh-agent';
import { type UserMessage } from '@deepseek-ai/dsh-session';
import { type SkillSummary } from '@deepseek-ai/dsh-skill';
export interface SkillCatalogSource {
    readonly kind: 'skill-catalog';
    readonly form: 'catalog';
    /** Marks a replacement catalog rather than this session's first publication. */
    readonly update?: true;
    /** Some discovery failed; entries contain only skills found in this observation. Absence means complete. */
    readonly incomplete?: true;
    /** Exactly the entries this message published, in catalog order. */
    readonly entries: readonly {
        readonly name: string;
        readonly description: string;
    }[];
}
declare module '@deepseek-ai/dsh-llm/types' {
    interface MessageSourceMap {
        'skill-catalog': SkillCatalogSource;
    }
}
export declare function requiresPersistent(description: string): boolean;
export declare function withCatalog(agent: Agent, decision: Exclude<PreStepDecision, {
    kind: 'reject';
}>, skills: SkillSummary[], incomplete: boolean, max: number, enabled: boolean): PreStepDecision;
/**
 * `/name` gesture tokens from the claimed user messages, deduplicated in
 * first-seen order. Every text block of direct user input is scanned; no
 * other source can forge a gesture.
 * @param messages - the step's claimed batch.
 * @returns candidate skill names, unvalidated against the registry.
 */
export declare function invokedSkillNames(messages: readonly UserMessage[]): string[];
