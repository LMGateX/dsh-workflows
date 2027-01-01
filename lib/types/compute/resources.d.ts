export interface Headroom {
    parallelism: number;
    quota: number;
    idle: number;
    bytes: number;
}
export declare const parserHeapMb = 128;
export declare const maxWorkers = 16;
export declare function capacity({ parallelism, quota, idle, bytes }: Headroom, parsing?: boolean): number;
export declare function resourceProbe(): () => Headroom;
