import express from 'express';
import { attendanceHoursHandler } from './attendance-reports.js';
import type { createDatabase } from './database.js';

export function createIntegrationReports(
  db:ReturnType<typeof createDatabase>,
  authorize:express.RequestHandler,
  clock=()=>new Date(),
) {
  const router=express.Router();
  // Authorization is mandatory even when mounted behind a different identity provider.
  router.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
  router.use(authorize);
  router.get('/hours',attendanceHoursHandler(db,'integration',clock));
  router.all('/hours',(_req,res)=>res.set('Allow','GET, HEAD').status(405).json({error:'method_not_allowed'}));
  return router;
}
