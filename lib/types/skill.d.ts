import { type Context } from '@deepseek-ai/cordis';
import type { Config } from './loader.js';
export declare const inject: string[];
export declare function apply(ctx: Context, config: Config): Promise<void>;
