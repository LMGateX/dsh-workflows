import { Context } from '@deepseek-ai/cordis';
import { type ToolDefinition, type ToolRunContext } from '@deepseek-ai/dsh-tools';
export declare function publicError(message: string): Error;
export declare function loaderBinding(tool: ToolDefinition): ToolDefinition;
export declare function registerLoader(ctx: Context, tool: ToolDefinition): () => void;
export declare function registerAccess(ctx: Context, tool: ToolDefinition, allowed: (scope: object) => boolean): () => void;
export declare function persistentAllowed(ctx: Context, scope?: object): boolean;
export declare function loaderRequest(exec: ToolRunContext, args: unknown): boolean;
export declare function persist(ctx: Context, exec: ToolRunContext, skill: string, required: unknown): Promise<unknown>;
