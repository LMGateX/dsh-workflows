type Diagnostic = {
    code: string;
    severity: 'error' | 'warning';
    path?: string;
};
export type ValidationResult = {
    valid: boolean;
    skillCount: number;
    pairedCount: number;
    diagnostics: Diagnostic[];
    truncated: boolean;
};
export declare function validateCollection(root: string, path: string, signal?: AbortSignal): Promise<ValidationResult>;
export {};
