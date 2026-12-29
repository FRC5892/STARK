import {isTestStudentId} from '../../../packages/shared/src/barcode-pilot.js';
import type {Pending} from './scan-types.js';

const storeName='pending-barcode';
const fallbackPrefix='stark:kiosk:pending-scan:';
// UUID-only markers let the kiosk warn when a previously visible IndexedDB
// queue becomes inaccessible. They do not prevent online attendance.
const primaryPrefix='stark:kiosk:pending-idb:';
let database:Promise<IDBDatabase>|undefined;

function openDatabase(){
  if(!database)database=new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open('stark-kiosk-pilot',1);
    let abandoned=false;
    const timeout=window.setTimeout(()=>fail(new Error('Kiosk storage timed out')),5000);
    function fail(error:unknown){abandoned=true;clearTimeout(timeout);reject(error);}
    request.onupgradeneeded=()=>request.result.createObjectStore(storeName,{keyPath:'payload.requestId'});
    request.onerror=()=>fail(request.error);
    request.onblocked=()=>fail(new Error('Kiosk storage blocked'));
    request.onsuccess=()=>{
      clearTimeout(timeout);
      const db=request.result;
      // A blocked/timed-out open can later succeed after its promise rejected.
      if(abandoned){db.close();return;}
      db.onversionchange=()=>{db.close();database=undefined;};
      resolve(db);
    };
  }).catch(error=>{database=undefined;throw error;});
  return database;
}
function databaseTransaction<T>(db:IDBDatabase,mode:IDBTransactionMode,
  action:(store:IDBObjectStore,result:(value:T)=>void)=>void):Promise<T>{
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(storeName,mode);
    let value:T;
    const deadline=window.setTimeout(()=>fail(new Error('Kiosk storage transaction timed out')),8000);
    function fail(error:unknown){
      clearTimeout(deadline);
      try{tx.abort();}catch{/* The transaction may have already finished. */}
      reject(error);
    }
    tx.oncomplete=()=>{clearTimeout(deadline);resolve(value);};
    tx.onabort=()=>{clearTimeout(deadline);reject(tx.error??new Error('Kiosk storage transaction aborted'));};
    try{action(tx.objectStore(storeName),result=>{value=result;});}catch(error){fail(error);}
  });
}
function readDatabase(db:IDBDatabase){
  return databaseTransaction<Pending[]>(db,'readonly',(store,result)=>{
    const request=store.getAll();
    request.onsuccess=()=>result(request.result as Pending[]);
  });
}
function changeDatabase(db:IDBDatabase,action:(store:IDBObjectStore)=>void){
  return databaseTransaction<void>(db,'readwrite',(store,result)=>{action(store);result(undefined);});
}
function storageKeys(storage:Storage,prefix:string){
  const keys:string[]=[];
  for(let i=0;i<storage.length;i++){
    const key=storage.key(i);
    if(key?.startsWith(prefix))keys.push(key);
  }
  return keys;
}
function readableLocalStorage(){
  try{const storage=window.localStorage;void storage.length;return storage;}catch{return null;}
}
function verifyWritable(storage:Storage){
  const key='stark:kiosk:storage-test';
  storage.setItem(key,'1');
  if(storage.getItem(key)!=='1')throw new Error('Kiosk storage did not retain a write');
  storage.removeItem(key);
}
function validate(value:unknown):Pending{
  if(!value||typeof value!=='object')throw new Error('Invalid saved scan');
  const item=value as Partial<Pending>;
  const p=item.payload;
  if(typeof item.deviceId!=='string'||!item.deviceId||!p||
    typeof p.requestId!=='string'||!p.requestId||!isTestStudentId(p.externalId)||typeof p.capturedAt!=='string'||
    ('testId' in p?typeof p.testId!=='string':typeof p.activationId!=='string')||
    (p.confirmation!==undefined&&typeof p.confirmation!=='string'))throw new Error('Invalid saved scan');
  return item as Pending;
}
type QueueStorage={add(item:Pending):Promise<void>;remove(ids:readonly string[]):Promise<void>};

function localQueue(local:Storage):QueueStorage{
  return {
    async add(item){
      const key=fallbackPrefix+item.payload.requestId;
      if(local.getItem(key)!==null)throw new Error('Saved scan already exists');
      const encoded=JSON.stringify(item);
      local.setItem(key,encoded);
      if(local.getItem(key)!==encoded)throw new Error('Kiosk storage did not retain a scan');
    },
    async remove(ids){for(const id of ids){
      const key=fallbackPrefix+id;local.removeItem(key);
      if(local.getItem(key)!==null)throw new Error('Could not clear saved scan');
    }},
  };
}
// Marker writes are best effort when localStorage itself is disabled.
function mark(local:Storage|null,id:string){try{local?.setItem(primaryPrefix+id,'1');}catch{/* Primary is durable. */}}
function unmark(local:Storage|null,id:string){try{local?.removeItem(primaryPrefix+id);}catch{/* Conservative guard remains. */}}
function primaryQueue(db:IDBDatabase,local:Storage|null):QueueStorage{
  return {
    async add(item){
      mark(local,item.payload.requestId);
      // Leave the marker conservatively if the write fails; the next
      // successful IndexedDB open reconciles it against the real queue.
      await changeDatabase(db,store=>{store.add(item);});
    },
    async remove(ids){
      await changeDatabase(db,store=>{for(const id of ids)store.delete(id);});
      for(const id of ids)unmark(local,id);
    },
  };
}

export type PendingQueueStorage=QueueStorage&{durable:boolean};
export type OpenPendingQueue={items:Pending[];storage:PendingQueueStorage;recoveryWarning:boolean};
export const memoryQueue:PendingQueueStorage={
  durable:false,async add(){},async remove(){},
};

// Keep only unresolved UUIDs in the storage adapter; never retain the initial
// payload array after confirmed receipts are removed from React state.
function combinedQueue(primary:QueueStorage|null,local:QueueStorage|null,primaryIds:Set<string>,
  localIds:Set<string>,preferred:'primary'|'local'|null):PendingQueueStorage{
  return {
    durable:preferred!==null,
    async add(item){
      if(!preferred)return;
      const ids=preferred==='primary'?primaryIds:localIds;
      const target=preferred==='primary'?primary!:local!;
      // Track attempted writes too: a timeout may leave a committed copy.
      ids.add(item.payload.requestId);
      await target.add(item);
    },
    async remove(ids){
      let failed=false;
      for(const [target,known] of [[primary,primaryIds],[local,localIds]] as const){
        if(!target)continue;
        const selected=ids.filter(id=>known.has(id));
        if(!selected.length)continue;
        try{await target.remove(selected);for(const id of selected)known.delete(id);}
        catch{failed=true;for(const id of selected)known.delete(id);}
      }
      if(failed)throw new Error('A saved copy could not be cleared');
    },
  };
}

/** Pick a best-effort recovery layer once per document. When neither store is
 * available, only the in-memory, one-at-a-time online path is used. A storage
 * failure must never turn a durable request UUID into a different request. */
export async function openPendingQueue():Promise<OpenPendingQueue>{
  const local=readableLocalStorage();
  const fallback:Pending[]=[];
  let recoveryWarning=false;
  if(local){
    for(const key of storageKeys(local,fallbackPrefix)){
      try{
        const item=validate(JSON.parse(local.getItem(key)!));
        if(key!==fallbackPrefix+item.payload.requestId)throw new Error('Invalid saved scan key');
        fallback.push(item);
      }catch{recoveryWarning=true;}
    }
  }
  let db:IDBDatabase|undefined;
  const primary:Pending[]=[];
  try{
    db=await openDatabase();
    const rows=await readDatabase(db);
    for(const row of rows){
      try{primary.push(validate(row));}catch{recoveryWarning=true;}
    }
  }catch{
    // A previous queue may be inaccessible. Do not claim it is empty;
    // keep its records untouched and allow new online scans.
    if(db||(local&&storageKeys(local,primaryPrefix).length))recoveryWarning=true;
    db=undefined;
  }
  const idbAdapter=db?primaryQueue(db,local):null;
  const localAdapter=local?localQueue(local):null;
  let preferred:'primary'|'local'|null=db?'primary':null;
  if(!preferred&&local){
    try{verifyWritable(local);preferred='local';}catch{/* Online-only memory path. */}
  }

  const primaryIds=new Set(primary.map(item=>item.payload.requestId));
  const fallbackIds=new Set(fallback.map(item=>item.payload.requestId));
  const byId=new Map(primary.map(item=>[item.payload.requestId,item]));
  const conflicts=new Set<string>();
  for(const item of fallback){
    const id=item.payload.requestId,previous=byId.get(id);
    if(previous&&JSON.stringify(previous)!==JSON.stringify(item)){
      conflicts.add(id);byId.delete(id);recoveryWarning=true;
    }else if(!conflicts.has(id))byId.set(id,item);
  }
  // If IndexedDB recovers, migrate readable fallback records atomically
  // before deleting local copies. If transfer is interrupted, retain the
  // original UUID and track both possible copies for receipt cleanup.
  if(db&&local){
    for(const id of primaryIds)mark(local,id);
    const transfer=fallback.filter(item=>!conflicts.has(item.payload.requestId));
    if(transfer.length){
      for(const item of transfer){primaryIds.add(item.payload.requestId);mark(local,item.payload.requestId);}
      try{
        await changeDatabase(db,store=>{for(const item of transfer)store.put(item);});
        for(const item of transfer){local.removeItem(fallbackPrefix+item.payload.requestId);fallbackIds.delete(item.payload.requestId);}
      }catch{recoveryWarning=true;}
    }
    if(!recoveryWarning)for(const key of storageKeys(local,primaryPrefix)){
      if(!primaryIds.has(key.slice(primaryPrefix.length)))unmark(local,key.slice(primaryPrefix.length));
    }
  }
  return {items:[...byId.values()],storage:combinedQueue(idbAdapter,localAdapter,primaryIds,fallbackIds,preferred),recoveryWarning};
}
