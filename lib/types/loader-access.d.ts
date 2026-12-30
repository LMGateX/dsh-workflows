import { Context } from '@deepseek-ai/cordis';
import type { Agent } from '@deepseek-ai/dsh-agent';
import { type ToolDefinition, type ToolRunContext, type ToolStep } from '@deepseek-ai/dsh-tools';
export declare function publicError(message: string): Error;
export declare function loaderBinding(tool: ToolDefinition): ToolDefinition;
export declare function projectedBinding(step: ToolStep, tool: ToolDefinition): boolean | undefined;
export declare function projectedManagement(ctx: Context, step: ToolStep): boolean | undefined;
export declare function registerReader(ctx: Context, tool: ToolDefinition): () => void;
export declare function ownsReader(ctx: Context, tool: ToolDefinition): boolean;
export declare function ownsLoader(ctx: Context, tool?: ToolDefinition): boolean;
interface Position {
    turn: number;
    step: number;
    name: string;
}
export declare function pinnedReader(ctx: Context, scope: object | undefined, reader: ToolDefinition): boolean | undefined;
export declare function loaderMode(ctx: Context, agent: Agent, reader: ToolDefinition, enhanced: ToolDefinition, signal?: AbortSignal): "missing" | "pending" | "ordinary" | "enhanced";
export declare function offeredTool(ctx: Context, agent: Agent, key: string, roleTool?: ToolDefinition, admission?: AbortSignal, loading?: boolean, countAffected?: () => number): boolean | undefined;
export declare function registerLoader(ctx: Context, tool: ToolDefinition): () => void;
export declare function registerAccess(ctx: Context, tool: ToolDefinition, allowed: (scope: object) => boolean, workspace?: (scope: object) => string | undefined): () => void;
export declare function observeNativeReader(ctx: Context, disposers: (() => unknown)[]): (agent: Agent, actual?: ToolDefinition) => boolean | undefined;
export declare function managementPosition(ctx: Context, exec: ToolRunContext): Position | undefined;
export declare function refreshLoaderAccess(ctx: Context, scope: object, position?: Pick<Position, 'turn' | 'step'>, ordinaryOnly?: () => boolean): void;
export declare function persistentAllowed(ctx: Context, scope?: object): boolean;
export declare function loaderRequest(exec: ToolRunContext, args: unknown): boolean;
export declare function persist(ctx: Context, exec: ToolRunContext, skill: string, required: unknown): Promise<unknown>;
export {};
