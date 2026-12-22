export interface Headroom {
    parallelism: number;
    quota: number;
    idle: number;
    bytes: number;
}
export declare function capacity({ parallelism, quota, idle, bytes }: Headroom): number;
export declare function resourceProbe(): () => Headroom;
