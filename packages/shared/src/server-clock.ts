// A Pi may have a wrong wall clock or receive a wall-clock correction while
// running. Anchor server time to a monotonic clock, never Date.now().
export const serverTimeHeader = 'x-stark-time';
export const maxServerTimeRoundTripMs = 3_000;

export function createServerClock(monotonicNow: () => number = () => performance.now()) {
  let anchor: {serverAt:number; midpoint:number; sentAt:number}|undefined;
  return {
    /** No estimate until a sufficiently fast, valid response arrives. */
    now: () => anchor ? Math.round(anchor.serverAt + monotonicNow() - anchor.midpoint) : null,
    synced: () => anchor !== undefined,
    observe(sentAt: number, receivedAt: number, header: string | null | undefined) {
      if (!header || !/^[0-9]{1,16}$/.test(header)) return false;
      const serverAt = Number(header);
      const roundTrip = receivedAt - sentAt;
      if (!Number.isSafeInteger(serverAt) || !Number.isFinite(roundTrip) || roundTrip < 0 || roundTrip > maxServerTimeRoundTripMs) return false;
      if (anchor && sentAt < anchor.sentAt) return false;
      anchor = {serverAt,midpoint:sentAt+roundTrip/2,sentAt};
      return true;
    },
  };
}
