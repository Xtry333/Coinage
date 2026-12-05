import { integerSetting } from './job.types';

export function workerCapacity() {
    return integerSetting('JOBS_MAX_CONCURRENT', 1, 1, 16);
}
export function localCapacity() {
    return integerSetting('JOBS_LOCAL_CONCURRENT', 1, 1, 8);
}

/** FIFO admission for a provider connection. An aborted waiter never consumes a permit. */
export class RequestSlots {
    private used = 0;
    private readonly waiting = new Set<() => void>();
    public constructor(private readonly limit: number) {}

    public async use<T>(signal: AbortSignal | undefined, operation: () => Promise<T>): Promise<T> {
        signal?.throwIfAborted();
        if (this.used >= this.limit) {
            await new Promise<void>((resolve, reject) => {
                const grant = () => {
                    signal?.removeEventListener('abort', cancel);
                    resolve();
                };
                const cancel = () => {
                    this.waiting.delete(grant);
                    reject(signal?.reason);
                };
                this.waiting.add(grant);
                signal?.addEventListener('abort', cancel, { once: true });
            });
        } else {
            this.used++;
        }
        try {
            signal?.throwIfAborted();
            return await operation();
        } finally {
            const next = this.waiting.values().next().value;
            if (next) {
                this.waiting.delete(next);
                next();
            } else this.used--;
        }
    }
}
