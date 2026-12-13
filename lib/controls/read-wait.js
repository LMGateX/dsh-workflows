/** Stop waiting for an asynchronous operation on abort. This never cancels the
 * operation itself or releases a FIFO permit. Only use this on caller-facing
 * waits with separately tracked work, or at a proven read-only source boundary. */
export async function waitForAbort(signal, work) {
    signal.throwIfAborted();
    let rejectStop;
    const stopped = new Promise((_, reject) => { rejectStop = reject; });
    const abort = () => rejectStop(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    try {
        // Handle late success and rejection without executing another source stage.
        const value = await Promise.race([stopped, Promise.resolve().then(() => {
                signal.throwIfAborted();
                return work();
            })]);
        signal.throwIfAborted();
        return value;
    }
    catch (error) {
        signal.throwIfAborted();
        throw error;
    }
    finally {
        signal.removeEventListener('abort', abort);
    }
}
