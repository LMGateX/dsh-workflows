import type { Binding, Info, Loaded, Source, WorkflowSettings } from './types.js';
export declare const AUTHORING = "workflow-authoring";
export declare const MAPPING = "workflows-mapping";
export declare const mappingSource: Source;
export declare const authoringSource: Source;
export declare function authoringConflicts(sources: Info[], binding: Binding, native?: boolean): string[];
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
