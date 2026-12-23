import type { createDatabase } from './database.js';
import { activationLock, type Transaction } from './transaction-locks.js';
import { logServerError } from './server-log.js';

type DB=ReturnType<typeof createDatabase>;
export const testReceiptRetentionMs=24*60*60_000;
const sweepIntervalMs=15*60_000;

// Only the isolated test receipt table is affected. Callers hold the same
// activation lock used by scan writes and test/registration changes.
export async function pruneTestReceipts(tx:Transaction,now:Date){
  const cutoff=new Date(now.getTime()-testReceiptRetentionMs).toISOString();
  await tx.execute(tx.raw.sql`DELETE FROM kiosk_test_scans WHERE processed_at<=${cutoff}::timestamptz`.affectedCount().build());
}

export function startTestReceiptRetention(db:DB){
  let running:Promise<void>|undefined;
  let next=0;
  let closed=false;
  function check(){
    if(closed||running||Date.now()<next)return;
    // Coalesce request and timer triggers. Retry on the next sweep after an
    // outage rather than performing repeated deletes on every incoming request.
    next=Date.now()+sweepIntervalMs;
    running=db.transaction(async tx=>{
      await activationLock(tx);
      await pruneTestReceipts(tx,new Date());
    }).catch(error=>logServerError('test_receipt_cleanup_failed',error)).finally(()=>{running=undefined;});
  }
  check();
  const timer=setInterval(check,sweepIntervalMs);
  timer.unref();
  return {check,close:async()=>{closed=true;clearInterval(timer);await running;}};
}
