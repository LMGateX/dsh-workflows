import type { Binding, Info, Loaded, Source, WorkflowSettings } from './types.js';
export declare function selection(settings: WorkflowSettings, binding: Binding): (Source | "matt")[];
export declare function describe({ skills, ...details }: Loaded): Info;
export declare function compose(sources: Info[], binding: Binding): {
    skills: {
        source: string;
        name: string;
        description: string;
    }[];
    conflicts: Record<string, string[]>;
    errors: string[];
};
