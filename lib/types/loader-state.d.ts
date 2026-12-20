import { type Context, type Fiber } from '@deepseek-ai/cordis';
export declare const bundle = "@lmgatex/dsh-workflows";
export declare const native = "@deepseek-ai/dsh-tool-skill";
export declare const selector: string;
export declare const presets: readonly ["standard", "ptc", "cordis"];
export type Preset = typeof presets[number];
export declare const active = 2;
type Reader = 'native' | 'workflows';
type Implementation = Reader | 'absent' | 'unknown';
type Observation = {
    current: Implementation;
    reason?: string;
    retained?: Implementation[];
};
export interface LoaderState {
    startup: boolean | null;
    next: boolean | null;
    pending: boolean | null;
    presets: Record<Preset, Observation>;
}
export interface Election {
    readonly startup: boolean;
    ready: boolean;
    elected: Set<Preset>;
    reasons: Map<Preset, string>;
}
export declare const elections: WeakMap<Context, Election>;
export declare const mounted: WeakMap<object, {
    current: Reader;
    fiber: Fiber;
}>;
export declare function isWorkflowLoader(ctx: Context): boolean;
export declare function isWorkflowScope(key?: object): boolean;
export declare function nativeReaderIn(ctx: Context, key: object): boolean;
export declare function readLoaderState(ctx: Context): Promise<LoaderState>;
export declare function saveLoaderState(ctx: Context, next: boolean): Promise<LoaderState>;
export {};
