import type { Binding, Library, WorkflowRequest, WorkflowSettings } from './types.js';
export declare function parseBinding(value: unknown): Binding;
export declare function parseLibrary(value: unknown): Library;
export declare function parseSettings(value: unknown): WorkflowSettings;
export declare function parseWorkflowRequest(value: unknown): WorkflowRequest;
