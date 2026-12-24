import type { Binding, Library, Source, WorkflowRequest } from './types.js';
export declare function sameFamily(a: Source | undefined, b: Source | undefined): boolean | undefined;
export declare function stableBinding(library: Library, baseline: Binding): Binding;
export declare function sessionBinding(binding: Binding, sessionMode: 'follow' | 'pin'): Binding;
export declare function previousStable(library: Library, baseline: Binding, previous?: Binding): Binding;
export declare function switchBinding(library: Library, effective: Binding, session: Binding | undefined, request: WorkflowRequest): Binding;
