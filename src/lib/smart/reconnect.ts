const DELAYS_SECS = [1, 2, 5, 10, 20, 30];
/** About ten minutes of trying: enough for a slow reboot. */
export const MAX_ATTEMPTS = 22;

/** Wait before the given attempt (1 is the first). */
export function retryDelayMs(attempt: number): number {
  return DELAYS_SECS[Math.min(attempt, DELAYS_SECS.length) - 1] * 1000;
}

/** Trying again can't fix a refused login or a key problem, and could lock the account. */
export function worthRetrying(message: string | undefined): boolean {
  return !/authentication|password|passphrase|private key|identity file|SSH key|SSH agent|host key|^validation error|^not found|jump hosts/i.test(message ?? "");
}
