import type { Context } from '@deepseek-ai/cordis';
import type { Session } from '@deepseek-ai/dsh-session';
import type { UsePressure } from './use-budget.js';
export interface RecoveryDecision {
    prune: boolean;
    reason: 'compression' | 'unknown' | 'cooldown' | 'debt' | 'cost' | 'profitable' | 'none';
    saved: number;
    steps: number;
    risk: number | null;
    debt: number;
}
interface Change {
    seq: number;
    tokens: number;
    replacementTokens?: number;
}
interface Input {
    pressure: UsePressure;
    recovery?: {
        mode: 'smart' | 'compression';
        preference: 'cache' | 'balanced' | 'space';
    } | undefined;
    candidates: readonly Change[];
    forced?: readonly Change[];
    remaining?: number;
    ratio?: number;
    refetchTokens?: number;
    refetched?: boolean;
}
export declare const recoveryObservation: (session: object) => RecoveryDecision | undefined;
export declare function mountRecovery(ctx: Context, disposers: (() => unknown)[]): {
    plan: (session: Session, input: Input) => RecoveryDecision;
    witness: (session: Session, decision: RecoveryDecision) => void;
    reset: (session: Session) => void;
};
export {};
