import { type Context } from '@deepseek-ai/cordis';
import Schema from '@deepseek-ai/schemastery';
export { readLoaderState, saveLoaderState, isWorkflowLoader } from './loader-state.js';
export declare const Config: Schema<Schemastery.ObjectS<NoInfer<{
    next: Schema<boolean, boolean, "volatile-defined">;
}>>, Schemastery.ObjectT<NoInfer<{
    next: Schema<boolean, boolean, "volatile-defined">;
}>>, "plain">;
export declare function apply(ctx: Context, config: {
    next: {
        get(): boolean;
    };
}): void;
