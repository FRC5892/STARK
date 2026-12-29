// A Pi 3B+ has no hardware clock, and school networks may block NTP. Kiosks
// estimate server time from the X-STARK-Time header on ordinary API responses
// so scan timestamps and server-issued expiries do not depend on device time.
export const serverTimeHeader = 'x-stark-time';
// A sample's error is at most half its round trip. Discard slow samples so a
// corrected timestamp stays well inside the server's 5-second future tolerance.
export const maxServerTimeRoundTripMs = 3_000;

export function createServerClock(deviceNow: () => number = () => Date.now()) {
  let offset = 0;
  let synced = false;
  return {
    /** Server-equivalent epoch milliseconds; device time until the first sample. */
    now: () => deviceNow() + offset,
    offset: () => offset,
    synced: () => synced,
    /** Record a response's server time, using device times taken before sending and after receipt. */
    observe(sentAt: number, receivedAt: number, header: string | null | undefined) {
      if (!header || !/^[0-9]{1,16}$/.test(header)) return false;
      const serverAt = Number(header);
      const roundTrip = receivedAt - sentAt;
      if (!Number.isSafeInteger(serverAt) || !Number.isFinite(roundTrip) || roundTrip < 0 || roundTrip > maxServerTimeRoundTripMs) return false;
      offset = Math.round(serverAt - (sentAt + receivedAt) / 2);
      synced = true;
      return true;
    },
  };
}
