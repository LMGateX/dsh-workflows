import type { GenerateOptions } from '@deepseek-ai/dsh-llm';
type InputProjection = Partial<Pick<GenerateOptions<string>, 'tools' | 'toolHistory' | 'messages'>>;
/**
 * Request-only replacements for a verified auxiliary compaction call.
 * The Host must first verify Session ownership and current policy. Only
 * apply replacements to the mutable one-shot envelope before calling next().
 * Ordinary loop requests and borrowed Session data are never changed.
 */
export declare function projectSilentCompactionInput(options: Readonly<GenerateOptions<string>>, active?: false | readonly string[]): InputProjection | null;
export {};
