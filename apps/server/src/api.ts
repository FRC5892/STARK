import express from 'express';
import { readinessSchema } from '@stark/shared';
import { createReadinessCheck } from './readiness.js';

interface ApiOptions {
  checkDatabase: () => Promise<void>;
  version: string;
  humanAuth?: express.Router;
}

/** Single API boundary. Browser shells and their assets never enter this router. */
export function createApiRouter({checkDatabase,version,humanAuth}:ApiOptions) {
  const api=express.Router();
  const v1=express.Router();
  const checkReadiness=createReadinessCheck(checkDatabase);
  api.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
  // Kiosks estimate their clock offset from X-STARK-Time (epoch ms at receipt).
  v1.use((_req,res,next)=>{res.set({'X-STARK-Version':version,'X-STARK-Time':String(Date.now())});next();});

  // Explicit public operational probes. These don't create sessions or return user data.
  v1.get('/version',(_req,res)=>res.json({version}));
  v1.get('/health',async(_req,res)=>{
    const ready=await checkReadiness();
    const body=readinessSchema.parse({service:'stark',status:ready?'ready':'unavailable',version});
    res.status(ready?200:503).json(body);
  });
  // This stack owns the distinct browser session, OAuth bootstrap, and kiosk device policies.
  // New application routes belong behind their policy here, not directly on the Express app.
  // The former reporting feed is retired; Sheets is the external reporting copy.
  v1.use('/admin/integrations',(_req,res)=>res.status(404).json({error:'not_found'}));
  if(humanAuth) v1.use(humanAuth);
  else v1.use(['/auth','/admin','/enrollment','/kiosk/status','/kiosk/pair/start','/kiosk/pair/claim'],(_req,res)=>{
    res.status(503).json({error:'authentication_unavailable'});
  });
  api.use('/v1',v1);
  api.use((_req,res)=>{res.status(404).json({error:'not_found'});});
  return api;
}
