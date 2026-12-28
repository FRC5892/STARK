// Local-only long-session diagnostic. Uses synthetic fixtures and a loopback
// server; does not contact the hosted application or write official records.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import express from 'express';
import { chromium } from '@playwright/test';
import { createApp } from '../apps/server/dist/app.js';

const memoryOnly=process.env.STARK_SOAK_NO_STORAGE==='1';
const fallbackOnly=memoryOnly||process.env.STARK_SOAK_NO_INDEXEDDB==='1';
const activationId='984a50e2-d13f-47d8-a2e2-94de8197bc31';
const deviceId='98c0a0bc-3bb3-4a4b-b7f8-af9c596ff060';
const students=Array.from({length:100},(_,i)=>({id:String(9000000000+i),name:'Synthetic Student '+(i+1)}));
const roster=new Map();
let scans=0,reads=0,statusReads=0,manualReads=0;
const fixture=express.Router();
fixture.use(express.json());
fixture.get('/kiosk/status',(_req,res)=>{
  statusReads++;res.json({status:'active',attendanceAvailable:true,rosterAvailable:true,
    device:{id:deviceId,label:'Synthetic soak kiosk',activation:{id:activationId}}});
});
fixture.get('/kiosk/attendance/roster',(_req,res)=>{
  reads++;res.json({scope:'live',scopeId:activationId,entries:[...roster.values()]});
});
function record(req,res){
  const student=students.find(s=>s.id===req.body.externalId);
  if(!student){res.status(400).json({error:'invalid_input'});return;}
  const state=roster.get(student.id)?.state==='in'?'out':'in';
  roster.set(student.id,{name:student.name,state,changedAt:new Date().toISOString()});
  scans++;res.json({outcome:state==='in'?'checked_in':'checked_out',detailsPending:false,studentName:student.name});
}
fixture.post('/kiosk/attendance/barcode',record);
fixture.post('/kiosk/attendance/manual/confirm',record);
fixture.post('/kiosk/attendance/manual/preview',(req,res)=>{
  manualReads++;
  res.json({requestId:crypto.randomUUID(),confirmation:'synthetic-proof',studentName:students.find(s=>s.id===req.body.externalId)?.name??null,
    expiresAt:new Date(Date.now()+15_000).toISOString()});
});
const app=createApp({checkDatabase:async()=>{},version:'local',assetsRoot:resolve('apps/server/dist/web'),humanAuth:fixture});
const server=app.listen(0,'127.0.0.1');
await once(server,'listening');
let browser;
try{
  browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{
    executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']
  }:{})});
  const context=await browser.newContext({viewport:{width:1440,height:900}});
  const page=await context.newPage();
  if(fallbackOnly)await page.addInitScript(memoryOnly=>{
    Object.defineProperty(window,'indexedDB',{value:undefined});
    if(memoryOnly)Object.defineProperty(window,'localStorage',{get(){throw new DOMException('Storage denied','SecurityError');}});
  },memoryOnly);
  // Run real-time interactions, then advance the same open document's clock
  // for idle polling. No reload or GC-dependent production behavior.
  await page.clock.install({time:new Date()});
  const cdp=await context.newCDPSession(page);
  await cdp.send('HeapProfiler.enable');
  const errors=[];
  page.on('pageerror',e=>errors.push(String(e)));
  page.on('crash',()=>errors.push('Browser page crashed'));
  const ready=page.locator('.barcode-pilot[data-scan-ready="true"]');
  await page.goto('http://127.0.0.1:'+server.address().port+'/kiosk/');
  await ready.waitFor();
  await page.getByLabel('0 checked in now').waitFor();
  async function pending(){
    if(memoryOnly)return 0;
    if(fallbackOnly)return page.evaluate(()=>Object.keys(localStorage).filter(key=>key.startsWith('stark:kiosk:pending-scan:')).length);
    return page.evaluate(()=>new Promise((resolve,reject)=>{
      const open=indexedDB.open('stark-kiosk-pilot',1);
      open.onerror=()=>reject(open.error);
      open.onsuccess=()=>{
        const db=open.result, count=db.transaction('pending-barcode').objectStore('pending-barcode').count();
        count.onsuccess=()=>{db.close();resolve(count.result);};
        count.onerror=()=>{db.close();reject(count.error);};
      };
    }));
  }
  async function waitFor(condition,timeout=20_000){
    const deadline=performance.now()+timeout;
    while(!await condition()){
      if(performance.now()>deadline)throw new Error('Timed out waiting for soak condition');
      await new Promise(resolve=>setTimeout(resolve,10));
    }
  }
  async function wave(ids){
    if(memoryOnly&&ids.length>1){for(const id of ids)await wave([id]);return;}
    const expected=scans+ids.length;
    await ready.waitFor();
    await page.evaluate(ids=>{
      for(const id of ids){
        for(const key of id+'\n')document.body.dispatchEvent(new KeyboardEvent('keydown',{
          key:key==='\n'?'Enter':key,code:key==='\n'?'Enter':'Digit'+key,bubbles:true,cancelable:true
        }));
      }
    },ids);
    await waitFor(()=>scans===expected);
    await waitFor(async()=>await pending()===0);
    await page.locator('.barcode-pilot[data-reload-busy="false"]').waitFor();
  }
  async function sample(label){
    await cdp.send('HeapProfiler.collectGarbage');
    const heap=await cdp.send('Runtime.getHeapUsage');
    const dom=await cdp.send('Memory.getDOMCounters');
    const result={label,scans,reads,statusReads,manualReads,heapMiB:Number((heap.usedSize/1048576).toFixed(3)),
      nodes:dom.nodes,listeners:dom.jsEventListeners,documents:dom.documents,pending:await pending(),
      visibleRows:await page.locator('.kiosk-roster li[data-state]').count(),errors:errors.length,
      storageKeys:memoryOnly?0:await page.evaluate(()=>Object.keys(localStorage).filter(key=>key.startsWith('stark:kiosk:pending-')).length)};
    console.log(JSON.stringify(result));
    assert.equal(result.pending,0);
    assert.equal(result.storageKeys,0);
    assert.ok(result.visibleRows<=100);
    assert.deepEqual(errors,[]);
    return result;
  }
  // Repeated waves exercise scanner input, durable IndexedDB writes and
  // confirmed receipt deletion, roster updates and feedback replacement.
  const samples=[];
  for(let phase=0;phase<6;phase++){
    for(let i=0;i<10;i++){
      const begin=(i%5)*20;
      await wave(students.slice(begin,begin+20).map(s=>s.id));
    }
    await page.waitForFunction(()=>document.querySelectorAll('.kiosk-roster li[data-state]').length===100);
    samples.push(await sample('scan-'+(phase+1)));
  }
  // Manual entry, cancellation and confirmation allocate and remove form DOM.
  for(let i=0;i<40;i++){
    await page.getByRole('button',{name:'Scan or use keypad'}).click();
    await page.getByRole('textbox',{name:'Student ID'}).fill(students[i].id);
    await page.getByRole('button',{name:'Review ID'}).click();
    await page.getByRole('button',{name:'Confirm',exact:true}).waitFor();
    if(i%2===0){
      const expected=scans+1;
      await page.getByRole('button',{name:'Confirm',exact:true}).click();
      await waitFor(()=>scans===expected);
      await waitFor(async()=>await pending()===0);
      await page.locator('.barcode-pilot[data-reload-busy="false"]').waitFor();
    }else await page.getByRole('button',{name:'Cancel',exact:true}).click();
  }
  await sample('manual-40');
  // Offline transitions remove the roster and subsequently recreate it.
  for(let i=0;i<20;i++){
    await context.setOffline(true);
    await page.evaluate(()=>window.dispatchEvent(new Event('offline')));
    await page.getByRole('complementary',{name:'Checked in now'}).waitFor({state:'detached'});
    await context.setOffline(false);
    await page.evaluate(()=>window.dispatchEvent(new Event('online')));
    await ready.waitFor();
    await page.waitForFunction(()=>document.querySelectorAll('.kiosk-roster li[data-state]').length===100);
  }
  samples.push(await sample('reconnect-20'));
  // Each 30-second jump executes the real poll and awaits its response.
  samples.push(await sample('idle-start'));
  for(let i=0;i<240;i++){
    const previous=reads;
    const response=page.waitForResponse(r=>r.url().endsWith('/api/v1/kiosk/attendance/roster'));
    await page.clock.fastForward(30_000);
    await (await response).finished();
    await waitFor(()=>reads>previous);
    if((i+1)%60===0)samples.push(await sample('idle-'+(i+1)*30+'s'));
  }
  assert.equal(scans,1220);
  assert.equal(manualReads,40);
  // Broad guardrails for a diagnostic, not precise memory budgets. Ignore
  // initialization/JIT warm-up, and look for gross retained growth.
  const warmed=samples[2];
  for(const sample of samples.slice(3)){
    assert.ok(sample.heapMiB<warmed.heapMiB+8,'Retained JS heap grew by over 8 MiB');
    assert.ok(sample.nodes<warmed.nodes+500,'Retained DOM node count grew by over 500');
    assert.ok(sample.listeners<warmed.listeners+100,'Retained listener count grew by over 100');
    assert.equal(sample.documents,warmed.documents,'Additional document retained');
  }
  console.log('PASS ('+(memoryOnly?'online-only memory':fallbackOnly?'localStorage fallback':'IndexedDB')+'): 1200 barcode receipts, 40 manual previews, 20 confirmations, 20 reconnects, two accelerated idle hours');
}finally{
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
}
