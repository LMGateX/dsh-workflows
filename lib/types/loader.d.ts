import type { Context } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';
export declare const name = "workflows-skill-loader";
export declare const inject: string[];
/** Model-facing skill catalog configuration. */
export interface Config {
    /** Maximum normalized description length rendered in the session catalog; minimum 3. */
    catalogDescriptionMaxLength?: number;
    /** Exact skill names omitted from this tool's catalog, named loads and user invocations. */
    excludedSkills?: string[];
}
/** Validate and default the model-facing skill catalog configuration. */
export declare const Config: z<Config>;
export declare function apply(ctx: Context, config?: Config): void;
