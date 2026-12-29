import { isIP } from 'node:net';
import type { Request } from 'express';
import { ipKeyGenerator } from 'express-rate-limit';

/** Shared bucket for any address that cannot be parsed, so odd input cannot mint new budgets. */
export const invalidAddressKey='invalid-address';

/**
 * Normalize a client address for rate limiting: drop a port (`1.2.3.4:5678`,
 * `[2001:db8::1]:443`), unwrap IPv4-mapped IPv6 (`::ffff:1.2.3.4`) and drop an
 * IPv6 zone. Anything that is still not a valid IP address returns null.
 */
export function normalizeClientAddress(value:string|undefined|null):string|null{
  if(typeof value!=='string')return null;
  let address=value.trim();
  const validPort=(port:string|undefined)=>port===undefined||Number(port)<=65535;
  const bracketed=/^\[([^\]]+)\](?::(\d{1,5}))?$/.exec(address);
  const withPort=/^(\d{1,3}(?:\.\d{1,3}){3}):(\d{1,5})$/.exec(address);
  if(bracketed){if(!validPort(bracketed[2]))return null;address=bracketed[1]!;}
  else if(withPort){if(!validPort(withPort[2]))return null;address=withPort[1]!;}
  address=address.replace(/%.*$/,'');
  const mapped=/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(address);
  if(mapped)address=mapped[1]!;
  return isIP(address)?address.toLowerCase():null;
}

/**
 * Per-client key for public, unauthenticated entry points (OAuth start and
 * kiosk pairing start), so one client cannot exhaust everyone's budget.
 * req.ip follows the app's `trust proxy` setting: by default it is the TCP peer
 * and forwarded headers are ignored. IPv6 addresses share a /56 bucket so a
 * single network cannot rotate addresses to escape its limit.
 */
export function clientRateKey(req:Pick<Request,'ip'|'socket'>){
  const address=normalizeClientAddress(req.ip??req.socket?.remoteAddress);
  return address?ipKeyGenerator(address):invalidAddressKey;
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
