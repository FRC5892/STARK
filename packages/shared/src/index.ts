import { z } from 'zod';

export const readinessSchema = z.object({
  service: z.literal('stark'),
  status: z.enum(['ready', 'unavailable']),
  version: z.string().min(1),
});

export type Readiness = z.infer<typeof readinessSchema>;

export { isPilotId, isTestStudentId, pilotIds, pilotStudentNames } from './barcode-pilot.js';
