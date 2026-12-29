import type { Request } from 'express';
import { ipKeyGenerator } from 'express-rate-limit';

/**
 * Per-client key for public, unauthenticated entry points (OAuth start and
 * kiosk pairing start), so one client cannot exhaust everyone's budget.
 * req.ip follows the app's `trust proxy` setting: by default it is the TCP peer
 * and forwarded headers are ignored. IPv6 addresses share a /56 bucket so a
 * single network cannot rotate addresses to escape its limit.
 */
export function clientRateKey(req:Request){
  return ipKeyGenerator(req.ip??req.socket.remoteAddress??'unknown');
}

// Forwarded headers are client-controlled unless STARK_TRUSTED_PROXY_HOPS says
// how many proxies to trust; their presence is expected, not a misconfiguration.
export const clientRateValidation={xForwardedForHeader:false,forwardedHeader:false} as const;

/** Number of reverse proxies in front of Express whose X-Forwarded-For entry is trusted. */
export function trustedProxyHops(value:string|undefined){
  if(value===undefined||value.trim()==='')return 0;
  const hops=Number(value);
  if(!Number.isInteger(hops)||hops<0||hops>5)throw new Error('Invalid STARK_TRUSTED_PROXY_HOPS');
  return hops;
}
