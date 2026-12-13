/** Stop waiting for an asynchronous operation on abort. This never cancels the
 * operation itself or releases a FIFO permit. Only use this on caller-facing
 * waits with separately tracked work, or at a proven read-only source boundary. */
export declare function waitForAbort<T>(signal: AbortSignal, work: () => Promise<T>): Promise<T>;
