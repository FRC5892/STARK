import { z } from 'zod';

export const historyPageSize=25;
export const historyPage=z.coerce.number().int().min(1).max(100_000);
export function pageResult<T>(rows:T[],size:number) {
  return {logs:rows.slice(0,size),hasMore:rows.length>size};
}
